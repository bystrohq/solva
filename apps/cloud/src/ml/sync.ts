/**
 * On-demand synchronization from Mercado Libre.
 *
 * Paginates seller items up to MAX_SYNC_ITEMS within a bounded wall-clock
 * budget, fetches item questions with bounded concurrency, reconciles
 * answered/expired questions and sold items, and deduplicates concurrent
 * sync requests per tenant.
 */
import type { BuyerQuestion } from '@solva/shared'
import type { AuthContext } from '../auth.js'
import { isCloudHttpError, CloudHttpError } from '../lib/errors.js'
import type { CloudDataPort } from '../store.js'
import { MlApiError, type MlApiClient, type MlItemSummary, type MlQuestion } from './client.js'
import type { MlOAuthPort } from './oauth.js'

export const MAX_SYNC_ITEMS = 200
const PAGE_SIZE = 50
const MULTIGET_BATCH_SIZE = 20
const QUESTION_CONCURRENCY = 5
const DEFAULT_TIME_BUDGET_MS = 25_000

const syncInFlight = new Map<string, Promise<SyncResult>>()

export interface SyncResult {
  items: number
  questions: number
  syncedAt: string
  partial?: boolean
  errors?: number
}

export interface SyncDeps {
  store: Pick<
    CloudDataPort,
    | 'getConnection'
    | 'ensureRoom'
    | 'upsertSyncedItem'
    | 'upsertSyncedQuestion'
    | 'listQuestions'
    | 'markSynced'
    | 'emitEvent'
  >
  oauth: MlOAuthPort
  client: Pick<
    MlApiClient,
    'searchUserItems' | 'getItems' | 'searchUnansweredQuestions' | 'getQuestion'
  >
  now?: () => number
  timeBudgetMs?: number
  maxItems?: number
}

export function syncTenant(ctx: AuthContext, deps: SyncDeps): Promise<SyncResult> {
  const existing = syncInFlight.get(ctx.tenant.id)
  if (existing) return existing

  const promise = runSyncTenant(ctx, deps).finally(() => {
    if (syncInFlight.get(ctx.tenant.id) === promise) {
      syncInFlight.delete(ctx.tenant.id)
    }
  })
  syncInFlight.set(ctx.tenant.id, promise)
  return promise
}

