/**
 * Typed HTTP client for Mercado Libre API (`https://api.mercadolibre.com`).
 *
 * Guarantees:
 * - 8s `AbortController` timeout per request.
 * - Automatic `Authorization: Bearer <token>` injection (never logged).
 * - Single refresh + single retry on `401`.
 * - Bounded backoff + `Retry-After` parsing on `429` (`MlHttpError(429, 'ml_rate_limited', ...)`).
 * - Up to 3 retries with exponential backoff on `500 | 502 | 503`.
 * - Hard guard preventing calls to blocked CloudFront search endpoints.
 * - Mandatory anti-ban `detectContactLeaks` check before `POST /answers`.
 */
import { POST_SALE_MAX_LENGTH, detectContactLeaks } from '@solva/shared'
import type { CountrySite } from '@solva/shared'
import type { FetchLike, MlCategoryDetail, MlCategorySummary } from '../contracts.js'
import { detectAllContactLeaks } from '../security/guardrails.js'
import { MlHttpError, isMlHttpError } from './errors.js'
import type { MlOAuth } from './oauth.js'

const ML_API_BASE = 'https://api.mercadolibre.com'
const DEFAULT_TIMEOUT_MS = 8000
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_BASE_RETRY_DELAY_MS = 250
const MAX_BACKOFF_MS = 2000

const FORBIDDEN_PATH_PATTERNS: readonly RegExp[] = [
  /^\/sites\/[^/]+\/search(?:$|[/?])/i,
  /^\/sites\/[^/]+\/domain_discovery\/search(?:$|[/?])/i,
]

export interface MlApiClientDeps {
  oauth: MlOAuth
  fetchFn?: FetchLike
  timeoutMs?: number
  maxRetries?: number
  baseRetryDelayMs?: number
}

export interface MlUploadedPicture {
  id: string
  url: string
}

export interface MlCategoryAttributeValue {
  id: string
  name: string
}

export interface MlCategoryAttribute {
  id: string
  name?: string
  value_type?: string
  value_max_length?: number
  default_unit?: string
  allowed_units?: Array<{ id: string; name: string }>
  tags?: Record<string, boolean | string | undefined>
  values?: MlCategoryAttributeValue[]
}

export interface MlSaleFeeDetails {
  percentage_fee?: number
  financing_add_on_fee?: number
  gross_amount?: number
  fixed_fee?: number
  meli_percentage_fee?: number
}

export interface MlListingPrice {
  listing_type_id: string
  listing_type_name?: string
  sale_fee_amount?: number
  listing_fee_amount?: number
  sale_fee_details?: MlSaleFeeDetails
  requires_picture?: boolean
  currency_id?: string
}

export interface MlFreeShippingConfig {
  condition?: { value?: number; type?: string }
  rule?: { default?: boolean; free_mode?: string; free_shipping_flag?: boolean }
}

export interface MlShippingPreferences {
  modes?: string[]
  free_configurations?: MlFreeShippingConfig[]
  local_pick_up?: boolean
  logistics?: Array<{ mode?: string; types?: Array<{ type?: string; default?: boolean }> }>
  [key: string]: unknown
}

export interface MlItemResponse {
  id: string
  title?: string
  price?: number
  currency_id?: string
  status?: string
  permalink?: string
  category_id?: string
  available_quantity?: number
  pictures?: Array<{ id?: string; url?: string; secure_url?: string }>
}

export interface MlQuestionResponse {
  id: number | string
  item_id: string
  text: string
  status?: string
  date_created?: string
  answer?: {
    text?: string
    status?: string
    date_created?: string
  } | null
  from?: {
    id?: number | string
    nickname?: string
  }
}

export interface MlOrderItem {
  item?: {
    id?: string
    title?: string
  }
  quantity?: number
  unit_price?: number
  full_unit_price?: number
}

export interface MlOrderResponse {
  id: number | string
  pack_id?: number | string | null
  status?: string
  total_amount?: number
  currency_id?: string
  date_created?: string
  date_closed?: string
  buyer?: {
    id?: number | string
    nickname?: string
  }
  seller?: {
    id?: number | string
    nickname?: string
  }
  order_items?: MlOrderItem[]
}

