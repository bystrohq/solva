import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
/** `system` sigue al sistema operativo; `light`/`dark` quedan fijos y se guardan. */
export type ThemePreference = 'system' | Theme

const STORAGE_KEY = 'solva-theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function readSaved(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

function systemTheme(): Theme {
  return matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  // La barra del navegador acompaña al `paper` del tema, leído de tokens.css.
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--solva-paper').trim()
  if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper)
}

/*
 * Estado compartido entre el header y el footer. El script de index.html ya
 * aplicó el tema antes del primer pintado; acá sólo se sigue y se cambia.
 */
let preference: ThemePreference = readSaved() ?? 'system'
let snapshot = { preference, theme: preference === 'system' ? systemTheme() : preference }
const listeners = new Set<() => void>()

function commit() {
  const theme = preference === 'system' ? systemTheme() : preference
  applyTheme(theme)
  snapshot = { preference, theme }
  listeners.forEach((listener) => listener())
}

matchMedia(DARK_QUERY).addEventListener('change', () => {
  if (preference === 'system') commit()
})

export function setThemePreference(next: ThemePreference) {
  preference = next
  try {
    if (next === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Sin storage (modo privado): el cambio vale para esta visita.
  }
  commit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTheme() {
  return useSyncExternalStore(subscribe, () => snapshot)
}

export const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Sistema' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
]

/** Orden del botón del header: sistema → claro → oscuro → sistema. */
export function nextPreference(current: ThemePreference): ThemePreference {
  const index = THEME_OPTIONS.findIndex((option) => option.value === current)
  return THEME_OPTIONS[(index + 1) % THEME_OPTIONS.length]?.value ?? 'system'
}
