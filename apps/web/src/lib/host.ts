/**
 * Host del navegador.
 *
 * `apps/web` corre sola en el navegador (y como PWA instalada): no hay host
 * externo como Deska. Este módulo es lo único que el resto del código conoce
 * del entorno: persistencia, tema, títulos, notificaciones y portapapeles.
 *
 * La forma es deliberadamente la misma que el puente de Deska del panel para
 * que `src/lib/store.tsx` sea el mismo código en los dos lados. La diferencia
 * está en el contenido: acá el storage es `localStorage`, no `deska.storage`,
 * y no existe `agent.action` (las acciones MCP viven sólo en el panel).
 */

export interface HostTheme {
  mode: 'dark' | 'light'
}

export interface HostInit {
  theme: HostTheme
  locale: string
}

export interface HostBridge {
  storage: {
    get<T = unknown>(key: string): Promise<T | null>
    set(key: string, value: unknown): Promise<boolean>
    remove(key: string): Promise<boolean>
    keys(): Promise<string[]>
  }
  setTitle(title: string): Promise<boolean>
  notify(options: { title: string; body?: string }): Promise<boolean>
  clipboard: { write(text: string): Promise<boolean> }
}

export const HOST_INIT: HostInit = {
  theme: {
    mode:
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light',
  },
  locale: 'es-AR',
}

/** `localStorage` puede estar bloqueado (modo privado, cuota llena, iframe). */
function safeStorage(): Storage | null {
  try {
    const storage = globalThis.localStorage
    const probe = '__vt_probe__'
    storage.setItem(probe, '1')
    storage.removeItem(probe)
    return storage
  } catch {
    return null
  }
}

export function createHostBridge(): HostBridge {
  const storage = safeStorage()
  const memory = new Map<string, unknown>()

  return {
    storage: {
      get: async <T,>(key: string) => {
        if (!storage) return (memory.get(key) as T | undefined) ?? null
        try {
          const raw = storage.getItem(key)
          return raw ? (JSON.parse(raw) as T) : null
        } catch {
          return null
        }
      },
      set: async (key: string, value: unknown) => {
        memory.set(key, value)
        if (!storage) return false
        try {
          storage.setItem(key, JSON.stringify(value))
          return true
        } catch {
          return false
        }
      },
      remove: async (key: string) => {
        memory.delete(key)
        if (!storage) return false
        try {
          storage.removeItem(key)
          return true
        } catch {
          return false
        }
      },
      keys: async () => [...memory.keys()],
    },

    // En una pestaña el título lo pone la app; en la PWA instalada también.
    setTitle: async (title: string) => {
      try {
        document.title = title
        return true
      } catch {
        return false
      }
    },

    notify: async ({ title, body }) => {
      try {
        if (typeof Notification === 'undefined') return false
        if (Notification.permission !== 'granted') return false
        new Notification(title, { body, icon: './icon-192.png' })
        return true
      } catch {
        return false
      }
    },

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
  }
}

export function getHost(): HostBridge {
  return createHostBridge()
}

/** Pide permiso de notificaciones sólo cuando la persona lo busca (Ajustes). */
export async function requestNotifyPermission(): Promise<NotificationPermission | 'unsupported'> {
  try {
    if (typeof Notification === 'undefined') return 'unsupported'
    if (Notification.permission !== 'default') return Notification.permission
    return await Notification.requestPermission()
  } catch {
    return 'unsupported'
  }
}
