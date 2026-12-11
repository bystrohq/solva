/**
 * Backup poller for Mercado Libre unanswered questions (8s default), orders (30s default),
 * and unread post-sale messages (15s default).
 *
 * Used when local dev cannot receive public HTTPS webhooks.
 * Respects `429` rate limits with exponential backoff and `Retry-After`, uses reentrancy
 * guards to prevent overlapping polls, and applies a 2-minute overlap lookback on orders.
 */
import type { CountrySite } from '@solva/shared'
import type { Env } from '../env.js'
import type { ServerStore } from '../store.js'
import type { MlApiClient } from './client.js'
import { isMlHttpError } from './errors.js'
import { parsePackResource } from './messages.js'
import type { MlPostSaleService } from './messages.js'
import type { MlOAuth } from './oauth.js'
import { ingestMlOrder, ingestMlQuestion } from './webhook.js'
import type { OnNewQuestionHook } from './webhook.js'

const MAX_BACKOFF_MS = 5 * 60 * 1000
const INITIAL_ORDERS_LOOKBACK_MS = 24 * 60 * 60 * 1000
const ORDERS_OVERLAP_LOOKBACK_MS = 2 * 60 * 1000
const DEFAULT_MESSAGES_POLL_INTERVAL_MS = 15_000

export type MlPollerConfig = Pick<
  Env,
  'ML_POLL_INTERVAL_MS' | 'ML_ORDERS_POLL_INTERVAL_MS' | 'ML_SITE_ID'
> &
  Partial<Pick<Env, 'ML_MESSAGES_POLL_INTERVAL_MS'>>

export interface MlPollerDeps {
  store: ServerStore
  oauth: MlOAuth
  client: MlApiClient
  config: MlPollerConfig
  onNewQuestion?: OnNewQuestionHook
  postSale?: MlPostSaleService
  now?: () => number
}

export class MlPoller {
  private readonly store: ServerStore
  private readonly oauth: MlOAuth
  private readonly client: MlApiClient
  private readonly pollIntervalMs: number
  private readonly ordersPollIntervalMs: number
  private readonly messagesPollIntervalMs: number
  private readonly defaultSiteId: CountrySite
  private readonly onNewQuestion?: OnNewQuestionHook
  private readonly postSale?: MlPostSaleService
  private readonly now: () => number

  private running = false
  private questionsRunning = false
  private ordersRunning = false
  private messagesRunning = false
  private questionsTimer: ReturnType<typeof setTimeout> | null = null
  private ordersTimer: ReturnType<typeof setTimeout> | null = null
  private messagesTimer: ReturnType<typeof setTimeout> | null = null
  private questions429Streak = 0
  private orders429Streak = 0
  private messages429Streak = 0
  private questionsNextDelayMs: number
  private ordersNextDelayMs: number
  private messagesNextDelayMs: number
  private lastOrdersPollMs: number | null = null

  constructor(deps: MlPollerDeps) {
    this.store = deps.store
    this.oauth = deps.oauth
    this.client = deps.client
    this.pollIntervalMs = deps.config.ML_POLL_INTERVAL_MS
    this.ordersPollIntervalMs = deps.config.ML_ORDERS_POLL_INTERVAL_MS
    this.messagesPollIntervalMs =
      deps.config.ML_MESSAGES_POLL_INTERVAL_MS ?? DEFAULT_MESSAGES_POLL_INTERVAL_MS
    this.defaultSiteId = deps.config.ML_SITE_ID
    if (deps.onNewQuestion) {
      this.onNewQuestion = deps.onNewQuestion
    }
    if (deps.postSale) {
      this.postSale = deps.postSale
    }
    this.now = deps.now ?? (() => Date.now())
    this.questionsNextDelayMs = this.pollIntervalMs
    this.ordersNextDelayMs = this.ordersPollIntervalMs
    this.messagesNextDelayMs = this.messagesPollIntervalMs
  }

  getQuestionsDelayMs(): number {
    return this.questionsNextDelayMs
  }

  getOrdersDelayMs(): number {
    return this.ordersNextDelayMs
  }

  getMessagesDelayMs(): number {
    return this.messagesNextDelayMs
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.scheduleQuestionsTick(this.questionsNextDelayMs)
    this.scheduleOrdersTick(this.ordersNextDelayMs)
    this.scheduleMessagesTick(this.messagesNextDelayMs)
  }

  stop(): void {
    this.running = false
    if (this.questionsTimer) {
      clearTimeout(this.questionsTimer)
      this.questionsTimer = null
    }
    if (this.ordersTimer) {
      clearTimeout(this.ordersTimer)
      this.ordersTimer = null
    }
    if (this.messagesTimer) {
      clearTimeout(this.messagesTimer)
      this.messagesTimer = null
    }
  }

