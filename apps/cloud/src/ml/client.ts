/**
 * Cliente mínimo de Mercado Libre para el modo cloud.
 *
 * No reemplaza al cliente del servidor local (que tiene publicación completa,
 * atributos y post-venta). Cubre el MVP: identidad, ítems publicados,
 * preguntas sin responder, respuesta y publicación simple.
 */
import { z } from 'zod'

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

const MlMultigetEntrySchema = z.object({
  code: z.number(),
  body: z
    .object({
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
    .optional(),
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
    .optional(),
  answer: z
    .object({
      text: z.string().optional(),
      date_created: z.string().optional(),
    })
    .optional(),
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

export type MlItemSummary = NonNullable<z.infer<typeof MlMultigetEntrySchema>['body']>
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
  ): Promise<{ ids: string[]; total: number }> {
    const params = new URLSearchParams({
      limit: String(Math.min(Math.max(limit, 1), 100)),
      offset: '0',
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
    const chunks: string[][] = []
    for (let i = 0; i < ids.length; i += 20) {
      chunks.push(ids.slice(i, i + 20))
    }

    const items: MlItemSummary[] = []
    for (const chunk of chunks) {
      const params = new URLSearchParams({
        ids: chunk.join(','),
        attributes:
          'id,title,price,currency_id,status,permalink,thumbnail,condition,available_quantity,sold_quantity,category_id',
      })
      const parsed = await this.request(
        `/items?${params.toString()}`,
        accessToken,
        z.array(MlMultigetEntrySchema),
      )
      for (const entry of parsed) {
        if (entry.code === 200 && entry.body) items.push(entry.body)
      }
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

  async postAnswer(accessToken: string, mlQuestionId: string, text: string): Promise<void> {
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
    return this.request('/items', accessToken, MlItemResponseSchema, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })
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
