/**
 * Mercado Libre post-sale messaging service (`tag=post_sale`).
 *
 * Guarantees:
 * - Reads packs with `mark_as_read=false` (via `MlApiClient.getPackMessages`).
 * - Deduplicates inbound/outbound messages by `mlMessageId` in SQLite.
 * - Enforces ML's 350-character limit (`POST_SALE_MAX_LENGTH`) and deterministic
 *   anti-ban / security guardrails BEFORE calling Mercado Libre.
 * - Emits `message:received` and `message:sent` SSE events on the shared bus.
 */
import { POST_SALE_MAX_LENGTH } from '@vendetodo/shared'
import type { OrderRecord, PostSaleMessage, PostSaleThread } from '@vendetodo/shared'
import { publish } from '../lib/bus.js'
import { validatePostSaleMessageGuardrails } from '../security/guardrails.js'
import type { ServerStore } from '../store.js'
import type { MlApiClient, MlPackMessageEntry } from './client.js'
import { MlHttpError } from './errors.js'
import type { MlOAuth } from './oauth.js'

export interface MlPostSaleServiceDeps {
  store: ServerStore
  oauth: MlOAuth
  client: MlApiClient
}

export interface ParsedPackResource {
  packId: string
  sellerId?: string
}

export interface NormalizeMlMessageContext {
  packId: string
  sellerId: string
  order?: OrderRecord
}

/**
 * Extracts `{ packId, sellerId? }` from Mercado Libre post-sale resources:
 * - `/packs/{PACK_ID}/sellers/{SELLER_ID}`
 * - `/messages/packs/{PACK_ID}/sellers/{SELLER_ID}`
 * - `/packs/{PACK_ID}` or `/messages/packs/{PACK_ID}`
 * Query parameters and hash fragments are ignored.
 */
export function parsePackResource(resource: string): ParsedPackResource | null {
  const withoutQuery = resource.split('?')[0]?.split('#')[0]?.trim() ?? ''
  if (!withoutQuery) return null

  const match =
    /(?:^|\/)(?:messages\/)?packs\/([^/]+)(?:\/sellers\/([^/]+))?\/?$/i.exec(withoutQuery)
  if (!match?.[1]) return null

  const packId = safeDecodeSegment(match[1])
  if (!packId) return null

  const sellerId = match[2] ? safeDecodeSegment(match[2]) : ''
  return sellerId ? { packId, sellerId } : { packId }
}

/**
 * Normalizes a raw Mercado Libre pack message entry into the shared `PostSaleMessage` contract.
 */
export function normalizeMlMessage(
  raw: MlPackMessageEntry,
  context: NormalizeMlMessageContext,
): PostSaleMessage {
  const mlMessageId = String(raw.id)
  const sanitizedId = sanitizeId(mlMessageId) || String(Date.now())
  const fromUserId =
    raw.from?.user_id !== undefined && raw.from?.user_id !== null ? String(raw.from.user_id) : ''
  const extractedTo = extractToUserId(raw.to)
  const direction = fromUserId === context.sellerId ? 'outbound' : 'inbound'
  const toUserId =
    extractedTo ||
    (direction === 'outbound' ? (context.order?.buyerId ?? '') : context.sellerId)

  const rawText = extractMessageText(raw.text).trim()
  const text = (rawText || '[Mensaje sin texto]').slice(0, 2000)

  const createdAt = normalizeIsoUtc(
    raw.message_date?.received ?? raw.message_date?.created ?? raw.message_date?.available,
  )
  const readAt = raw.message_date?.read ? normalizeOptionalIsoUtc(raw.message_date.read) : undefined

  return {
    id: `msg-${sanitizedId}`.slice(0, 64),
    packId: context.packId,
    ...(context.order?.orderId ? { orderId: context.order.orderId } : {}),
    ...(context.order?.itemId ? { itemId: context.order.itemId } : {}),
    ...(context.order?.mlItemId ? { mlItemId: context.order.mlItemId } : {}),
    mlMessageId,
    fromUserId: fromUserId.slice(0, 64),
    toUserId: toUserId.slice(0, 64),
    direction,
    text,
    status: direction === 'outbound' ? 'sent' : 'received',
    blockReasons: [],
    createdAt,
    ...(readAt ? { readAt } : {}),
  }
}

export class MlPostSaleService {
  private readonly store: ServerStore
  private readonly oauth: MlOAuth
  private readonly client: MlApiClient

  constructor(deps: MlPostSaleServiceDeps) {
    this.store = deps.store
    this.oauth = deps.oauth
    this.client = deps.client
  }

