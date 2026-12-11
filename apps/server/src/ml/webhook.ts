/**
 * Mercado Libre webhook processor and shared question/order/post-sale ingestion helpers.
 *
 * Handles:
 * - Idempotent deduplication by `payload._id` in SQLite (`webhook_events`).
 * - `topic === 'questions'`: fetch question, respect terminal ML statuses (`ANSWERED`,
 *   `CLOSED_UNANSWERED`, `BANNED`, `DELETED`, `UNDER_REVIEW`), deduplicate, persist,
 *   and invoke `onNewQuestion` only for newly created `UNANSWERED` questions.
 * - `topic === 'orders_v2'`: fetch order, persist `OrderRecord` (with `packId` fallback
 *   to `order.id`), match local `mlItemId`, and mark `sold` + emit `item:sold` once.
 * - `topic === 'messages'`: ingest post-sale pack or single message via `MlPostSaleService`.
 */
import { CurrencySchema, OrderStatusSchema, currencyForSite } from '@solva/shared'
import type {
  BuyerQuestion,
  CountrySite,
  Currency,
  OrderRecord,
  OrderStatus,
  RoomItem,
} from '@solva/shared'
import type { MlWebhookPayload } from '../contracts.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import type { MlApiClient, MlOrderResponse, MlQuestionResponse } from './client.js'
import { parsePackResource } from './messages.js'
import type { MlPostSaleService } from './messages.js'

const EXPIRED_ML_QUESTION_STATUSES = new Set([
  'CLOSED_UNANSWERED',
  'BANNED',
  'DELETED',
  'UNDER_REVIEW',
])

export type OnNewQuestionHook = (
  item: RoomItem,
  question: BuyerQuestion,
) => Promise<void> | void

export interface MlWebhookDeps {
  store: ServerStore
  client: MlApiClient
  defaultSiteId: CountrySite
  onNewQuestion?: OnNewQuestionHook
  postSale?: MlPostSaleService
}

export async function ingestMlQuestion(
  item: RoomItem,
  mlQuestion: MlQuestionResponse,
  store: ServerStore,
  onNewQuestion?: OnNewQuestionHook,
): Promise<BuyerQuestion | null> {
  const mlQuestionId = String(mlQuestion.id)
  const existing = store.findQuestionByMlId(mlQuestionId)
  const normalizedStatus = mlQuestion.status?.trim().toUpperCase() ?? ''

  const sanitizedId = mlQuestionId.replace(/[^A-Za-z0-9._:-]/g, '') || String(Date.now())
  const asker =
    mlQuestion.from?.nickname?.trim() ||
    (mlQuestion.from?.id !== undefined ? `Comprador #${mlQuestion.from.id}` : undefined)

  if (normalizedStatus === 'ANSWERED') {
    const answerText = mlQuestion.answer?.text?.trim().slice(0, 2000)
    const answeredAt = normalizeIsoUtc(mlQuestion.answer?.date_created)

    if (existing) {
      if (existing.status === 'answered') {
        return null
      }
      const updated = store.updateQuestion(existing.id, {
        status: 'answered',
        ...(answerText ? { answer: answerText } : {}),
        answeredAt,
      })
      if (updated) {
        publish('question:answered', { question: updated })
      }
      return null
    }

    const question: BuyerQuestion = {
      id: `q-ml-${sanitizedId}`.slice(0, 64),
      itemId: item.id,
      mlQuestionId,
      text: mlQuestion.text.trim().slice(0, 2000),
      ...(asker ? { asker: asker.slice(0, 80) } : {}),
      status: 'answered',
      ...(answerText ? { answer: answerText } : {}),
      answeredAt,
      receivedAt: normalizeIsoUtc(mlQuestion.date_created),
      blockReasons: [],
    }
    store.upsertQuestion(question)
    publish('question:answered', { question })
    return question
  }

  if (EXPIRED_ML_QUESTION_STATUSES.has(normalizedStatus)) {
    if (existing) {
      if (existing.status !== 'expired' && existing.status !== 'answered') {
        store.updateQuestion(existing.id, { status: 'expired' })
      }
      return null
    }

    const question: BuyerQuestion = {
      id: `q-ml-${sanitizedId}`.slice(0, 64),
      itemId: item.id,
      mlQuestionId,
      text: mlQuestion.text.trim().slice(0, 2000),
      ...(asker ? { asker: asker.slice(0, 80) } : {}),
      status: 'expired',
      receivedAt: normalizeIsoUtc(mlQuestion.date_created),
      blockReasons: [],
    }
    store.upsertQuestion(question)
    return question
  }

  if (existing) {
    return null
  }

  const question: BuyerQuestion = {
    id: `q-ml-${sanitizedId}`.slice(0, 64),
    itemId: item.id,
    mlQuestionId,
    text: mlQuestion.text.trim().slice(0, 2000),
    ...(asker ? { asker: asker.slice(0, 80) } : {}),
    status: 'pending',
    receivedAt: normalizeIsoUtc(mlQuestion.date_created),
    blockReasons: [],
  }

  store.upsertQuestion(question)
  publish('question:received', { question })

  if (onNewQuestion) {
    await onNewQuestion(item, question)
  }

  return question
}