async function runSyncTenant(ctx: AuthContext, deps: SyncDeps): Promise<SyncResult> {
  const now = deps.now ?? (() => Date.now())
  const startedAt = now()
  const timeBudgetMs = deps.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS
  const maxItems = deps.maxItems ?? MAX_SYNC_ITEMS
  const isOutOfBudget = () => now() - startedAt >= timeBudgetMs

  const connection = await deps.store.getConnection(ctx.tenant.id)
  if (!connection?.ml_user_id) {
    throw new CloudHttpError(
      409,
      'ml_not_connected',
      'Conectá Mercado Libre antes de sincronizar.',
    )
  }

  const accessToken = await deps.oauth.getValidAccessToken(ctx.tenant.id)
  const room = await deps.store.ensureRoom(ctx)

  // 1. Paginate item IDs in batches of 50 up to maxItems within the time budget.
  const allIds: string[] = []
  const seenIds = new Set<string>()
  let offset = 0
  let partial = false
  let errors = 0

  while (allIds.length < maxItems) {
    if (offset > 0 && isOutOfBudget()) {
      partial = true
      break
    }

    const remaining = maxItems - allIds.length
    const limit = Math.min(PAGE_SIZE, remaining)
    const page = await deps.client.searchUserItems(
      accessToken,
      connection.ml_user_id,
      limit,
      offset,
    )

    if (page.ids.length === 0) break

    for (const id of page.ids) {
      if (!seenIds.has(id) && allIds.length < maxItems) {
        seenIds.add(id)
        allIds.push(id)
      }
    }

    offset += page.ids.length
    if (offset >= page.total) break
    if (allIds.length >= maxItems) {
      if (page.total > allIds.length) partial = true
      break
    }
    if (page.ids.length < limit) break
  }

  // 2. Fetch item details in multiget batches of 20.
  const mlItems: MlItemSummary[] = []
  for (let i = 0; i < allIds.length; i += MULTIGET_BATCH_SIZE) {
    if (i > 0 && isOutOfBudget()) {
      partial = true
      break
    }
    const batch = allIds.slice(i, i + MULTIGET_BATCH_SIZE)
    try {
      const fetched = await deps.client.getItems(accessToken, batch)
      mlItems.push(...fetched)
    } catch (error) {
      if (isFatalSyncError(error)) throw error
      errors += 1
      partial = true
    }
  }

  // 3. Persist synced items.
  const localByMlId = new Map<string, string>()
  let itemCount = 0

  for (const mlItem of mlItems) {
    const mapped = mapMlItem(mlItem)
    if (!mapped) continue
    const saved = await deps.store.upsertSyncedItem(ctx, {
      roomId: room.id,
      ...mapped,
    })
    localByMlId.set(mapped.mlItemId, saved.item.id)
    itemCount += 1
  }

  // 4. Fetch questions per item with bounded concurrency (5).
  let questionCount = 0
  const seenUnansweredQuestionIds = new Set<string>()
  const syncedLocalItemIds = new Set<string>()

  const questionTasks = mlItems
    .map((mlItem) => {
      const localItemId = localByMlId.get(mlItem.id)
      return localItemId ? { mlItemId: mlItem.id, localItemId } : null
    })
    .filter((entry): entry is { mlItemId: string; localItemId: string } => entry !== null)

  await runWithConcurrency(
    questionTasks,
    QUESTION_CONCURRENCY,
    isOutOfBudget,
    () => {
      partial = true
    },
    async ({ mlItemId, localItemId }) => {
      try {
        const questions = await deps.client.searchUnansweredQuestions(accessToken, mlItemId)
        syncedLocalItemIds.add(localItemId)

        for (const question of questions) {
          const mlQuestionId = String(question.id)
          const mappedStatus = mapMlQuestionStatus(question.status)
          if (mappedStatus === 'pending') {
            seenUnansweredQuestionIds.add(mlQuestionId)
          }
          const saved = await upsertRemoteQuestion(ctx, deps, localItemId, question, now)
          if (saved.created) questionCount += 1
        }
      } catch (error) {
        if (isFatalSyncError(error)) throw error
        errors += 1
        partial = true
      }
    },
  )

  // 5. Reconcile locally open questions that disappeared from ML's unanswered set.
  if (!isOutOfBudget()) {
    const localQuestions = await deps.store.listQuestions(ctx)
    const staleOpenQuestions = localQuestions.filter(
      (q): q is BuyerQuestion & { mlQuestionId: string } =>
        Boolean(q.mlQuestionId) &&
        (q.status === 'pending' || q.status === 'drafted') &&
        syncedLocalItemIds.has(q.itemId) &&
        !seenUnansweredQuestionIds.has(q.mlQuestionId!),
    )

    await runWithConcurrency(
      staleOpenQuestions,
      QUESTION_CONCURRENCY,
      isOutOfBudget,
      () => {
        partial = true
      },
      async (localQuestion) => {
        try {
          const remote = await deps.client.getQuestion(accessToken, localQuestion.mlQuestionId)
          const remoteStatus = mapMlQuestionStatus(remote.status)
          if (remoteStatus !== 'pending') {
            await upsertRemoteQuestion(ctx, deps, localQuestion.itemId, remote, now)
          }
        } catch (error) {
          if (isFatalSyncError(error)) throw error
          if (error instanceof MlApiError && error.status === 404) {
            await deps.store.upsertSyncedQuestion(ctx, {
              itemId: localQuestion.itemId,
              mlQuestionId: localQuestion.mlQuestionId,
              text: localQuestion.text,
              ...(localQuestion.asker ? { asker: localQuestion.asker } : {}),
              status: 'expired',
              receivedAt: localQuestion.receivedAt,
            })
            return
          }
          errors += 1
          partial = true
        }
      },
    )
  } else if (mlItems.length > 0) {
    partial = true
  }

  const syncedAt = new Date(now()).toISOString()
  await deps.store.markSynced(ctx.tenant.id, syncedAt)
  await deps.store.emitEvent(ctx.tenant.id, 'ml:status', {
    status: await deps.oauth.getStatus(ctx.tenant.id),
  })

  return {
    items: itemCount,
    questions: questionCount,
    syncedAt,
    ...(partial ? { partial: true } : {}),
    ...(errors > 0 ? { errors } : {}),
  }
}