export interface MlUnreadMessageEntry {
  resource: string
  count?: number
}

export interface MlUnreadMessagesResponse {
  user_id?: number | string
  results?: MlUnreadMessageEntry[]
}

export interface MlPackMessageEntry {
  id: string
  from?: { user_id?: number | string }
  to?: { user_id?: number | string } | Array<{ user_id?: number | string }>
  text?: string | { plain?: string }
  message_date?: {
    received?: string
    created?: string
    available?: string
    read?: string | null
  }
  message_resources?: Array<{ id?: string; name?: string }>
}

export interface MlPackMessagesResponse {
  paging?: { limit?: number; offset?: number; total?: number }
  conversation_status?: { path?: string; status?: string }
  messages?: MlPackMessageEntry[]
}

export interface MlReviewEntry {
  id: number | string
  rate?: number
  title?: string
  content?: string
  date_created?: string
  likes?: number
  dislikes?: number
  status?: string
}

export interface MlItemReviewsResponse {
  paging?: { total?: number; limit?: number; offset?: number }
  rating_average?: number
  rating_levels?: {
    one_star?: number
    two_star?: number
    three_star?: number
    four_star?: number
    five_star?: number
  }
  reviews?: MlReviewEntry[]
}

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT'
  path: string
  headers?: Record<string, string>
  buildBody?: () => NonNullable<RequestInit['body']>
}

export class MlApiClient {
  private readonly oauth: MlOAuth
  private readonly fetchFn: FetchLike
  private readonly timeoutMs: number
  private readonly maxRetries: number
  private readonly baseRetryDelayMs: number

  constructor(deps: MlApiClientDeps) {
    this.oauth = deps.oauth
    this.fetchFn = deps.fetchFn ?? globalThis.fetch
    this.timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.maxRetries = deps.maxRetries ?? DEFAULT_MAX_RETRIES
    this.baseRetryDelayMs = deps.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS
  }

  async uploadPicture(
    buffer: Buffer,
    filename: string,
    mimeType: string,
  ): Promise<MlUploadedPicture> {
    const raw = await this.requestJson<Record<string, unknown>>({
      method: 'POST',
      path: '/pictures/items/upload',
      buildBody: () => {
        const form = new FormData()
        const blob = new Blob([new Uint8Array(buffer)], { type: mimeType })
        form.append('file', blob, filename)
        return form
      },
    })

    const id = typeof raw.id === 'string' ? raw.id : ''
    if (!id) {
      throw new MlHttpError(
        502,
        'ml_picture_upload_failed',
        'Mercado Libre no devolvió un ID al subir la imagen.',
      )
    }

    const variations = Array.isArray(raw.variations)
      ? (raw.variations as Array<Record<string, unknown>>)
      : []
    const firstVariation = variations[0]
    const url =
      (typeof raw.secure_url === 'string' && raw.secure_url) ||
      (typeof raw.url === 'string' && raw.url) ||
      (typeof firstVariation?.secure_url === 'string' && firstVariation.secure_url) ||
      (typeof firstVariation?.url === 'string' && firstVariation.url) ||
      ''

    return { id, url }
  }

  async getSiteCategories(siteId: CountrySite): Promise<MlCategorySummary[]> {
    const data = await this.requestJson<unknown>({
      method: 'GET',
      path: `/sites/${encodeURIComponent(siteId)}/categories`,
    })
    return Array.isArray(data) ? (data as MlCategorySummary[]) : []
  }

  async getCategory(categoryId: string): Promise<MlCategoryDetail> {
    return this.requestJson<MlCategoryDetail>({
      method: 'GET',
      path: `/categories/${encodeURIComponent(categoryId)}`,
    })
  }

  async searchUserItemsBySku(userId: string, sku: string): Promise<string[]> {
    const params = new URLSearchParams({ sku })
    const data = await this.requestJson<{ results?: string[] }>({
      method: 'GET',
      path: `/users/${encodeURIComponent(userId)}/items/search?${params.toString()}`,
    })
    return Array.isArray(data?.results)
      ? data.results.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
  }

