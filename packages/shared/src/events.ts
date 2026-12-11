/**
 * Solva — Eventos SSE v1.
 *
 * Transporte: `GET /api/events` (text/event-stream, sin compresión, sin buffer).
 * Un único stream por cliente. El servidor manda `hello` al conectar y `ping`
 * cada 15 s para que proxies y el navegador no corten la conexión.
 *
 * El panel consume estos eventos y además hace un GET inicial del estado, así
 * un reconnect no pierde nada (los eventos son "mejor esfuerzo", el snapshot es
 * la verdad).
 */
import type {
  BuyerQuestion,
  Currency,
  MlConnectionStatus,
  PostSaleMessage,
  RoomItem,
} from './schemas.js'

export interface EventPayloads {
  /** Handshake. Primer evento del stream. */
  hello: { serverTime: string; protocol: 1; contract: string }
  /** Un ítem cambió de estado, precio o datos. */
  'item:updated': { item: RoomItem }
  /** Llegó una pregunta nueva de un comprador. */
  'question:received': { question: BuyerQuestion }
  /** Se respondió (o se intentó) una pregunta. Incluye estado `blocked`. */
  'question:answered': { question: BuyerQuestion }
  /** Se vendió un ítem. */
  'item:sold': {
    itemId: string
    mlItemId?: string
    price: number
    currency: Currency
    soldAt: string
    totalFees?: number
    netPerUnit?: number
  }
  /** Cambió el estado de la conexión OAuth con Mercado Libre. */
  'ml:status': { status: MlConnectionStatus }
  /** Llegó un mensaje post-venta del comprador. */
  'message:received': { message: PostSaleMessage }
  /** Se envió (o se bloqueó) una respuesta post-venta del vendedor. */
  'message:sent': { message: PostSaleMessage }
  /** Keep-alive. El cliente lo ignora. */
  ping: { t: number }
}

export type SseEventName = keyof EventPayloads

export type SseEvent = {
  [K in SseEventName]: {
    /** Monótono por proceso. Se usa como `id:` y para `Last-Event-ID`. */
    id: number
    type: K
    /** ISO 8601 UTC. */
    ts: string
    data: EventPayloads[K]
  }
}[SseEventName]

export const SSE_EVENT_NAMES: readonly SseEventName[] = [
  'hello',
  'item:updated',
  'question:received',
  'question:answered',
  'item:sold',
  'ml:status',
  'message:received',
  'message:sent',
  'ping',
] as const

export function isSseEventName(name: string): name is SseEventName {
  return (SSE_EVENT_NAMES as readonly string[]).includes(name)
}

/** Reconnect sugerido al navegador (`retry:`), en ms. */
export const SSE_RETRY_MS = 3000
/** Intervalo de `ping`, en ms. */
export const SSE_HEARTBEAT_MS = 15_000

/**
 * Serializa un evento al wire format de SSE.
 * `JSON.stringify` nunca falla con payloads de este contrato.
 */
export function toSseFrame(event: SseEvent): string {
  return [
    `id: ${event.id}`,
    `event: ${event.type}`,
    `data: ${JSON.stringify(event.data)}`,
    '',
    '',
  ].join('\n')
}

/** Crea un evento con id y timestamp, para no repetir el boilerplate. */
export function makeSseEvent<K extends SseEventName>(
  id: number,
  type: K,
  data: EventPayloads[K],
  ts: string = new Date().toISOString(),
): Extract<SseEvent, { type: K }> {
  return { id, type, ts, data } as Extract<SseEvent, { type: K }>
}
