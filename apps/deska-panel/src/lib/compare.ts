/**
 * El corazón de VendeTodo: cuánto queda realmente en el bolsillo por canal.
 *
 * El neto de ML sale de `computeNetBreakdown` del contrato (comisión, cuotas,
 * envío, impuestos), no de una cuenta ad-hoc. El neto mano a mano es el precio
 * menos el regateo esperado. El embalaje es una estimación editable de la
 * persona, se muestra aparte y nunca se mezcla con el número del contrato.
 */
import {
  computeNetBreakdown,
  roundPrice,
  type CountrySite,
  type Currency,
  type FeeLine,
  type ItemSize,
} from '@vendetodo/shared'
import { pct } from './format'
import type { SalesGoal } from './model'

export interface ChannelQuote {
  channel: 'ml' | 'direct'
  label: string
  net: number
  totalFees: number
  fees: FeeLine[]
  /** Estimación propia: embalaje (ML) o regateo esperado (directo). */
  extra: number
  extraLabel: string
  /** Neto menos la estimación propia. Es el número grande de la tarjeta. */
  pocket: number
  currency: Currency
}

export interface Comparison {
  price: number
  currency: Currency
  ml: ChannelQuote
  direct: ChannelQuote
  /** Ganador por plata disponible. */
  moneyWinner: 'ml' | 'direct'
  /** Ganador según el objetivo elegido (`money` o `speed`). */
  winner: 'ml' | 'direct'
  /** Diferencia absoluta de bolsillo entre canales. */
  delta: number
  deltaPct: number
  headline: string
  detail: string
  badge: string
}

export function compareChannels(input: {
  site: CountrySite
  price: number
  size: ItemSize
  packing: number
  hagglePct: number
  goal: SalesGoal
}): Comparison {
  const price = Math.max(0, input.price)
  const mlNet = computeNetBreakdown({
    site: input.site,
    channel: 'ml',
    price,
    size: input.size,
  })
  const directNet = computeNetBreakdown({
    site: input.site,
    channel: 'fb',
    price,
    size: input.size,
  })
  const currency = mlNet.currency

  const packing = Math.max(0, Math.round(input.packing))
  const haggle = Math.max(
    0,
    roundPrice(price * (Math.max(0, Math.min(60, input.hagglePct)) / 100), currency),
  )

  const ml: ChannelQuote = {
    channel: 'ml',
    label: 'Mercado Libre',
    net: mlNet.netPerUnit,
    totalFees: mlNet.totalFees,
    fees: mlNet.fees,
    extra: packing,
    extraLabel: 'Embalaje y viaje (tu estimación)',
    pocket: roundPrice(mlNet.netPerUnit - packing, currency),
    currency,
  }

  const direct: ChannelQuote = {
    channel: 'direct',
    label: 'Mano a mano',
    net: directNet.netPerUnit,
    totalFees: directNet.totalFees,
    fees: directNet.fees,
    extra: haggle,
    extraLabel: `Regateo esperado (${pct(input.hagglePct)})`,
    pocket: roundPrice(directNet.netPerUnit - haggle, currency),
    currency,
  }

  const diff = ml.pocket - direct.pocket
  const moneyWinner: 'ml' | 'direct' = diff >= 0 ? 'ml' : 'direct'
  const winner: 'ml' | 'direct' = input.goal === 'speed' ? 'ml' : moneyWinner
  const delta = Math.abs(diff)
  const deltaPct = price > 0 ? (delta / price) * 100 : 0

  return {
    price,
    currency,
    ml,
    direct,
    moneyWinner,
    winner,
    delta,
    deltaPct,
    headline: buildHeadline({ goal: input.goal, moneyWinner, delta, ml, direct, currency }),
    detail: buildDetail({ goal: input.goal, moneyWinner, delta, ml, direct, currency }),
    badge:
      input.goal === 'speed'
        ? 'Vender rápido'
        : moneyWinner === 'ml'
          ? 'Publicar en Mercado Libre'
          : 'Mejor mano a mano',
  }
}

function buildHeadline(args: {
  goal: SalesGoal
  moneyWinner: 'ml' | 'direct'
  delta: number
  ml: ChannelQuote
  direct: ChannelQuote
  currency: Currency
}): string {
  const { goal, moneyWinner, delta, currency } = args
  if (goal === 'speed') return 'Publicá en ML y vendé más rápido'
  if (moneyWinner === 'direct') return `Mano a mano te deja ${formatDelta(delta, currency)} más`
  return `Mercado Libre te deja ${formatDelta(delta, currency)} más`
}

function buildDetail(args: {
  goal: SalesGoal
  moneyWinner: 'ml' | 'direct'
  delta: number
  ml: ChannelQuote
  direct: ChannelQuote
  currency: Currency
}): string {
  const { goal, moneyWinner, delta, currency, ml, direct } = args
  if (goal === 'speed') {
    return moneyWinner === 'ml'
      ? 'ML te acerca a miles de compradores y hasta te deja más plata. Conviene publicar.'
      : `Llegás a más gente y vendés en días, pero las comisiones y el envío te cuestan ${formatDelta(
          delta,
          currency,
        )} frente a mano a mano.`
  }
  if (moneyWinner === 'direct') {
    return `Sin comisión de marketplace ni envío. ML se queda ${formatDelta(
      ml.totalFees,
      currency,
    )} entre comisión, cuotas y envío.`
  }
  return `Aun con ${formatDelta(
    ml.totalFees,
    currency,
  )} de costos, el precio de ML compensa el regateo de la venta directa.`
}

function formatDelta(amount: number, currency: Currency): string {
  const locale = currency === 'MXN' ? 'es-MX' : currency === 'CLP' ? 'es-CL' : 'es-AR'
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount)
}
