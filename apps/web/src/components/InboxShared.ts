import { useEffect, useState } from 'react'
import {
  roundPrice,
  type BlockReason,
  type Currency,
  type NegotiationPolicy,
  type NegotiationTone,
  type QuestionStatus,
} from '@vendetodo/shared'
import { money } from '../lib/format'

export const ANSWER_MAX_LENGTH = 2000

export const BLOCK_LABEL: Record<BlockReason, string> = {
  phone: 'un teléfono',
  whatsapp: 'WhatsApp',
  email: 'un email',
  url: 'un link',
  social: 'una red social',
  other_contact: 'un dato de contacto',
}

export function isBlockReason(value: string): value is BlockReason {
  return Object.prototype.hasOwnProperty.call(BLOCK_LABEL, value)
}

export const QUESTION_STATUS: Record<
  QuestionStatus,
  { label: string; tone: 'bad' | 'info' | 'good' | 'neutral' }
> = {
  pending: { label: 'Pendiente', tone: 'bad' },
  drafted: { label: 'Borrador', tone: 'info' },
  answered: { label: 'Respondida', tone: 'good' },
  blocked: { label: 'Bloqueada', tone: 'bad' },
  expired: { label: 'Vencida', tone: 'neutral' },
}

export type InboxFilter = 'pending' | 'drafted' | 'answered' | 'blocked' | 'all'

export const INBOX_FILTERS: { value: InboxFilter; label: string; empty: string }[] = [
  { value: 'pending', label: 'Pendientes', empty: 'No queda ninguna pregunta sin mirar.' },
  { value: 'drafted', label: 'Borradores', empty: 'No hay borradores esperando tu aprobación.' },
  { value: 'answered', label: 'Respondidas', empty: 'Todavía no respondiste ninguna.' },
  { value: 'blocked', label: 'Bloqueadas', empty: 'El filtro de contacto no frenó nada.' },
  { value: 'all', label: 'Todas', empty: 'Todavía no llegaron preguntas.' },
]

export const REPLY_PRESETS: { label: string; text: string }[] = [
  { label: 'Disponible', text: 'Sí, sigue disponible. Cualquier duda me escribís por acá.' },
  {
    label: 'Envío',
    text: 'Sí, hacemos envíos con Mercado Envíos. Antes de comprar ves el costo y el plazo para tu zona.',
  },
  {
    label: 'Ver en persona',
    text: 'Sí, se puede ver sin compromiso. Coordinamos día y horario por acá.',
  },
]

export interface CounterOffer {
  id: 'five' | 'ten' | 'floor'
  label: string
  price: number
  belowFloor: boolean
  text: string
}

/** `itemId: null` es la política general; con id, sólo vale para ese ítem. */
export function policyFor(
  policy: NegotiationPolicy | null,
  itemId: string,
): NegotiationPolicy | null {
  if (!policy) return null
  return policy.itemId === null || policy.itemId === itemId ? policy : null
}

function offerText(amount: string, tone: NegotiationTone): string {
  if (tone === 'firm') return `Lo máximo que puedo bajar es a ${amount}.`
  if (tone === 'neutral') return `Puedo dejarlo en ${amount}. Si te sirve, lo coordinamos por acá.`
  return `¡Gracias por tu interés! Te lo puedo dejar en ${amount}. Si te sirve, lo cerramos por acá.`
}

export function counterOffers(input: {
  price: number
  policy: NegotiationPolicy | null
  currency: Currency
}): CounterOffer[] {
  const { price, policy, currency } = input
  if (price <= 0) return []
  const floor = policy?.floorPrice ?? 0
  const tone = policy?.tone ?? 'friendly'
  const build = (id: CounterOffer['id'], label: string, amount: number): CounterOffer => ({
    id,
    label,
    price: amount,
    belowFloor: floor > 0 && amount < floor,
    text: offerText(money(amount, currency), tone),
  })
  const offers = [
    build('five', '−5%', roundPrice(price * 0.95, currency)),
    build('ten', '−10%', roundPrice(price * 0.9, currency)),
  ]
  if (floor > 0 && floor <= price) offers.push(build('floor', 'Piso', floor))
  return offers
}

/** Reloj grueso para que las horas relativas no queden congeladas. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
