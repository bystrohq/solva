/**
 * Cliente HTTP del panel + forma del estado que dibuja la UI.
 *
 * Hay dos runtimes y esto es importante entenderlo:
 *
 *  1. `local` — la página corre en el dev server de Vite y se abre en Deska
 *     desde Build a panel → "A page on localhost". Deska NO aplica el CSP del
 *     sandbox a páginas de localhost, así que fetch a http://localhost:3456 y
 *     SSE funcionan. Es el modo de la demo en vivo.
 *  2. `deska` — el build se carga como carpeta (Load a folder) o se instala.
 *     El sandbox sólo permite hosts declarados en `network` y https; y un
 *     paquete con `agent` no puede declarar `network`. Resultado: sin red.
 *     El panel vive de `deska.storage` y de lo que le empujan las acciones MCP.
 */
import type {
  BuyerQuestion,
  PanelEvaluationView,
  PanelSnapshot,
  RoomItem,
} from '@vendetodo/shared'

export const API_BASE = (import.meta.env.VITE_API_BASE ?? 'http://localhost:3456').replace(/\/+$/, '')

/** Clave de `deska.storage`. Versionada: si cambia la forma, subir v1 → v2. */
export const STATE_KEY = 'vendetodo/state/v1'

/** Tasación tal como la muestra el panel (definida en el contrato). */
export type EvaluationView = PanelEvaluationView

/** Snapshot completo que dibuja el panel (`GET /api/state`). */
export type PanelState = PanelSnapshot

export async function isServerUp(timeoutMs = 1200): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}/health`, { signal: controller.signal })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** Error HTTP con status, para distinguir 501 (stub) de 422 (anti-ban) en la UI. */
export class ApiHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiHttpError'
  }
}

export async function fetchState(): Promise<PanelState> {
  const res = await fetch(`${API_BASE}/api/state`, { headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`GET /api/state → HTTP ${res.status}`)
  return (await res.json()) as PanelState
}

/**
 * Los eventos se usan como invalidación: ante cualquier evento refrescamos el
 * snapshot. Evita bugs de merge y hace que un reconnect no pierda estado.
 */
export function subscribeEvents(onChange: () => void): () => void {
  const es = new EventSource(`${API_BASE}/api/events`)
  const names = [
    'hello',
    'item:updated',
    'question:received',
    'question:answered',
    'item:sold',
    'ml:status',
  ]
  const handler = () => onChange()
  for (const name of names) es.addEventListener(name, handler)
  es.onopen = handler
  es.onerror = () => {
    // EventSource reintenta solo. No cerramos: el snapshot se refresca al volver.
  }
  return () => es.close()
}

export async function postReply(questionId: string, answer: string): Promise<BuyerQuestion> {
  const res = await fetch(`${API_BASE}/api/questions/${encodeURIComponent(questionId)}/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answer }),
  })
  if (!res.ok) throw new ApiHttpError(res.status, `POST reply → HTTP ${res.status}`)
  return (await res.json()) as BuyerQuestion
}

export async function postPublish(itemId: string, price: number): Promise<RoomItem> {
  const res = await fetch(`${API_BASE}/api/items/${encodeURIComponent(itemId)}/publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ price }),
  })
  if (!res.ok) throw new ApiHttpError(res.status, `POST publish → HTTP ${res.status}`)
  return (await res.json()) as RoomItem
}