  async getCategoryAttributes(categoryId: string): Promise<MlCategoryAttribute[]> {
    const data = await this.requestJson<unknown>({
      method: 'GET',
      path: `/categories/${encodeURIComponent(categoryId)}/attributes`,
    })
    return Array.isArray(data) ? (data as MlCategoryAttribute[]) : []
  }

  async getListingPrices(
    siteId: CountrySite,
    price: number,
    categoryId: string,
  ): Promise<MlListingPrice[]> {
    const params = new URLSearchParams({
      price: String(price),
      category_id: categoryId,
    })
    const data = await this.requestJson<unknown>({
      method: 'GET',
      path: `/sites/${encodeURIComponent(siteId)}/listing_prices?${params.toString()}`,
    })
    return Array.isArray(data) ? (data as MlListingPrice[]) : []
  }

  async getShippingPreferences(userId: string): Promise<MlShippingPreferences> {
    return this.requestJson<MlShippingPreferences>({
      method: 'GET',
      path: `/users/${encodeURIComponent(userId)}/shipping_preferences`,
    })
  }

  async createItem(payload: Record<string, unknown>): Promise<MlItemResponse> {
    return this.requestJson<MlItemResponse>({
      method: 'POST',
      path: '/items',
      headers: { 'content-type': 'application/json' },
      buildBody: () => JSON.stringify(payload),
    })
  }

  async setItemDescription(mlItemId: string, plainText: string): Promise<void> {
    await this.requestJson<unknown>({
      method: 'POST',
      path: `/items/${encodeURIComponent(mlItemId)}/description`,
      headers: { 'content-type': 'application/json' },
      buildBody: () => JSON.stringify({ plain_text: plainText }),
    })
  }

  async updateItem(
    mlItemId: string,
    patch: Record<string, unknown>,
  ): Promise<MlItemResponse> {
    return this.requestJson<MlItemResponse>({
      method: 'PUT',
      path: `/items/${encodeURIComponent(mlItemId)}`,
      headers: { 'content-type': 'application/json' },
      buildBody: () => JSON.stringify(patch),
    })
  }

  async getItem(mlItemId: string): Promise<MlItemResponse> {
    return this.requestJson<MlItemResponse>({
      method: 'GET',
      path: `/items/${encodeURIComponent(mlItemId)}`,
    })
  }

  async getQuestion(questionId: string): Promise<MlQuestionResponse> {
    return this.requestJson<MlQuestionResponse>({
      method: 'GET',
      path: `/questions/${encodeURIComponent(questionId)}`,
    })
  }

  async searchUnansweredQuestions(mlItemId: string): Promise<MlQuestionResponse[]> {
    const params = new URLSearchParams({
      item_id: mlItemId,
      status: 'UNANSWERED',
    })
    const data = await this.requestJson<{ questions?: MlQuestionResponse[] } | MlQuestionResponse[]>({
      method: 'GET',
      path: `/questions/search?${params.toString()}`,
    })
    if (Array.isArray(data)) return data
    return Array.isArray(data?.questions) ? data.questions : []
  }

  async postAnswer(mlQuestionId: string, text: string): Promise<void> {
    // Hardened anti-ban safeguard: never transmit contact info (incl. obfuscated leaks) to ML buyers.
    const leaks = detectAllContactLeaks(text)
    if (leaks.length > 0) {
      throw new MlHttpError(
        422,
        'contact_leak',
        'La respuesta incluye datos de contacto: Mercado Libre puede sancionar la cuenta.',
        { details: { reasons: leaks } },
      )
    }

    const numericId = Number(mlQuestionId)
    const questionIdPayload =
      Number.isSafeInteger(numericId) && /^\d+$/.test(mlQuestionId.trim())
        ? numericId
        : mlQuestionId

    await this.requestJson<unknown>({
      method: 'POST',
      path: '/answers',
      headers: { 'content-type': 'application/json' },
      buildBody: () => JSON.stringify({ question_id: questionIdPayload, text }),
    })
  }

  async getUnreadMessages(): Promise<MlUnreadMessagesResponse> {
    return this.requestJson<MlUnreadMessagesResponse>({
      method: 'GET',
      path: '/messages/unread?role=seller&tag=post_sale',
    })
  }

