import type { BuyerQuestion, RoomItem } from '@vendetodo/shared'
import type { Decision, Stage } from './model'

/**
 * Etapa que ve la persona en la mesa de ventas. No es un campo del contrato:
 * se deriva del `status` del ítem, de las preguntas y de la decisión local.
 * El orden importa: lo terminal gana.
 */
export function stageFor(
  item: RoomItem,
  questions: BuyerQuestion[],
  decision: Decision | undefined,
): Stage {
  if (decision === 'discarded') return 'descartado'
  if (item.status === 'sold') return 'vendido'
  if (item.status === 'paused') return 'pausado'
  if (item.status === 'delisted') return 'despublicado'
  if (item.status === 'error') return 'error'

  if (item.status === 'published' || item.status === 'publishing') {
    const mine = questions.filter((question) => question.itemId === item.id)
    if (mine.some((question) => question.status === 'pending')) return 'pregunta'
    if (mine.some((question) => question.status === 'drafted')) return 'negociando'
    return 'publicado'
  }

  if (item.status === 'evaluated' || item.status === 'draft' || item.status === 'scanning') {
    if (decision === 'sell_ml' || decision === 'sell_direct') return 'decidido'
    return item.status === 'evaluated' ? 'tasado' : 'detectado'
  }

  return 'detectado'
}

/** `published` o `publishing`: el ítem ya está en Mercado Libre. */
export function isOnMl(item: RoomItem): boolean {
  return item.status === 'published' || item.status === 'publishing' || Boolean(item.mlItemId)
}

export function isClosed(item: RoomItem): boolean {
  return item.status === 'sold' || item.status === 'delisted'
}