export function ingestMlOrder(
  order: MlOrderResponse,
  store: ServerStore,
  defaultSiteId: CountrySite,
): RoomItem[] {
  const orderItems = order.order_items ?? []
  const siteId = store.getMlConnection()?.siteId ?? defaultSiteId
  const parsedCurrency = CurrencySchema.safeParse(order.currency_id)
  const currency: Currency = parsedCurrency.success ? parsedCurrency.data : currencyForSite(siteId)
  const soldAt = normalizeIsoUtc(order.date_closed ?? order.date_created)
  const updatedAt = new Date().toISOString()

  const orderId = String(order.id).trim()
  const rawPackId = order.pack_id != null ? String(order.pack_id).trim() : ''
  const packId = rawPackId || orderId

  const parsedStatus = OrderStatusSchema.safeParse(order.status?.trim())
  const status: OrderStatus = parsedStatus.success
    ? parsedStatus.data
    : order.status
      ? 'other'
      : 'paid'

  let primaryLocalItem: RoomItem | undefined
  let primaryMlItemId: string | undefined
  for (const line of orderItems) {
    const mlItemId = line.item?.id
    if (!mlItemId) continue
    if (!primaryMlItemId) primaryMlItemId = mlItemId
    const found = store.findItemByMlId(mlItemId)
    if (found) {
      primaryLocalItem = found
      primaryMlItemId = mlItemId
      break
    }
  }

  const firstLinePrice =
    orderItems[0]?.unit_price ?? orderItems[0]?.full_unit_price ?? primaryLocalItem?.price ?? 0
  const totalAmount =
    typeof order.total_amount === 'number' && Number.isFinite(order.total_amount) && order.total_amount >= 0
      ? order.total_amount
      : Math.max(0, firstLinePrice)

  const buyerId =
    order.buyer?.id !== undefined && order.buyer?.id !== null ? String(order.buyer.id) : undefined
  const buyerNickname = order.buyer?.nickname?.trim() || undefined
  const sellerId =
    (order.seller?.id !== undefined && order.seller?.id !== null
      ? String(order.seller.id)
      : undefined) ?? store.getMlConnection()?.userId

  // Always persist the OrderRecord (pack/buyer/seller context) even if the local item is already sold.
  const orderRecord: OrderRecord = {
    orderId: orderId.slice(0, 64),
    packId: packId.slice(0, 64),
    ...(primaryLocalItem ? { itemId: primaryLocalItem.id } : {}),
    ...(primaryMlItemId ? { mlItemId: primaryMlItemId } : {}),
    ...(buyerId ? { buyerId: buyerId.slice(0, 64) } : {}),
    ...(buyerNickname ? { buyerNickname: buyerNickname.slice(0, 80) } : {}),
    ...(sellerId ? { sellerId: sellerId.slice(0, 64) } : {}),
    status,
    totalAmount,
    currency,
    soldAt,
    updatedAt,
  }
  store.upsertOrder(orderRecord)

  if (status === 'cancelled') {
    return []
  }

  const soldItems: RoomItem[] = []
  for (const line of orderItems) {
    const mlItemId = line.item?.id
    if (!mlItemId) continue

    const localItem = store.findItemByMlId(mlItemId)
    if (!localItem || localItem.status === 'sold') continue

    const updated = store.updateItem(localItem.id, { status: 'sold' })
    if (!updated) continue

    publish('item:updated', { item: updated })

    const salePrice =
      line.unit_price ?? line.full_unit_price ?? order.total_amount ?? updated.price ?? 0
    const latestEval = store.getLatestEvaluation(updated.id)

    publish('item:sold', {
      itemId: updated.id,
      ...(updated.mlItemId ? { mlItemId: updated.mlItemId } : {}),
      price: salePrice,
      currency,
      soldAt,
      ...(latestEval
        ? {
            totalFees: latestEval.net.totalFees,
            netPerUnit: latestEval.net.netPerUnit,
          }
        : {}),
    })

    soldItems.push(updated)
  }

  return soldItems
}