  async getPackMessages(packId: string, sellerId: string): Promise<MlPackMessagesResponse> {
    return this.requestJson<MlPackMessagesResponse>({
      method: 'GET',
      path: `/messages/packs/${encodeURIComponent(packId)}/sellers/${encodeURIComponent(sellerId)}?tag=post_sale&mark_as_read=false`,
    })
  }

  async getMessageById(messageId: string): Promise<MlPackMessageEntry> {
    return this.requestJson<MlPackMessageEntry>({
      method: 'GET',
      path: `/messages/${encodeURIComponent(messageId)}?tag=post_sale`,
    })
  }

  async sendPostSaleMessage(
    packId: string,
    sellerId: string,
    toUserId: string,
    text: string,
  ): Promise<MlPackMessageEntry> {
    const trimmed = text.trim()
    if (!trimmed) {
      throw new MlHttpError(400, 'invalid_body', 'El mensaje post-venta no puede estar vacío.')
    }
    if (trimmed.length > POST_SALE_MAX_LENGTH) {
      throw new MlHttpError(
        400,
        'message_too_long',
        `El mensaje post-venta supera el límite de ${POST_SALE_MAX_LENGTH} caracteres de Mercado Libre.`,
      )
    }

    const leaks = detectAllContactLeaks(trimmed)
    if (leaks.length > 0) {
      throw new MlHttpError(
        422,
        'contact_leak',
        'El mensaje incluye datos de contacto: Mercado Libre puede sancionar la cuenta.',
        { details: { reasons: leaks } },
      )
    }

    return this.requestJson<MlPackMessageEntry>({
      method: 'POST',
      path: `/messages/packs/${encodeURIComponent(packId)}/sellers/${encodeURIComponent(sellerId)}?tag=post_sale`,
      headers: { 'content-type': 'application/json' },
      buildBody: () =>
        JSON.stringify({
          from: { user_id: sellerId },
          to: { user_id: toUserId },
          text: trimmed,
        }),
    })
  }

  async getItemReviews(mlItemId: string): Promise<MlItemReviewsResponse | null> {
    try {
      return await this.requestJson<MlItemReviewsResponse>({
        method: 'GET',
        path: `/reviews/item/${encodeURIComponent(mlItemId)}`,
      })
    } catch (err) {
      if (isMlHttpError(err) && err.status === 404) {
        return null
      }
      throw err
    }
  }

  async searchOrders(sellerId: string, fromIso: string): Promise<MlOrderResponse[]> {
    const params = new URLSearchParams({
      seller: sellerId,
      'order.date_created.from': fromIso,
    })
    const data = await this.requestJson<{ results?: MlOrderResponse[] } | MlOrderResponse[]>({
      method: 'GET',
      path: `/orders/search?${params.toString()}`,
    })
    if (Array.isArray(data)) return data
    return Array.isArray(data?.results) ? data.results : []
  }

  async getOrder(orderId: string): Promise<MlOrderResponse> {
    return this.requestJson<MlOrderResponse>({
      method: 'GET',
      path: `/orders/${encodeURIComponent(orderId)}`,
    })
  }