  async ingestPackMessages(packId: string, sellerIdOverride?: string): Promise<PostSaleMessage[]> {
    const order = this.store.findOrderByPackId(packId)
    const sellerId =
      sellerIdOverride?.trim() || this.store.getMlConnection()?.userId || order?.sellerId
    if (!sellerId) {
      return []
    }

    const response = await this.client.getPackMessages(packId, sellerId)
    const entries = Array.isArray(response?.messages) ? response.messages : []
    const ingested: PostSaleMessage[] = []

    for (const raw of entries) {
      if (!raw || raw.id === undefined || raw.id === null) continue
      const mlMessageId = String(raw.id)
      if (this.store.findPostSaleMessageByMlId(mlMessageId)) {
        continue
      }

      const message = normalizeMlMessage(raw, {
        packId,
        sellerId,
        ...(order ? { order } : {}),
      })
      this.store.upsertPostSaleMessage(message)

      if (message.direction === 'inbound') {
        publish('message:received', { message })
      }
      ingested.push(message)
    }

    return ingested
  }

  async ingestMessageById(messageId: string): Promise<PostSaleMessage[]> {
    const raw = await this.client.getMessageById(messageId)
    if (!raw || raw.id === undefined || raw.id === null) {
      return []
    }

    const resources = Array.isArray(raw.message_resources) ? raw.message_resources : []
    const packEntry = resources.find(
      (entry) =>
        typeof entry?.name === 'string' &&
        (entry.name.toLowerCase() === 'packs' || entry.name.toLowerCase() === 'pack') &&
        typeof entry.id === 'string' &&
        entry.id.trim().length > 0,
    )

    if (packEntry?.id) {
      return this.ingestPackMessages(packEntry.id.trim())
    }

    const mlMessageId = String(raw.id)
    if (this.store.findPostSaleMessageByMlId(mlMessageId)) {
      return []
    }

    const orderEntry = resources.find(
      (entry) =>
        typeof entry?.name === 'string' &&
        (entry.name.toLowerCase() === 'orders' || entry.name.toLowerCase() === 'order') &&
        typeof entry.id === 'string' &&
        entry.id.trim().length > 0,
    )
    const order = orderEntry?.id ? this.store.findOrderById(orderEntry.id.trim()) : undefined
    const packId =
      order?.packId ??
      (orderEntry?.id ? sanitizeId(orderEntry.id.trim()) : '') ??
      sanitizeId(mlMessageId)
    const resolvedPackId = (packId || sanitizeId(mlMessageId) || 'pack-unknown').slice(0, 64)
    const sellerId = this.store.getMlConnection()?.userId ?? order?.sellerId ?? ''

    const message = normalizeMlMessage(raw, {
      packId: resolvedPackId,
      sellerId,
      ...(order ? { order } : {}),
    })
    this.store.upsertPostSaleMessage(message)

    if (message.direction === 'inbound') {
      publish('message:received', { message })
    }

    return [message]
  }

  async fetchPackMessages(packId: string): Promise<PostSaleThread> {
    if (this.oauth.isConnected()) {
      const sellerId = this.store.getMlConnection()?.userId
      if (sellerId) {
        try {
          await this.ingestPackMessages(packId, sellerId)
        } catch {
          // Non-fatal: still return persisted messages if ML is temporarily unreachable.
        }
      }
    }

    return (
      this.store.listPostSaleThreads({ packId })[0] ?? {
        packId,
        unreadCount: 0,
        messages: [],
      }
    )
  }

