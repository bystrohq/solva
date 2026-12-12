/**
 * Cliente mínimo de Mercado Libre para el modo cloud.
 *
 * No reemplaza al cliente del servidor local (que tiene publicación completa,
 * atributos y post-venta). Cubre el MVP: identidad, ítems publicados,
 * preguntas sin responder, respuesta y publicación simple.
 */
import { z } from 'zod'
import { detectAllContactLeaks } from '@solva/shared'
import { CloudHttpError } from '../lib/errors.js'

const ML_API_BASE = 'https://api.mercadolibre.com'
const DEFAULT_TIMEOUT_MS = 12_000

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export class MlApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'MlApiError'
  }
}

export const MlUserMeSchema = z.object({
  id: z.union([z.number(), z.string()]),
  nickname: z.string().optional(),
  site_id: z.string().optional(),
  email: z.string().optional(),
})

export const MlTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.coerce.number().positive(),
  scope: z.string().optional(),
  user_id: z.union([z.number(), z.string()]).optional(),
  refresh_token: z.string().min(1).optional(),
})

const MlSearchItemsSchema = z.object({
  results: z.array(z.string()).default([]),
  paging: z
    .object({
      total: z.number().optional(),
      offset: z.number().optional(),
      limit: z.number().optional(),
    })
    .optional(),
})

// ML deprecó el multiget `/items?ids=` (responde 403 ResourceDeprecated),
// así que el detalle se pide ítem por ítem contra `/items/{id}`.
const MlItemDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  price: z.number().optional(),
  currency_id: z.string().optional(),
  status: z.string().optional(),
  permalink: z.string().optional(),
  thumbnail: z.string().optional(),
  condition: z.string().optional(),
  available_quantity: z.number().optional(),
  sold_quantity: z.number().optional(),
  category_id: z.string().optional(),
})

const MlQuestionSchema = z.object({
  id: z.union([z.number(), z.string()]),
  text: z.string(),
  status: z.string().optional(),
  date_created: z.string().optional(),
  item_id: z.string().optional(),
  from: z
    .object({
      id: z.union([z.number(), z.string()]).optional(),
      nickname: z.string().optional(),
    })
    .nullish(),
  answer: z
    .object({
      text: z.string().optional(),
      date_created: z.string().optional(),
    })
    .nullish(),
})
export type MlQuestion = z.infer<typeof MlQuestionSchema>

const MlQuestionsResponseSchema = z.union([
  z.array(MlQuestionSchema),
  z.object({ questions: z.array(MlQuestionSchema).default([]) }),
])

const MlItemResponseSchema = z.object({
  id: z.string(),
  permalink: z.string().optional(),
  status: z.string().optional(),
  title: z.string().optional(),
  price: z.number().optional(),
})

const MlCategoryPredictionSchema = z.object({
  id: z.string().optional(),
  category_id: z.string().optional(),
  category_name: z.string().optional(),
})

export type MlItemSummary = z.infer<typeof MlItemDetailSchema>
export type MlPublishedItem = z.infer<typeof MlItemResponseSchema>

export class MlApiClient {
  private readonly fetchFn: FetchLike
  private readonly timeoutMs: number