  private async requestJson<T>(options: RequestOptions): Promise<T> {
    assertAllowedMlPath(options.path)

    let accessToken = await this.oauth.getValidAccessToken()
    let retried401 = false
    let transientAttempt = 0

    while (true) {
      let response: Response
      try {
        response = await this.fetchWithTimeout(`${ML_API_BASE}${options.path}`, {
          method: options.method,
          headers: {
            accept: 'application/json',
            ...options.headers,
            authorization: `Bearer ${accessToken}`,
          },
          ...(options.buildBody ? { body: options.buildBody() } : {}),
        })
      } catch (err) {
        if (isMlHttpError(err)) throw err
        if (transientAttempt < this.maxRetries) {
          await sleep(this.computeBackoffMs(transientAttempt))
          transientAttempt += 1
          continue
        }
        throw new MlHttpError(
          502,
          'ml_network_error',
          `No se pudo completar ${options.method} ${stripQuery(options.path)} contra Mercado Libre.`,
          { cause: err },
        )
      }

      if (response.status === 401 && !retried401) {
        retried401 = true
        accessToken = await this.oauth.refreshAccessToken()
        continue
      }

      if (response.status === 429) {
        const retryAfterSec = parseRetryAfterSeconds(response.headers.get('retry-after'))
        const body = await safeReadJson(response)
        const waitMs =
          retryAfterSec !== undefined
            ? retryAfterSec * 1000
            : this.computeBackoffMs(transientAttempt)

        if (transientAttempt < this.maxRetries && waitMs <= MAX_BACKOFF_MS) {
          await sleep(waitMs)
          transientAttempt += 1
          continue
        }

        throw new MlHttpError(
          429,
          'ml_rate_limited',
          'Mercado Libre limitó temporalmente las solicitudes (429).',
          {
            ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
            details: extractMlErrorDetails(429, body),
          },
        )
      }

      if (response.status === 500 || response.status === 502 || response.status === 503) {
        if (transientAttempt < this.maxRetries) {
          await sleep(this.computeBackoffMs(transientAttempt))
          transientAttempt += 1
          continue
        }
        const body = await safeReadJson(response)
        throw new MlHttpError(
          502,
          'ml_upstream_error',
          `Mercado Libre devolvió HTTP ${response.status} en ${options.method} ${stripQuery(options.path)}.`,
          { details: extractMlErrorDetails(response.status, body) },
        )
      }

      if (!response.ok) {
        const body = await safeReadJson(response)
        throw mapMlErrorResponse(response.status, options.method, options.path, body)
      }

      if (response.status === 204) {
        return undefined as T
      }

      const body = await safeReadJson(response)
      return body as T
    }
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      return await this.fetchFn(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  private computeBackoffMs(attempt: number): number {
    if (this.baseRetryDelayMs <= 0) return 0
    return Math.min(this.baseRetryDelayMs * 2 ** attempt, MAX_BACKOFF_MS)
  }
}

function assertAllowedMlPath(path: string): void {
  for (const pattern of FORBIDDEN_PATH_PATTERNS) {
    if (pattern.test(path)) {
      throw new MlHttpError(
        403,
        'ml_endpoint_forbidden',
        'Los endpoints públicos de búsqueda y domain_discovery de Mercado Libre devuelven 403 y están deshabilitados.',
      )
    }
  }
}

function stripQuery(path: string): string {
  const idx = path.indexOf('?')
  return idx === -1 ? path : path.slice(0, idx)
}

function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined
  const trimmed = headerValue.trim()
  if (/^\d+$/.test(trimmed)) {
    const sec = Number.parseInt(trimmed, 10)
    return Number.isFinite(sec) && sec >= 0 ? sec : undefined
  }
  const dateMs = Date.parse(trimmed)
  if (Number.isFinite(dateMs)) {
    const deltaSec = Math.ceil((dateMs - Date.now()) / 1000)
    return Math.max(0, deltaSec)
  }
  return undefined
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}

function extractMlErrorDetails(status: number, body: unknown): Record<string, unknown> {
  const details: Record<string, unknown> = { mlStatus: status }
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>
    if (typeof record.error === 'string') details.error = record.error
    if (typeof record.message === 'string') details.message = record.message
    if (Array.isArray(record.cause)) details.cause = record.cause
  }
  return details
}

function mapMlErrorResponse(
  status: number,
  method: string,
  path: string,
  body: unknown,
): MlHttpError {
  const details = extractMlErrorDetails(status, body)
  const mlMessage =
    typeof details.message === 'string' && details.message.trim()
      ? details.message
      : `Mercado Libre rechazó ${method} ${stripQuery(path)} (HTTP ${status}).`

  if (status === 400 || status === 422) {
    return new MlHttpError(422, 'ml_validation', mlMessage, { details })
  }
  if (status === 401) {
    return new MlHttpError(401, 'ml_unauthorized', 'Token de Mercado Libre no autorizado.', {
      details,
    })
  }
  if (status === 403) {
    return new MlHttpError(403, 'ml_forbidden', mlMessage, { details })
  }
  if (status === 404) {
    return new MlHttpError(404, 'ml_not_found', mlMessage, { details })
  }
  if (status === 409) {
    return new MlHttpError(409, 'ml_conflict', mlMessage, { details })
  }
  return new MlHttpError(502, 'ml_upstream_error', mlMessage, { details })
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve) => setTimeout(resolve, ms))
}
