/**
 * Bus en memoria para SSE. Un solo proceso, cero dependencias.
 *
 * Si en la demo hay más de un proceso (no debería), los eventos no cruzan:
 * el panel igual refresca con `GET /api/state` al reconectar.
 */
import { makeSseEvent } from '@vendetodo/shared'
import type { EventPayloads, SseEvent, SseEventName } from '@vendetodo/shared'

type Listener = (event: SseEvent) => void

const listeners = new Set<Listener>()
let counter = 0

export function publish<K extends SseEventName>(type: K, data: EventPayloads[K]): SseEvent {
  counter += 1
  const event = makeSseEvent(counter, type, data)
  for (const listener of listeners) {
    try {
      listener(event)
    } catch {
      // Un cliente roto no puede cortar la request de los demás.
    }
  }
  return event
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function subscriberCount(): number {
  return listeners.size
}