  async pollQuestionsOnce(): Promise<number> {
    if (this.questionsRunning || !this.oauth.isConnected()) {
      return 0
    }

    this.questionsRunning = true
    try {
      const items = this.store.listPublishedMlItems()
      let ingested = 0

      for (const item of items) {
        if (!item.mlItemId) continue

        try {
          const unanswered = await this.client.searchUnansweredQuestions(item.mlItemId)
          this.questions429Streak = 0
          this.questionsNextDelayMs = this.pollIntervalMs

          for (const mlQuestion of unanswered) {
            const saved = await ingestMlQuestion(
              item,
              mlQuestion,
              this.store,
              this.onNewQuestion,
            )
            if (saved) {
              ingested += 1
            }
          }
        } catch (err) {
          if (isMlHttpError(err) && err.status === 429) {
            this.questions429Streak += 1
            this.questionsNextDelayMs = computeRateLimitBackoffMs(
              this.pollIntervalMs,
              this.questions429Streak,
              err.retryAfterSec,
            )
            break
          }
          // Swallow transient per-item errors so one broken item does not kill polling.
        }
      }

      return ingested
    } finally {
      this.questionsRunning = false
    }
  }

  async pollOrdersOnce(): Promise<number> {
    if (this.ordersRunning || !this.oauth.isConnected()) {
      return 0
    }

    const conn = this.store.getMlConnection()
    if (!conn?.userId) {
      return 0
    }

    this.ordersRunning = true
    try {
      const fromMs =
        this.lastOrdersPollMs !== null
          ? Math.max(0, this.lastOrdersPollMs - ORDERS_OVERLAP_LOOKBACK_MS)
          : Math.max(0, this.now() - INITIAL_ORDERS_LOOKBACK_MS)
      const fromIso = new Date(fromMs).toISOString()

      const orders = await this.client.searchOrders(conn.userId, fromIso)
      this.orders429Streak = 0
      this.ordersNextDelayMs = this.ordersPollIntervalMs

      let soldCount = 0
      for (const order of orders) {
        const soldItems = ingestMlOrder(order, this.store, this.defaultSiteId)
        soldCount += soldItems.length
      }

      this.lastOrdersPollMs = this.now()
      return soldCount
    } catch (err) {
      if (isMlHttpError(err) && err.status === 429) {
        this.orders429Streak += 1
        this.ordersNextDelayMs = computeRateLimitBackoffMs(
          this.ordersPollIntervalMs,
          this.orders429Streak,
          err.retryAfterSec,
        )
      }
      return 0
    } finally {
      this.ordersRunning = false
    }
  }

  async pollMessagesOnce(): Promise<number> {
    if (this.messagesRunning || !this.oauth.isConnected() || !this.postSale) {
      return 0
    }

    this.messagesRunning = true
    try {
      const unread = await this.client.getUnreadMessages()
      this.messages429Streak = 0
      this.messagesNextDelayMs = this.messagesPollIntervalMs

      const entries = Array.isArray(unread?.results) ? unread.results : []
      let ingested = 0

      for (const entry of entries) {
        const parsed = parsePackResource(entry.resource)
        if (!parsed) continue

        try {
          const added = await this.postSale.ingestPackMessages(parsed.packId, parsed.sellerId)
          ingested += added.length
        } catch (err) {
          if (isMlHttpError(err) && err.status === 429) {
            throw err
          }
          // Swallow transient per-pack errors so remaining packs still sync.
        }
      }

      return ingested
    } catch (err) {
      if (isMlHttpError(err) && err.status === 429) {
        this.messages429Streak += 1
        this.messagesNextDelayMs = computeRateLimitBackoffMs(
          this.messagesPollIntervalMs,
          this.messages429Streak,
          err.retryAfterSec,
        )
      }
      return 0
    } finally {
      this.messagesRunning = false
    }
  }

  private scheduleQuestionsTick(delayMs: number): void {
    if (!this.running) return
    this.questionsTimer = setTimeout(() => {
      void this.pollQuestionsOnce().finally(() => {
        if (this.running) {
          this.scheduleQuestionsTick(this.questionsNextDelayMs)
        }
      })
    }, delayMs)
    this.questionsTimer.unref?.()
  }

  private scheduleOrdersTick(delayMs: number): void {
    if (!this.running) return
    this.ordersTimer = setTimeout(() => {
      void this.pollOrdersOnce().finally(() => {
        if (this.running) {
          this.scheduleOrdersTick(this.ordersNextDelayMs)
        }
      })
    }, delayMs)
    this.ordersTimer.unref?.()
  }

  private scheduleMessagesTick(delayMs: number): void {
    if (!this.running) return
    this.messagesTimer = setTimeout(() => {
      void this.pollMessagesOnce().finally(() => {
        if (this.running) {
          this.scheduleMessagesTick(this.messagesNextDelayMs)
        }
      })
    }, delayMs)
    this.messagesTimer.unref?.()
  }
}

function computeRateLimitBackoffMs(
  baseMs: number,
  streak: number,
  retryAfterSec?: number,
): number {
  const exponential = Math.min(baseMs * 2 ** streak, MAX_BACKOFF_MS)
  const retryAfterMs = retryAfterSec !== undefined ? retryAfterSec * 1000 : 0
  return Math.min(Math.max(exponential, retryAfterMs), MAX_BACKOFF_MS)
}
