/**
 * Mercado Libre webhook processor and shared question/order ingestion helpers.
 *
 * Handles:
 * - Idempotent deduplication by `payload._id` in SQLite (`webhook_events`).
 * - `topic === 'questions'`: fetch question, deduplicate, persist, emit `question:received`, invoke `onNewQuestion`.
 * - `topic === 'orders_v2'`: fetch order, match local `mlItemId`, mark `sold`, emit `item:updated` + `item:sold`.
 */
import { CurrencySchema, currencyForSite } from '@vendetodo/shared'
import type { BuyerQuestion, CountrySite, Currency, RoomItem } from '@vendetodo/shared'
import type { MlWebhookPayload } from '../contracts.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import type { MlApiClient, MlOrderResponse, MlQuestionResponse } from './client.js'

export type OnNewQuestionHook = (
  item: RoomItem,
  question: BuyerQuestion,
) => Promise<void> | void

export interface MlWebhookDeps {
  store: ServerStore
  client: MlApiClient
  defaultSiteId: CountrySite
  onNewQuestion?: OnNewQuestionHook
}

export async function ingestMlQuestion(
  item: RoomItem,
  mlQuestion: MlQuestionResponse,
  store: ServerStore,
  onNewQuestion?: OnNewQuestionHook,
): Promise<BuyerQuestion | null> {
  const mlQuestionId = String(mlQuestion.id)
  if (store.findQuestionByMlId(mlQuestionId)) {
    return null
  }

  const sanitizedId = mlQuestionId.replace(/[^A-Za-z0-9._:-]/g, '') || String(Date.now())
  const asker =
    mlQuestion.from?.nickname?.trim() ||
    (mlQuestion.from?.id !== undefined ? `Comprador #${mlQuestion.from.id}` : undefined)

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
  if (order.status === 'cancelled') {
    return []
  }

  const orderItems = order.order_items ?? []
  const soldItems: RoomItem[] = []
  const siteId = store.getMlConnection()?.siteId ?? defaultSiteId
  const parsedCurrency = CurrencySchema.safeParse(order.currency_id)
  const currency: Currency = parsedCurrency.success ? parsedCurrency.data : currencyForSite(siteId)
  const soldAt = normalizeIsoUtc(order.date_closed ?? order.date_created)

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

  constructor(deps: MlWebhookDeps) {
    this.store = deps.store
    this.client = deps.client
    this.defaultSiteId = deps.defaultSiteId
    if (deps.onNewQuestion) {
      this.onNewQuestion = deps.onNewQuestion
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
