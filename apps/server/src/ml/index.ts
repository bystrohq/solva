/**
 * Mercado Libre integration facade (`createMlService`).
 * Composes OAuth 2.0 + PKCE, typed API client, official category tree resolver,
 * live `listing_prices` + `shipping_preferences` pricing service, hardened publisher,
 * post-sale messaging, read-only product reviews, webhook processor, and backup poller.
 */
import type { FetchLike, MlFeeQuoteInput, MlIntegrationService } from '../contracts.js'
import { env } from '../env.js'
import type { Env } from '../env.js'
import type { ServerStore } from '../store.js'
import { buildItemAttributes } from './attributes.js'
import type { MlItemAttributePayload } from './attributes.js'
import { MlCategoryResolver, resolveUsedCategoryId } from './categories.js'
import type { MlCategoryResolverDeps } from './categories.js'
import { MlApiClient } from './client.js'
import { MlHttpError, isMlHttpError } from './errors.js'
import { MlPostSaleService, normalizeMlMessage, parsePackResource } from './messages.js'
import { MlOAuth } from './oauth.js'
import { MlPoller } from './poller.js'
import { MlPricingService } from './pricing.js'
import type { MlPricingServiceDeps } from './pricing.js'
import {
  MAX_ML_PICTURE_BYTES,
  MAX_ML_PICTURE_DIMENSION,
  MlPublisher,
  isPublicHttpUrl,
  optimizeImageForMl,
  sanitizeMlTitle,
} from './publisher.js'
import type { ResolveLocalImage } from './publisher.js'
import { MlReviewsService } from './reviews.js'
import { MlWebhookHandler, extractResourceId, ingestMlOrder, ingestMlQuestion } from './webhook.js'
import type { OnNewQuestionHook } from './webhook.js'

/**
 * Demo-only fallback for apps whose `/pictures/items/upload` is blocked by ML PolicyAgent:
 * uploads the optimized JPEG to catbox.moe and returns its public HTTPS URL. Disabled
 * unless `DEMO_IMAGE_HOST=catbox`.
 */
function createCatboxUploader(fetchFn: FetchLike): (buffer: Buffer) => Promise<string | null> {
  return async (buffer) => {
    try {
      const form = new FormData()
      form.append('reqtype', 'fileupload')
      form.append(
        'fileToUpload',
        new Blob([new Uint8Array(buffer)], { type: 'image/jpeg' }),
        'solva-crop.jpg',
      )
      const res = await fetchFn('https://catbox.moe/user/api.php', { method: 'POST', body: form })
      if (!res.ok) return null
      const url = (await res.text()).trim()
      return /^https:\/\/\S+$/i.test(url) ? url : null
    } catch {
      return null
    }
  }
}

export interface MlServiceDeps {
  store: ServerStore
  config?: Pick<
    Env,
    | 'ML_CLIENT_ID'
    | 'ML_CLIENT_SECRET'
    | 'ML_SITE_ID'
    | 'ML_REDIRECT_URI'
    | 'ML_POLL_INTERVAL_MS'
    | 'ML_ORDERS_POLL_INTERVAL_MS'
    | 'TOKEN_ENCRYPTION_KEY'
  > &
    Partial<Pick<Env, 'ML_MESSAGES_POLL_INTERVAL_MS' | 'ML_REVIEWS_CACHE_TTL_MS' | 'DEMO_IMAGE_HOST'>>
  fetchFn?: FetchLike
  timeoutMs?: number
  maxRetries?: number
  baseRetryDelayMs?: number
  resolveLocalImage?: ResolveLocalImage
  onNewQuestion?: OnNewQuestionHook
  /** Demo-only fallback: upload an optimized crop to a public host when ML blocks pictures. */
  uploadPublicImage?: (buffer: Buffer) => Promise<string | null>
  now?: () => number
}

export interface MlServiceBundle extends MlIntegrationService {
  readonly oauth: MlOAuth
  readonly client: MlApiClient
  readonly categoryResolver: MlCategoryResolver
  readonly pricing: MlPricingService
  readonly poller: MlPoller
  readonly postSale: MlPostSaleService
  readonly reviews: MlReviewsService
  readonly webhook: MlWebhookHandler
  readonly MlHttpError: typeof MlHttpError
}