  constructor(options: { fetchFn?: FetchLike; timeoutMs?: number } = {}) {
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init))
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async getMe(accessToken: string): Promise<z.infer<typeof MlUserMeSchema>> {
    return this.request('/users/me', accessToken, MlUserMeSchema)
  }

  async searchUserItems(
    accessToken: string,
    mlUserId: string,
    limit = 50,
    offset = 0,
  ): Promise<{ ids: string[]; total: number }> {
    const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 100)
    const safeOffset = Math.max(Math.floor(offset), 0)
    const params = new URLSearchParams({
      limit: String(safeLimit),
      offset: String(safeOffset),
    })
    const parsed = await this.request(
      `/users/${encodeURIComponent(mlUserId)}/items/search?${params.toString()}`,
      accessToken,
      MlSearchItemsSchema,
    )
    return { ids: parsed.results, total: parsed.paging?.total ?? parsed.results.length }
  }

  async getItems(accessToken: string, ids: string[]): Promise<MlItemSummary[]> {
    if (ids.length === 0) return []
    const items: MlItemSummary[] = []

    // De a 6 para no encender el rate limit de ML; el orden del search se respeta.
    for (let i = 0; i < ids.length; i += 6) {
      const chunk = ids.slice(i, i + 6)
      const batch = await Promise.all(
        chunk.map(async (id) => {
          try {
            return await this.request(
              `/items/${encodeURIComponent(id)}`,
              accessToken,
              MlItemDetailSchema,
            )
          } catch (error) {
            // Una publicación borrada no debe tirar abajo todo el sync.
            if (error instanceof MlApiError && error.status === 404) return null
            throw error
          }
        }),
      )
      for (const item of batch) if (item) items.push(item)
    }
    return items
  }

  async searchUnansweredQuestions(
    accessToken: string,
    mlItemId: string,
  ): Promise<MlQuestion[]> {
    const params = new URLSearchParams({ item_id: mlItemId, status: 'UNANSWERED' })
    const parsed = await this.request(
      `/questions/search?${params.toString()}`,
      accessToken,
      MlQuestionsResponseSchema,
    )
    return Array.isArray(parsed) ? parsed : parsed.questions
  }

  async getQuestion(accessToken: string, mlQuestionId: string): Promise<MlQuestion> {
    return this.request(
      `/questions/${encodeURIComponent(mlQuestionId)}`,
      accessToken,
      MlQuestionSchema,
    )
  }

  async postAnswer(accessToken: string, mlQuestionId: string, text: string): Promise<void> {
    // Defense-in-depth anti-ban guard: block contact leaks even if a caller skips route validation.
    const leaks = detectAllContactLeaks(text)
    if (leaks.length > 0) {
      throw new CloudHttpError(
        422,
        'contact_leak',
        'La respuesta incluye datos de contacto: Mercado Libre puede sancionar la cuenta.',
        { reasons: leaks },
      )
    }

    const numericId = Number(mlQuestionId)
    const questionId =
      Number.isSafeInteger(numericId) && /^\d+$/.test(mlQuestionId.trim())
        ? numericId
        : mlQuestionId
    await this.request(
      '/answers',
      accessToken,
      z.unknown(),
      {
        method: 'POST',
        body: JSON.stringify({ question_id: questionId, text }),
        headers: { 'content-type': 'application/json' },
      },
    )
  }

  async predictCategory(
    accessToken: string,
    siteId: string,
    title: string,
  ): Promise<string | null> {
    const params = new URLSearchParams({ title: title.slice(0, 120) })
    const parsed = await this.request(
      `/sites/${encodeURIComponent(siteId)}/category_predictor/predict?${params.toString()}`,
      accessToken,
      MlCategoryPredictionSchema,
    )
    return parsed.id ?? parsed.category_id ?? null
  }

  async createItem(
    accessToken: string,
    body: Record<string, unknown>,
  ): Promise<MlPublishedItem> {
    const payload: Record<string, unknown> =
      typeof body.title === 'string' && body.family_name === undefined
        ? { ...body, family_name: body.title }
        : body

    try {
      return await this.request('/items', accessToken, MlItemResponseSchema, {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: { 'content-type': 'application/json' },
      })
    } catch (error) {
      // User Products sellers get `title` rejected because `family_name` defines the title.
      if (
        payload.title !== undefined &&
        payload.family_name !== undefined &&
        isTitleOrFamilyRejected(error)
      ) {
        const { title: _title, ...payloadWithoutTitle } = payload
        return this.request('/items', accessToken, MlItemResponseSchema, {
          method: 'POST',
          body: JSON.stringify(payloadWithoutTitle),
          headers: { 'content-type': 'application/json' },
        })
      }
      throw error
    }
  }

  async setDescription(accessToken: string, mlItemId: string, text: string): Promise<void> {
    await this.request(
      `/items/${encodeURIComponent(mlItemId)}/description`,
      accessToken,
      z.unknown(),
      {
        method: 'POST',
        body: JSON.stringify({ plain_text: text.slice(0, 4000) }),
        headers: { 'content-type': 'application/json' },
      },
    )
  }

  private async request<T>(
    path: string,
    accessToken: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
  ): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    let response: Response
    try {
      response = await this.fetchFn(`${ML_API_BASE}${path}`, {
        ...init,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${accessToken}`,
          ...init.headers,
        },
        signal: controller.signal,
      })
    } catch (error) {
      throw new MlApiError(
        502,
        'ml_network_error',
        'No se pudo comunicar con Mercado Libre.',
        { cause: error instanceof Error ? error.message : String(error) },
      )
    } finally {
      clearTimeout(timer)
    }

    const body = await safeReadJson(response)
    if (!response.ok) {
      const record = asRecord(body)
      throw new MlApiError(
        response.status,
        typeof record?.error === 'string' ? record.error : 'ml_api_error',
        typeof record?.message === 'string'
          ? record.message.slice(0, 300)
          : `Mercado Libre respondió HTTP ${response.status}.`,
        {
          mlStatus: response.status,
          ...(typeof record?.error === 'string' ? { error: record.error } : {}),
          ...(typeof record?.message === 'string'
            ? { message: record.message.slice(0, 300) }
            : {}),
          ...(Array.isArray(record?.cause) ? { cause: record.cause.slice(0, 10) } : {}),
        },
      )
    }

    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      throw new MlApiError(
        502,
        'ml_invalid_response',
        'Mercado Libre devolvió una respuesta inesperada.',
        { issues: parsed.error.issues.slice(0, 5) },
      )
    }
    return parsed.data
  }
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

function isTitleOrFamilyRejected(error: unknown): boolean {
  if (!(error instanceof MlApiError)) return false
  if (error.status !== 400) return false
  const haystack = JSON.stringify({
    code: error.code,
    message: error.message,
    details: error.details,
  }).toLowerCase()
  return haystack.includes('title') || haystack.includes('family_name')
}
