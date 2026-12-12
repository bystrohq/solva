/**
 * Puente con Deska.
 *
 * En Deska, `/__deska/sdk.js` define `window.deska`. Fuera de Deska (o si el
 * SDK no cargó, p. ej. abriendo el build con doble click) usamos un stub en
 * memoria para que la UI se pueda desarrollar sin el host. El stub NUNCA debe
 * usarse para la demo: no hay persistencia ni acciones MCP.
 *
 * Regla del SDK: `deska.on('agent.action', ...)` se registra ANTES de
 * `deska.ready()`; Deska puede haber arrancado la página sólo para responder
 * una llamada que ya está esperando (`place: 'connector'`).
 */

export type PanelPlace = 'panel' | 'extras' | 'connector'

export interface DeskaTheme {
  mode: 'dark' | 'light'
  tokens: Record<string, string>
}

export interface DeskaVisibility {
  visible: boolean
  idle: boolean
}

export interface DeskaInit {
  panel: { id: string; name: string; version: string | null; dev: boolean }
  place: PanelPlace
  theme: DeskaTheme
  visibility: DeskaVisibility
  permissions: string[]
  declined: string[]
  locale: string
  frames: { panel: number; extras: number }
  agent?: { tasks: 0 | 1 }
}

export interface AgentActionCall {
  callId: string
  action: string
  input: unknown
}

export interface DeskaStorageEvent {
  key?: string
  keys?: string[]
  value?: unknown
  removed?: boolean
}

/** Metadatos de `deska.files.put` (SDK: 32 MB por archivo, 256 MB por paquete). */
export interface DeskaFileMeta {
  id: string
  type: string
  size: number
  createdAt: number
}

export interface DeskaThemeEvent {
  theme?: { mode?: string }
  mode?: string
}

export interface DeskaEventMap {
  'agent.action': AgentActionCall
  storage: DeskaStorageEvent
  theme: DeskaThemeEvent
}

export interface DeskaBridge {
  ready(): Promise<DeskaInit>
  on<K extends keyof DeskaEventMap>(name: K, fn: (payload: DeskaEventMap[K]) => void): () => void
  /** `never` obliga a cada suscriptor a declarar el payload que espera. */
  on(name: string, fn: (payload: never) => void): () => void
  storage: {
    get<T = unknown>(key: string): Promise<T | null>
    set(key: string, value: unknown): Promise<boolean>
    remove(key: string): Promise<boolean>
    keys?(): Promise<string[]>
  }
  files?: {
    put(file: Blob | ArrayBuffer, type?: string): Promise<DeskaFileMeta>
    get(id: string): Promise<Blob | null>
    list?(): Promise<DeskaFileMeta[]>
    remove?(id: string): Promise<boolean>
  }
  setTitle(title: string): Promise<boolean>
  notify?(options: { title: string; body?: string }): Promise<boolean>
  clipboard?: { write(text: string): Promise<boolean> }
  agent?: { respond(callId: string, result: unknown): Promise<boolean> }
}

declare global {
  interface Window {
    deska?: DeskaBridge
  }
}

export const MOCK_INIT: DeskaInit = {
  panel: { id: 'mock-local', name: 'Solva', version: null, dev: true },
  place: 'panel',
  theme: { mode: 'light', tokens: {} },
  visibility: { visible: true, idle: false },
  permissions: ['agent', 'notify'],
  declined: [],
  locale: 'es-AR',
  frames: { panel: 0, extras: 0 },
  agent: { tasks: 1 },
}

/** Stub para desarrollo en navegador. Storage en memoria, sin red. */
export function createMockBridge(): DeskaBridge {
  const memory = new Map<string, unknown>()
  return {
    ready: async () => MOCK_INIT,
    on: () => () => {},
    storage: {
      get: async <T,>(key: string) => (memory.has(key) ? (memory.get(key) as T) : null),
      set: async (key: string, value: unknown) => {
        memory.set(key, value)
        return true
      },
      remove: async (key: string) => memory.delete(key),
      keys: async () => [...memory.keys()],
    },
    setTitle: async () => true,
    notify: async () => false,
    clipboard: {
      write: async (text: string) => {
        try {
          await navigator.clipboard.writeText(text)
          return true
        } catch {
          return false
        }
      },
    },
    agent: { respond: async () => true },
  }
}

export function getBridge(): { bridge: DeskaBridge; mock: boolean } {
  const host = typeof window === 'undefined' ? undefined : window.deska
  if (host && typeof host.ready === 'function') return { bridge: host, mock: false }
  return { bridge: createMockBridge(), mock: true }
}

/** `ready()` que no cuelga para siempre fuera de Deska. */
export function readyWithTimeout(bridge: DeskaBridge, timeoutMs = 2_500): Promise<DeskaInit> {
  return new Promise<DeskaInit>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('deska.ready() timeout')), timeoutMs)
    bridge.ready().then(
      (init) => {
        clearTimeout(timer)
        resolve(init)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}
