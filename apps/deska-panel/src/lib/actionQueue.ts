/**
 * Cola FIFO serializada para llamadas MCP (`agent.action`) + detección pura
 * del runtime del panel.
 *
 * Garantías para el connector oculto (`place: "connector"`):
 *  - cualquier llamada que llegue antes de que termine el boot (`whenReady`)
 *    espera a que el estado persistido esté cargado;
 *  - las llamadas se ejecutan de a una en orden FIFO estricto; `execute` puede
 *    ser async (p. ej. decodificar la foto de `deska-image`) sin romper el orden;
 *  - en acciones de escritura, `await persist(next)` completa ANTES de llamar
 *    `respond(callId, result)` (Deska puede cerrar el connector en cuanto
 *    responde); si `persist` falla, responde `{ ok: false, error: 'failed' }`.
 */
import type { AgentActionCall, DeskaInit } from './deska'
import type { Runtime } from './model'

export type RuntimeKind = Exclude<Runtime, 'booting'>

export interface RuntimeLocationLike {
  protocol?: string
  hostname?: string
}

/**
 * Clasifica el entorno sin depender de si el servidor local responde:
 *  - `browser`: corriendo con el stub (sin `window.deska`);
 *  - `deska`: panel empaquetado como carpeta o connector oculto (sin red);
 *  - `local`: página de localhost abierta en Deska ("A page on localhost").
 */
export function detectRuntime(
  mock: boolean,
  init: DeskaInit | null,
  location: RuntimeLocationLike | null,
): RuntimeKind {
  if (mock) return 'browser'
  if (init?.place === 'connector') return 'deska'
  if (init?.permissions?.includes('agent')) return 'deska'

  const protocol = location?.protocol?.toLowerCase() ?? ''
  const hostname = location?.hostname?.toLowerCase() ?? ''
  const isHttp = protocol === 'http:' || protocol === 'https:'
  const isLocalHost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'

  return isHttp && isLocalHost ? 'local' : 'deska'
}

export interface ActionQueueOutcome<S> {
  next: S | null
  result: unknown
}

export interface ActionQueueOptions<S> {
  whenReady: Promise<void>
  getState: () => S
  applyState: (next: S) => void
  execute: (call: AgentActionCall, current: S) => ActionQueueOutcome<S> | Promise<ActionQueueOutcome<S>>
  persist: (next: S) => Promise<boolean | void>
  respond: (callId: string, result: unknown) => Promise<unknown>
}

export interface ActionQueue {
  enqueue(call: AgentActionCall): Promise<void>
  drain(): Promise<void>
}

export function createActionQueue<S>(options: ActionQueueOptions<S>): ActionQueue {
  let tail: Promise<void> = Promise.resolve()

  const processOne = async (call: AgentActionCall): Promise<void> => {
    let result: unknown = { ok: false, error: 'failed' }
    let ready = false

    try {
      await options.whenReady
      ready = true
    } catch {
      ready = false
    }

    if (ready) {
      let outcome: ActionQueueOutcome<S>
      try {
        outcome = await options.execute(call, options.getState())
      } catch {
        outcome = { next: null, result: { ok: false, error: 'failed' } }
      }

      if (outcome.next !== null) {
        try {
          const persisted = await options.persist(outcome.next)
          if (persisted === false) {
            result = { ok: false, error: 'failed' }
          } else {
            options.applyState(outcome.next)
            result = outcome.result
          }
        } catch {
          result = { ok: false, error: 'failed' }
        }
      } else {
        result = outcome.result
      }
    }

    try {
      await options.respond(call.callId, result)
    } catch {
      /* la llamada expiró (30 s) o el panel se cerró */
    }
  }

  return {
    enqueue(call: AgentActionCall): Promise<void> {
      const next = tail.then(() => processOne(call))
      tail = next.catch(() => {})
      return next
    },
    drain(): Promise<void> {
      return tail
    },
  }
}
