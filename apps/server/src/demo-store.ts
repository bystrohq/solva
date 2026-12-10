/**
 * Estado en memoria del panel para la demo (sin SQLite todavía).
 *
 * Cuando Orq 2 conecte `items`/`questions` de SQLite, este módulo pasa a ser
 * el adaptador de lectura: mismas funciones, otra fuente.
 */
import { createDemoSnapshot } from '@vendetodo/shared'
import type { BuyerQuestion, PanelSnapshot, RoomItem } from '@vendetodo/shared'

let snapshot: PanelSnapshot = createDemoSnapshot()

export function getSnapshot(): PanelSnapshot {
  return structuredClone(snapshot)
}

export function findItem(id: string): RoomItem | undefined {
  return snapshot.items.find((item) => item.id === id)
}

export function updateItem(id: string, patch: Partial<RoomItem>): RoomItem | undefined {
  const index = snapshot.items.findIndex((item) => item.id === id)
  if (index < 0) return undefined
  const current = snapshot.items[index]
  if (!current) return undefined
  const next: RoomItem = { ...current, ...patch, id: current.id, updatedAt: new Date().toISOString() }
  snapshot.items[index] = next
  snapshot.updatedAt = next.updatedAt
  return next
}

export function findQuestion(id: string): BuyerQuestion | undefined {
  return snapshot.questions.find((question) => question.id === id)
}

export function addQuestion(question: BuyerQuestion): BuyerQuestion {
  snapshot.questions = [question, ...snapshot.questions].slice(0, 200)
  snapshot.activeItemId = question.itemId
  snapshot.updatedAt = new Date().toISOString()
  return question
}

export function updateQuestion(id: string, patch: Partial<BuyerQuestion>): BuyerQuestion | undefined {
  const index = snapshot.questions.findIndex((question) => question.id === id)
  if (index < 0) return undefined
  const current = snapshot.questions[index]
  if (!current) return undefined
  const next: BuyerQuestion = { ...current, ...patch, id: current.id }
  snapshot.questions[index] = next
  snapshot.updatedAt = new Date().toISOString()
  return next
}

/** Sólo tests. Deja el singleton como recién arrancado. */
export function resetDemoState(): void {
  snapshot = createDemoSnapshot()
}
