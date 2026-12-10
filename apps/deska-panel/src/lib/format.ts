import { formatMoney, type Currency } from '@vendetodo/shared'

export function money(amount: number, currency: Currency): string {
  return formatMoney(amount, currency)
}

/** Versión corta para chips y tablas: "$320 mil", "$5,4 mil". */
export function compactMoney(amount: number, currency: Currency): string {
  const locale = currency === 'MXN' ? 'es-MX' : currency === 'CLP' ? 'es-CL' : 'es-AR'
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(amount)
}

export function pct(value: number): string {
  return `${Math.round(value * 10) / 10}%`
}

export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ''
  const diff = Math.max(0, now - then)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return 'recién'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'ayer'
  if (days < 30) return `hace ${days} días`
  return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })
}

export function clockTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return ''
  return date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

export function sanitizeName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 160)
}
