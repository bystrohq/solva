/**
 * Cliente HTTP + SSE del panel. Tipado contra `@vendetodo/shared`.
 *
 * Sólo se usa en el modo `live` y en la página de localhost: el paquete de
 * Deska no tiene red (agent XOR network). En modo `mock` nada de esto se toca.
 */
import type {
  BuyerQuestion,
  CountrySite,
  EvaluationResult,
  HealthResponse,
  ItemSize,
  MlConnectionStatus,
  NegotiationPolicy,
  NegotiationTone,
  PanelSnapshot,
  RoomItem,
  RoomScanResult,
} from '@vendetodo/shared'
import { SSE_EVENT_NAMES, type SseEventName } from '@vendetodo/shared'

export const API_BASE = (import.meta.env.VITE_API_BASE ?? 'http://localhost:3456').replace(
  /\/+$/,
  '',
)

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }

  /** El servidor todavía no implementa el endpoint (Orquestador 2). */
  get notImplemented(): boolean {
    return this.status === 501 || this.code === 'not_implemented'
  }

  get offline(): boolean {
    return this.status === 0
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 12_000,
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
    })

    if (!res.ok) {
      let code = `http_${res.status}`
      let message = `HTTP ${res.status} en ${path}`
      let details: unknown
      try {
        const body = (await res.json()) as {
          error?: { code?: string; message?: string; details?: unknown }
        }
        if (body.error?.code) code = body.error.code
        if (body.error?.message) message = body.error.message
        details = body.error?.details
      } catch {
        /* respuesta sin JSON (proxy, 502) */
      }
      throw new ApiError(res.status, code, message, details)
    }

    return (await res.json()) as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(0, 'offline', `No pude llegar a ${API_BASE}. ¿Está corriendo el server?`)
  } finally {
    clearTimeout(timer)
  }
}

export function health(): Promise<HealthResponse> {
  return request<HealthResponse>('/health', {}, 1_800)
}

export async function isServerUp(): Promise<boolean> {
  try {
    const body = await health()
    return body.ok === true
  } catch {
    return false
  }
}

export function getState(): Promise<PanelSnapshot> {
  return request<PanelSnapshot>('/api/state', { cache: 'no-store' })
}

export interface EventHandlers {
  onEvent?: (name: SseEventName, data: unknown) => void
  onStatus?: (status: 'live' | 'offline' | 'connecting') => void
}

/** Suscribe al stream. `EventSource` reconecta solo; no cerramos en error. */
export function subscribeEvents(handlers: EventHandlers): () => void {
  const es = new EventSource(`${API_BASE}/api/events`)
  handlers.onStatus?.('connecting')

  es.onopen = () => handlers.onStatus?.('live')
  es.onerror = () => handlers.onStatus?.('offline')

  const listeners: [string, (event: MessageEvent) => void][] = []
  for (const name of SSE_EVENT_NAMES) {
    if (name === 'ping') continue
    const listener = (event: MessageEvent) => {
      let data: unknown = null
      try {
        data = JSON.parse(event.data)
      } catch {
        data = event.data
      }
      handlers.onEvent?.(name, data)
    }
    es.addEventListener(name, listener)
    listeners.push([name, listener])
  }

  return () => {
    for (const [name, listener] of listeners) es.removeEventListener(name, listener)
    es.close()
  }
}

export function scanRoom(input: {
  roomId: string
  roomName: string
  imageBase64: string
  mimeType: string
}): Promise<RoomScanResult> {
  return request<RoomScanResult>(
    '/api/scan-room',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    45_000,
  )
}

export function evaluateItem(
  itemId: string,
  input: {
    price?: number
    costBasis?: number
    size: ItemSize
    channel: 'ml' | 'fb' | 'wa'
    condition: 'new' | 'used'
    packagingCost?: number
  },
): Promise<EvaluationResult> {
  return request<EvaluationResult>(
    `/api/items/${encodeURIComponent(itemId)}/evaluate`,
    { method: 'POST', body: JSON.stringify(input) },
    30_000,
  )
}

export function publishItem(
  itemId: string,
  input: { price: number; categoryId?: string; pictures?: string[]; description?: string },
): Promise<RoomItem> {
  return request<RoomItem>(
    `/api/items/${encodeURIComponent(itemId)}/publish`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    30_000,
  )
}

export function delistItem(
  itemId: string,
  reason: 'sold_elsewhere' | 'pause' | 'sold' | 'error',
): Promise<RoomItem> {
  return request<RoomItem>(`/api/items/${encodeURIComponent(itemId)}/delist`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export function linkMlItem(itemId: string, mlItemId: string): Promise<RoomItem> {
  return request<RoomItem>(`/api/items/${encodeURIComponent(itemId)}/link-ml`, {
    method: 'POST',
    body: JSON.stringify({ mlItemId }),
  })
}

export function negotiateQuestion(questionId: string): Promise<BuyerQuestion> {
  return request<BuyerQuestion>(
    `/api/questions/${encodeURIComponent(questionId)}/negotiate`,
    { method: 'POST' },
    30_000,
  )
}

export function savePolicy(input: {
  itemId?: string | null
  floorPrice: number
  targetPrice: number
  maxAutoDiscountPct?: number
  minMarginPct?: number
  autoReply: boolean
  tone: NegotiationTone
  blockedTerms?: string[]
}): Promise<NegotiationPolicy> {
  return request<NegotiationPolicy>('/api/policy', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function replyToQuestion(questionId: string, answer: string): Promise<BuyerQuestion> {
  return request<BuyerQuestion>(
    `/api/questions/${encodeURIComponent(questionId)}/reply`,
    { method: 'POST', body: JSON.stringify({ answer }) },
  )
}

export function simulateQuestion(input: {
  itemId?: string
  text?: string
  asker?: string
}): Promise<BuyerQuestion> {
  return request<BuyerQuestion>('/api/dev/simulate-question', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function mlAuthUrl(site: CountrySite): string {
  return `${API_BASE}/api/ml/auth?site=${site}`
}

export function mlPermalink(mlItemId: string, site: CountrySite): string {
  const host =
    site === 'MLM'
      ? 'articulo.mercadolibre.com.mx'
      : site === 'MLC'
        ? 'articulo.mercadolibre.cl'
        : 'articulo.mercadolibre.com.ar'
  const formatted = /^ML[A-Z]\d+$/i.test(mlItemId)
    ? `${mlItemId.slice(0, 3)}-${mlItemId.slice(3)}`
    : mlItemId
  return `https://${host}/${formatted}`
}

export type { MlConnectionStatus }
