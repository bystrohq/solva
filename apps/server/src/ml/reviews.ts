/**
 * Strictly read-only product reviews reader (`GET /reviews/item/{ITEM_ID}`).
 *
 * Mercado Libre does not expose a public seller reply API for item reviews;
 * every response returned here carries `readOnly: true` and uses SQLite caching
 * (`item_reviews_cache`) to minimize upstream load.
 */
import type { ItemReviewsResponse, ProductReviewItem } from '@vendetodo/shared'
import type { ServerStore } from '../store.js'
import type { MlApiClient, MlReviewEntry } from './client.js'
import { MlHttpError } from './errors.js'
import type { MlOAuth } from './oauth.js'

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000

export interface MlReviewsServiceDeps {
  store: ServerStore
  oauth: MlOAuth
  client: MlApiClient
  cacheTtlMs?: number
  now?: () => number
}

export class MlReviewsService {
  private readonly store: ServerStore
  private readonly oauth: MlOAuth
  private readonly client: MlApiClient
  private readonly cacheTtlMs: number
  private readonly now: () => number

  constructor(deps: MlReviewsServiceDeps) {
    this.store = deps.store
    this.oauth = deps.oauth
    this.client = deps.client
    this.cacheTtlMs = deps.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
    this.now = deps.now ?? (() => Date.now())
  }

  async getItemReviews(
    itemId: string,
    options?: { refresh?: boolean },
  ): Promise<ItemReviewsResponse> {
    const item = this.store.findItem(itemId)
    if (!item) {
      throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }

    if (!item.mlItemId) {
      throw new MlHttpError(
        409,
        'not_published',
        'El ítem todavía no tiene publicación en Mercado Libre.',
      )
    }

    const nowMs = this.now()
    const cached = this.store.getItemReviewsCache(itemId)
    const hasMatchingCache = Boolean(cached && cached.mlItemId === item.mlItemId)

    if (hasMatchingCache && cached && !options?.refresh) {
      const fetchedMs = Date.parse(cached.fetchedAt)
      if (Number.isFinite(fetchedMs) && nowMs - fetchedMs <= this.cacheTtlMs) {
        return {
          ...cached,
          readOnly: true,
          source: 'cache',
        }
      }
    }

    if (!this.oauth.isConnected()) {
      if (hasMatchingCache && cached) {
        return {
          ...cached,
          readOnly: true,
          source: 'cache',
        }
      }
      return {
        itemId: item.id,
        mlItemId: item.mlItemId,
        ratingAverage: 0,
        total: 0,
        ratingLevels: {
          oneStar: 0,
          twoStar: 0,
          threeStar: 0,
          fourStar: 0,
          fiveStar: 0,
        },
        reviews: [],
        readOnly: true,
        fetchedAt: new Date(nowMs).toISOString(),
        source: 'disconnected',
      }
    }

    const raw = await this.client.getItemReviews(item.mlItemId)
    const fetchedAt = new Date(this.now()).toISOString()

    const mappedReviews: ProductReviewItem[] = (raw?.reviews ?? [])
      .slice(0, 100)
      .map((entry) => mapReviewEntry(entry, fetchedAt))

    const total = toNonNegativeInt(raw?.paging?.total ?? mappedReviews.length)
    const ratingAverage = clampRating(raw?.rating_average ?? 0)

    const response: ItemReviewsResponse = {
      itemId: item.id,
      mlItemId: item.mlItemId,
      ratingAverage,
      total,
      ratingLevels: {
        oneStar: toNonNegativeInt(raw?.rating_levels?.one_star),
        twoStar: toNonNegativeInt(raw?.rating_levels?.two_star),
        threeStar: toNonNegativeInt(raw?.rating_levels?.three_star),
        fourStar: toNonNegativeInt(raw?.rating_levels?.four_star),
        fiveStar: toNonNegativeInt(raw?.rating_levels?.five_star),
      },
      reviews: mappedReviews,
      readOnly: true,
      fetchedAt,
      source: 'ml',
    }

    this.store.saveItemReviewsCache(response)
    return response
  }
}

function mapReviewEntry(entry: MlReviewEntry, fallbackIso: string): ProductReviewItem {
  const title = entry.title?.trim()
  const status = entry.status?.trim()
  return {
    id: String(entry.id).slice(0, 64),
    rate: clampRating(entry.rate ?? 0),
    ...(title ? { title: title.slice(0, 240) } : {}),
    content: (entry.content ?? '').slice(0, 4000),
    dateCreated: normalizeIsoUtc(entry.date_created, fallbackIso),
    likes: toNonNegativeInt(entry.likes),
    dislikes: toNonNegativeInt(entry.dislikes),
    ...(status ? { status: status.slice(0, 40) } : {}),
  }
}

function clampRating(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(5, Math.max(0, Math.round(value * 100) / 100))
}

function toNonNegativeInt(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) return 0
  return Math.max(0, Math.trunc(value))
}

function normalizeIsoUtc(raw: string | undefined, fallbackIso: string): string {
  if (raw) {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return fallbackIso
}
