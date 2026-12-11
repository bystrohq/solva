import { useSyncExternalStore } from 'react'

/** Chromium-only event; not part of lib.dom. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isInstallPrompt(event: Event): event is InstallPromptEvent {
  return 'prompt' in event && typeof (event as { prompt?: unknown }).prompt === 'function'
}

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

// `beforeinstallprompt` fires once, early, long before Settings is opened:
// the listener has to exist from module load.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    if (!isInstallPrompt(event)) return
    event.preventDefault()
    deferred = event
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    notify()
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** `install` is null when the browser does not offer installation right now. */
export function useInstallPrompt(): { install: (() => Promise<void>) | null } {
  const available = useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  )
  if (!available) return { install: null }
  return {
    install: async () => {
      const event = deferred
      if (!event) return
      deferred = null
      notify()
      await event.prompt()
      await event.userChoice.catch(() => undefined)
    },
  }
}