  async sendPackMessage(
    packId: string,
    text: string,
    options?: { toUserId?: string },
  ): Promise<PostSaleMessage> {
    const trimmed = text.trim()
    if (!trimmed) {
      throw new MlHttpError(400, 'invalid_body', 'El mensaje post-venta no puede estar vacío.')
    }

    const order = this.store.findOrderByPackId(packId)
    const thread = this.store.listPostSaleThreads({ packId })[0]
    const policy = this.store.getPolicyForItem(order?.itemId ?? thread?.itemId ?? null)

    const check = validatePostSaleMessageGuardrails({
      text: trimmed,
      policy,
      maxLength: POST_SALE_MAX_LENGTH,
    })

    if (!check.allowed) {
      const onlyTooLong =
        check.violations.includes('message_too_long') &&
        check.contactLeaks.length === 0 &&
        check.violations.every((v) => v === 'message_too_long')

      if (onlyTooLong) {
        throw new MlHttpError(
          400,
          'message_too_long',
          check.reasons[0] ??
            `El mensaje post-venta supera ${POST_SALE_MAX_LENGTH} caracteres.`,
          {
            details: {
              reasons: check.reasons,
              violations: check.violations,
            },
          },
        )
      }

      const fallbackSellerId =
        this.store.getMlConnection()?.userId || order?.sellerId || thread?.sellerId || 'seller'
      const fallbackBuyerId =
        options?.toUserId?.trim() || order?.buyerId || thread?.buyerId || 'unknown'

      const blocked: PostSaleMessage = {
        id: `msg-blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`.slice(0, 64),
        packId,
        ...(order?.orderId ?? thread?.orderId
          ? { orderId: order?.orderId ?? thread?.orderId }
          : {}),
        ...(order?.itemId ?? thread?.itemId ? { itemId: order?.itemId ?? thread?.itemId } : {}),
        ...(order?.mlItemId ?? thread?.mlItemId
          ? { mlItemId: order?.mlItemId ?? thread?.mlItemId }
          : {}),
        fromUserId: fallbackSellerId,
        toUserId: fallbackBuyerId,
        direction: 'outbound',
        text: trimmed.slice(0, 2000),
        status: 'blocked',
        blockReasons: check.contactLeaks,
        createdAt: new Date().toISOString(),
      }
      this.store.upsertPostSaleMessage(blocked)
      publish('message:sent', { message: blocked })

      const hasContactLeak = check.contactLeaks.length > 0
      throw new MlHttpError(
        422,
        hasContactLeak ? 'contact_leak' : 'guardrail_blocked',
        hasContactLeak
          ? 'El mensaje incluye datos de contacto: Mercado Libre puede sancionar la cuenta.'
          : 'El mensaje post-venta fue bloqueado por las reglas de seguridad.',
        {
          details: {
            reasons: hasContactLeak ? check.contactLeaks : check.reasons,
            violations: check.violations,
          },
        },
      )
    }

    const buyerId = options?.toUserId?.trim() || order?.buyerId || thread?.buyerId
    if (!buyerId) {
      throw new MlHttpError(
        409,
        'missing_buyer',
        'No se conoce el comprador (`toUserId`) para este pack.',
      )
    }

    const connUserId = this.store.getMlConnection()?.userId
    const sellerId = connUserId || order?.sellerId || thread?.sellerId || 'seller'

    let mlMessageId: string | undefined
    let createdAt = new Date().toISOString()

    if (this.oauth.isConnected() && connUserId) {
      const sent = await this.client.sendPostSaleMessage(packId, sellerId, buyerId, trimmed)
      if (sent?.id !== undefined && sent?.id !== null) {
        mlMessageId = String(sent.id)
      }
      if (sent?.message_date) {
        createdAt = normalizeIsoUtc(
          sent.message_date.received ?? sent.message_date.created ?? sent.message_date.available,
        )
      }
    }

    const id = mlMessageId
      ? `msg-${sanitizeId(mlMessageId) || Date.now()}`.slice(0, 64)
      : `msg-out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`.slice(0, 64)

    const message: PostSaleMessage = {
      id,
      packId,
      ...(order?.orderId ?? thread?.orderId
        ? { orderId: order?.orderId ?? thread?.orderId }
        : {}),
      ...(order?.itemId ?? thread?.itemId ? { itemId: order?.itemId ?? thread?.itemId } : {}),
      ...(order?.mlItemId ?? thread?.mlItemId
        ? { mlItemId: order?.mlItemId ?? thread?.mlItemId }
        : {}),
      ...(mlMessageId ? { mlMessageId } : {}),
      fromUserId: sellerId,
      toUserId: buyerId,
      direction: 'outbound',
      text: trimmed,
      status: 'sent',
      blockReasons: [],
      createdAt,
    }

    this.store.upsertPostSaleMessage(message)
    publish('message:sent', { message })
    return message
  }
}

function extractToUserId(to: MlPackMessageEntry['to']): string {
  if (!to) return ''
  if (Array.isArray(to)) {
    const first = to.find((entry) => entry?.user_id !== undefined && entry?.user_id !== null)
    return first?.user_id !== undefined && first?.user_id !== null ? String(first.user_id) : ''
  }
  return to.user_id !== undefined && to.user_id !== null ? String(to.user_id) : ''
}

function extractMessageText(text: MlPackMessageEntry['text']): string {
  if (typeof text === 'string') return text
  if (text && typeof text === 'object' && typeof text.plain === 'string') {
    return text.plain
  }
  return ''
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).trim()
  } catch {
    return segment.trim()
  }
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._:-]/g, '')
}

function normalizeIsoUtc(raw?: string): string {
  if (raw) {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return new Date().toISOString()
}

function normalizeOptionalIsoUtc(raw?: string | null): string | undefined {
  if (!raw) return undefined
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined
}
