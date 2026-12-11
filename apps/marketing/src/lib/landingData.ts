export const APP_URL = 'https://app-solva.vercel.app'
export const SCENE_W = 900
export const SCENE_H = 600

export type PkgSize = 'S' | 'M' | 'L'

export const RATES = {
  fee: 0.13,
  inst: 0.06,
  ship: { S: 5800, M: 9200, L: 12500 } as Record<PkgSize, number>,
}

export interface LandingItem {
  id: 'sofa' | 'lamp' | 'bike' | 'coffee'
  name: string
  tag: string
  price: number
  size: PkgSize
  box: [number, number, number, number]
  anchor: 'left' | 'center' | 'right'
  below?: boolean
}

export const ITEMS: LandingItem[] = [
  { id: 'sofa', name: 'Sillón 3 cuerpos de pana verde', tag: 'Sillón', price: 320000, size: 'L', box: [4, 272, 430, 188], anchor: 'left' },
  { id: 'lamp', name: 'Lámpara de pie', tag: 'Lámpara', price: 65000, size: 'M', box: [402, 140, 92, 300], anchor: 'center' },
  { id: 'bike', name: 'Bicicleta rodado 28', tag: 'Bicicleta', price: 185000, size: 'L', box: [474, 228, 314, 210], anchor: 'center', below: true },
  { id: 'coffee', name: 'Cafetera expreso Oster', tag: 'Cafetera', price: 95000, size: 'S', box: [794, 252, 100, 188], anchor: 'right' },
]

export function money(n: number): string {
  return '$\u00A0' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function calc(price: number, size: PkgSize) {
  const fee = Math.round(price * RATES.fee)
  const inst = Math.round(price * RATES.inst)
  const ship = RATES.ship[size]
  return { fee, inst, ship, net: price - fee - inst - ship, taken: fee + inst + ship }
}

export function netOf(item: LandingItem): number {
  return calc(item.price, item.size).net
}

export function vb(box: [number, number, number, number], pad = 14): string {
  return `${box[0] - pad} ${box[1] - pad} ${box[2] + 2 * pad} ${box[3] + 2 * pad}`
}

export const cxOf = (item: LandingItem) => item.box[0] + item.box[2] / 2

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function isFinePointer(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(hover:hover) and (pointer:fine)').matches
  )
}

export type TweenState = { raf?: number; value?: number }

export function tweenValue(
  el: HTMLElement | null,
  state: TweenState,
  to: number,
  dur = 900,
) {
  if (!el) return
  if (state.raf) cancelAnimationFrame(state.raf)
  const from = state.value ?? 0
  if (prefersReducedMotion() || from === to) {
    state.value = to
    el.textContent = money(to)
    return
  }
  const t0 = performance.now()
  const step = (t: number) => {
    const p = Math.min(1, (t - t0) / dur)
    const e = p === 1 ? 1 : 1 - Math.pow(2, -10 * p)
    const v = from + (to - from) * e
    state.value = v
    el.textContent = money(v)
    if (p < 1) {
      state.raf = requestAnimationFrame(step)
    } else {
      state.value = to
    }
  }
  state.raf = requestAnimationFrame(step)
}

export type DraftKey = 'phone' | 'wa' | 'link' | 'clean'

export const DRAFTS: Record<DraftKey, { t: string; bad: string | null; why?: string }> = {
  phone: { t: 'Te paso mi número 11 5555 1234 y coordinamos.', bad: '11 5555 1234', why: 'teléfono' },
  wa: { t: 'Escribime por WhatsApp y te respondo ahí.', bad: 'WhatsApp', why: 'WhatsApp' },
  link: { t: 'Mirá los detalles acá: bit.ly/mi-sillon', bad: 'bit.ly/mi-sillon', why: 'link externo' },
  clean: { t: 'Sí, envío con Mercado Envíos. Llega en 3 a 5 días.', bad: null },
}