async function upsertRemoteQuestion(
  ctx: AuthContext,
  deps: SyncDeps,
  localItemId: string,
  question: MlQuestion,
  now: () => number,
): Promise<{ created: boolean }> {
  const status = mapMlQuestionStatus(question.status)
  const answerText = question.answer?.text?.trim()
  const answeredAt = question.answer?.date_created
    ? safeIso(question.answer.date_created, now)
    : undefined

  return deps.store.upsertSyncedQuestion(ctx, {
    itemId: localItemId,
    mlQuestionId: String(question.id),
    text: question.text.slice(0, 2000),
    ...(question.from?.nickname
      ? { asker: question.from.nickname.slice(0, 80) }
      : question.from?.id !== undefined
        ? { asker: `Comprador #${question.from.id}`.slice(0, 80) }
        : {}),
    status,
    ...(answerText ? { answer: answerText.slice(0, 2000) } : {}),
    receivedAt: question.date_created
      ? safeIso(question.date_created, now)
      : new Date(now()).toISOString(),
    ...(answeredAt ? { answeredAt } : {}),
  })
}

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  isOutOfBudget: () => boolean,
  onBudgetExceeded: () => void,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return

  let cursor = 0
  let fatalError: unknown = null

  const runWorker = async () => {
    while (fatalError === null) {
      if (cursor >= items.length) return
      if (isOutOfBudget()) {
        onBudgetExceeded()
        return
      }
      const index = cursor
      cursor += 1
      const item = items[index]
      if (item === undefined) return

      try {
        await worker(item)
      } catch (error) {
        if (fatalError === null) {
          fatalError = error
        }
        return
      }
    }
  }

  const workerCount = Math.min(concurrency, items.length)
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
  if (fatalError !== null) {
    throw fatalError
  }
}

function isFatalSyncError(error: unknown): boolean {
  if (error instanceof MlApiError) {
    return error.status === 401 || error.status === 429
  }
  if (isCloudHttpError(error)) {
    return error.status === 401 || error.status === 429
  }
  return false
}

export function mapMlQuestionStatus(status?: string): 'pending' | 'answered' | 'expired' {
  const normalized = status?.toUpperCase()
  if (normalized === 'ANSWERED') return 'answered'
  if (
    normalized === 'CLOSED_UNANSWERED' ||
    normalized === 'DELETED' ||
    normalized === 'BANNED'
  ) {
    return 'expired'
  }
  return 'pending'
}

export function mapMlItem(item: MlItemSummary): {
  mlItemId: string
  name: string
  condition: 'new' | 'used'
  quantity: number
  price?: number
  status: 'published' | 'paused' | 'delisted' | 'sold'
  permalink?: string
  imageUrl?: string
} | null {
  if (!item) return null
  const title = item.title.trim()
  if (!title) return null

  return {
    mlItemId: item.id,
    name: title.slice(0, 160),
    condition: item.condition === 'new' ? 'new' : 'used',
    quantity: Math.max(1, item.available_quantity ?? 1),
    ...(typeof item.price === 'number' ? { price: item.price } : {}),
    status: mapMlStatus(item.status, item.sold_quantity),
    ...(item.permalink ? { permalink: item.permalink } : {}),
    ...(item.thumbnail
      ? { imageUrl: item.thumbnail.replace(/^http:\/\//, 'https://') }
      : {}),
  }
}

function mapMlStatus(
  status?: string,
  soldQuantity?: number,
): 'published' | 'paused' | 'delisted' | 'sold' {
  if (status === 'paused') return 'paused'
  if (status === 'closed' && (soldQuantity ?? 0) > 0) return 'sold'
  if (status === 'closed' || status === 'inactive') return 'delisted'
  return 'published'
}

function safeIso(raw: string, now: () => number): string {
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date(now()).toISOString()
}