export function createMlService(deps: MlServiceDeps): MlServiceBundle {
  const config = deps.config ?? env

  const oauth = new MlOAuth({
    store: deps.store,
    config,
    ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
    ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  })

  const client = new MlApiClient({
    oauth,
    ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
    ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
    ...(deps.maxRetries !== undefined ? { maxRetries: deps.maxRetries } : {}),
    ...(deps.baseRetryDelayMs !== undefined ? { baseRetryDelayMs: deps.baseRetryDelayMs } : {}),
  })

  const categoryResolver = new MlCategoryResolver({
    client,
    oauth,
    ...(deps.now ? { now: deps.now } : {}),
  })

  const pricing = new MlPricingService({
    store: deps.store,
    oauth,
    client,
    categoryResolver,
    ...(deps.now ? { now: deps.now } : {}),
  })

  const publisher = new MlPublisher({
    store: deps.store,
    oauth,
    client,
    defaultSiteId: config.ML_SITE_ID,
    ...(deps.resolveLocalImage ? { resolveLocalImage: deps.resolveLocalImage } : {}),
    resolveCategoryId: (item, siteId, explicitCategoryId) =>
      categoryResolver.resolveCategory(item, siteId, explicitCategoryId),
    getRealFeeQuote: (input) => pricing.getRealFeeQuote(input),
    ...(deps.uploadPublicImage
      ? { uploadPublicImage: deps.uploadPublicImage }
      : config.DEMO_IMAGE_HOST === 'catbox'
        ? { uploadPublicImage: createCatboxUploader(deps.fetchFn ?? fetch) }
        : {}),
  })

  const postSale = new MlPostSaleService({
    store: deps.store,
    oauth,
    client,
  })

  const reviews = new MlReviewsService({
    store: deps.store,
    oauth,
    client,
    ...(config.ML_REVIEWS_CACHE_TTL_MS !== undefined
      ? { cacheTtlMs: config.ML_REVIEWS_CACHE_TTL_MS }
      : {}),
    ...(deps.now ? { now: deps.now } : {}),
  })

  const webhook = new MlWebhookHandler({
    store: deps.store,
    client,
    defaultSiteId: config.ML_SITE_ID,
    postSale,
    ...(deps.onNewQuestion ? { onNewQuestion: deps.onNewQuestion } : {}),
  })

  const poller = new MlPoller({
    store: deps.store,
    oauth,
    client,
    config,
    postSale,
    ...(deps.onNewQuestion ? { onNewQuestion: deps.onNewQuestion } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  })

  return {
    oauth,
    client,
    categoryResolver,
    pricing,
    poller,
    postSale,
    reviews,
    webhook,
    MlHttpError,

    isConnected: () => oauth.isConnected(),
    buildAuthorizationUrl: () => oauth.buildAuthorizationUrl(),
    handleOAuthCallback: (code, state) => oauth.handleOAuthCallback(code, state),
    publishItem: (itemId, input) => publisher.publishItem(itemId, input),
    linkMlItem: (itemId, input) => publisher.linkMlItem(itemId, input),
    delistItem: (itemId, input) => publisher.delistItem(itemId, input),
    answerMlQuestion: (mlQuestionId, text) => client.postAnswer(mlQuestionId, text),
    isWebhookDuplicate: (eventId) => webhook.isDuplicate(eventId),
    handleWebhook: (payload) => webhook.handleWebhook(payload),
    pollQuestionsOnce: () => poller.pollQuestionsOnce(),
    pollOrdersOnce: () => poller.pollOrdersOnce(),
    pollMessagesOnce: () => poller.pollMessagesOnce(),
    fetchPackMessages: (packId) => postSale.fetchPackMessages(packId),
    sendPackMessage: (packId, text, options) => postSale.sendPackMessage(packId, text, options),
    getItemReviews: (itemId, options) => reviews.getItemReviews(itemId, options),
    startPolling: () => poller.start(),
    stopPolling: () => poller.stop(),
    getRealFeeQuote: (input: MlFeeQuoteInput) => pricing.getRealFeeQuote(input),
  }
}

export {
  MAX_ML_PICTURE_BYTES,
  MAX_ML_PICTURE_DIMENSION,
  MlApiClient,
  MlCategoryResolver,
  MlHttpError,
  MlOAuth,
  MlPoller,
  MlPostSaleService,
  MlPricingService,
  MlPublisher,
  MlReviewsService,
  MlWebhookHandler,
  buildItemAttributes,
  extractResourceId,
  ingestMlOrder,
  ingestMlQuestion,
  isMlHttpError,
  isPublicHttpUrl,
  normalizeMlMessage,
  optimizeImageForMl,
  parsePackResource,
  resolveUsedCategoryId,
  sanitizeMlTitle,
}

export type {
  MlApiClientDeps,
  MlCategoryAttribute,
  MlCategoryAttributeValue,
  MlFreeShippingConfig,
  MlItemResponse,
  MlItemReviewsResponse,
  MlListingPrice,
  MlOrderItem,
  MlOrderResponse,
  MlPackMessageEntry,
  MlPackMessagesResponse,
  MlQuestionResponse,
  MlReviewEntry,
  MlSaleFeeDetails,
  MlShippingPreferences,
  MlUnreadMessageEntry,
  MlUnreadMessagesResponse,
  MlUploadedPicture,
} from './client.js'
export type { MlCategoryResolverDeps, MlItemAttributePayload, MlPricingServiceDeps }
export type { MlHttpErrorOptions, MlHttpStatus } from './errors.js'
export type {
  MlPostSaleServiceDeps,
  NormalizeMlMessageContext,
  ParsedPackResource,
} from './messages.js'
export type { MlOAuthConfig, MlOAuthDeps } from './oauth.js'
export type { MlPollerConfig, MlPollerDeps } from './poller.js'
export type { MlPublisherDeps, ResolveLocalImage } from './publisher.js'
export type { MlReviewsServiceDeps } from './reviews.js'
export type { MlWebhookDeps, OnNewQuestionHook } from './webhook.js'
