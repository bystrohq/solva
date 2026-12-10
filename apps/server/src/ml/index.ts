/**
 * Mercado Libre integration facade (`createMlService`).
 * Composes OAuth 2.0 + PKCE, typed API client, publisher, webhook processor and 8s backup poller.
 */
import type { FetchLike, MlIntegrationService } from '../contracts.js'
import { env } from '../env.js'
import type { Env } from '../env.js'
import type { ServerStore } from '../store.js'
import { MlApiClient } from './client.js'
import { MlHttpError, isMlHttpError } from './errors.js'
import { MlOAuth } from './oauth.js'
import { MlPoller } from './poller.js'
import { MlPublisher, resolveUsedCategoryId, sanitizeMlTitle } from './publisher.js'
import type { ResolveLocalImage } from './publisher.js'
import { MlWebhookHandler, extractResourceId, ingestMlOrder, ingestMlQuestion } from './webhook.js'
import type { OnNewQuestionHook } from './webhook.js'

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
  >
  fetchFn?: FetchLike
  timeoutMs?: number
  maxRetries?: number
  baseRetryDelayMs?: number
  resolveLocalImage?: ResolveLocalImage
  onNewQuestion?: OnNewQuestionHook
  now?: () => number
}

export interface MlServiceBundle extends MlIntegrationService {
  readonly oauth: MlOAuth
  readonly client: MlApiClient
  readonly poller: MlPoller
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

  const publisher = new MlPublisher({
    store: deps.store,
    oauth,
    client,
    defaultSiteId: config.ML_SITE_ID,
    ...(deps.resolveLocalImage ? { resolveLocalImage: deps.resolveLocalImage } : {}),
  })

  const webhook = new MlWebhookHandler({
    store: deps.store,
    client,
    defaultSiteId: config.ML_SITE_ID,
    ...(deps.onNewQuestion ? { onNewQuestion: deps.onNewQuestion } : {}),
  })

  const poller = new MlPoller({
    store: deps.store,
    oauth,
    client,
    config,
    ...(deps.onNewQuestion ? { onNewQuestion: deps.onNewQuestion } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  })

  return {
    oauth,
    client,
    poller,
    MlHttpError,

    buildAuthorizationUrl: () => oauth.buildAuthorizationUrl(),
    handleOAuthCallback: (code, state) => oauth.handleOAuthCallback(code, state),
    publishItem: (itemId, input) => publisher.publishItem(itemId, input),
    linkMlItem: (itemId, input) => publisher.linkMlItem(itemId, input),
    delistItem: (itemId, input) => publisher.delistItem(itemId, input),
    answerMlQuestion: (mlQuestionId, text) => client.postAnswer(mlQuestionId, text),
    handleWebhook: (payload) => webhook.handleWebhook(payload),
    pollQuestionsOnce: () => poller.pollQuestionsOnce(),
    startPolling: () => poller.start(),
    stopPolling: () => poller.stop(),
  }
}

export {
  MlApiClient,
  MlHttpError,
  MlOAuth,
  MlPoller,
  MlPublisher,
  MlWebhookHandler,
  extractResourceId,
  ingestMlOrder,
  ingestMlQuestion,
  isMlHttpError,
  resolveUsedCategoryId,
  sanitizeMlTitle,
}

export type {
  MlApiClientDeps,
  MlCategoryAttribute,
  MlCategoryAttributeValue,
  MlItemResponse,
  MlListingPrice,
  MlOrderItem,
  MlOrderResponse,
  MlQuestionResponse,
  MlShippingPreferences,
  MlUploadedPicture,
} from './client.js'
export type { MlHttpErrorOptions, MlHttpStatus } from './errors.js'
export type { MlOAuthConfig, MlOAuthDeps } from './oauth.js'
export type { MlPollerConfig, MlPollerDeps } from './poller.js'
export type { MlPublisherDeps, ResolveLocalImage } from './publisher.js'
export type { MlWebhookDeps, OnNewQuestionHook } from './webhook.js'