export class MlWebhookHandler {
  private readonly store: ServerStore
  private readonly client: MlApiClient
  private readonly defaultSiteId: CountrySite
  private readonly onNewQuestion?: OnNewQuestionHook
  private readonly postSale?: MlPostSaleService

  constructor(deps: MlWebhookDeps) {
    this.store = deps.store
    this.client = deps.client
    this.defaultSiteId = deps.defaultSiteId
    if (deps.onNewQuestion) {
      this.onNewQuestion = deps.onNewQuestion
    }
    if (deps.postSale) {
      this.postSale = deps.postSale
    }
  }

  async handleWebhook(
    payload: MlWebhookPayload,
  ): Promise<{ accepted: boolean; duplicate: boolean }> {
    const isNew = this.store.recordWebhookEventIfNew(
      payload._id,
      payload.topic,
      payload.resource,
    )
    if (!isNew) {
      return { accepted: true, duplicate: true }
    }

    if (payload.topic === 'questions') {
      const mlQuestionId = extractResourceId(payload.resource, 'questions')
      if (!mlQuestionId) {
        return { accepted: true, duplicate: false }
      }

      const mlQuestion = await this.client.getQuestion(mlQuestionId)
      const localItem = this.store.findItemByMlId(mlQuestion.item_id)
      if (!localItem) {
        return { accepted: true, duplicate: false }
      }

      await ingestMlQuestion(localItem, mlQuestion, this.store, this.onNewQuestion)
      return { accepted: true, duplicate: false }
    }

    if (payload.topic === 'orders_v2') {
      const orderId = extractResourceId(payload.resource, 'orders')
      if (!orderId) {
        return { accepted: true, duplicate: false }
      }

      const order = await this.client.getOrder(orderId)
      ingestMlOrder(order, this.store, this.defaultSiteId)
      return { accepted: true, duplicate: false }
    }

    if (payload.topic === 'messages') {
      if (!this.postSale) {
        return { accepted: true, duplicate: false }
      }

      const parsedPack = parsePackResource(payload.resource)
      if (parsedPack) {
        await this.postSale.ingestPackMessages(parsedPack.packId, parsedPack.sellerId)
        return { accepted: true, duplicate: false }
      }

      const messageId = extractResourceId(payload.resource, 'messages')
      if (messageId) {
        await this.postSale.ingestMessageById(messageId)
      }
      return { accepted: true, duplicate: false }
    }

    return { accepted: true, duplicate: false }
  }
}

export function extractResourceId(resource: string, expectedSegment?: string): string | null {
  const withoutQuery = resource.split('?')[0]?.split('#')[0] ?? ''
  const segments = withoutQuery.split('/').filter(Boolean)
  if (segments.length === 0) return null

  if (expectedSegment) {
    const idx = segments.findIndex((seg) => seg === expectedSegment)
    if (idx !== -1 && segments[idx + 1]) {
      return segments[idx + 1] ?? null
    }
  }

  return segments[segments.length - 1] ?? null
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
