/**
 * La escena de la landing es el living de ejemplo del panel (`room.svg`, copia
 * de `apps/deska-panel/public/demo-room.svg`). Nombres, precios, la tasación y
 * la pregunta vienen del snapshot de demo del contrato: nada se inventa acá.
 * Lo único propio son las cajas, medidas sobre el viewBox 1600×1200 del SVG.
 */
import { createDemoSnapshot } from '@vendetodo/shared/demo'
import type { ItemSize } from './net'

const snapshot = createDemoSnapshot(Date.parse('2026-12-12T15:00:00.000Z'))

export const DEMO_SITE = snapshot.ml.siteId
export const DEMO_ROOM_NAME = snapshot.roomName
export const DEMO_EVALUATION = snapshot.evaluation

export interface SceneObject {
  id: string
  /** Nombre corto para la etiqueta de la caja. */
  label: string
  name: string
  price: number
  size: ItemSize
  /** Fracciones de la foto. */
  box: { x: number; y: number; w: number; h: number }
}

const SCENE: { id: string; label: string; size: ItemSize; box: SceneObject['box'] }[] = [
  { id: 'itm-sillon', label: 'Sillón', size: 'large', box: { x: 0.048, y: 0.418, w: 0.384, h: 0.345 } },
  { id: 'itm-bici', label: 'Bicicleta', size: 'large', box: { x: 0.442, y: 0.485, w: 0.3, h: 0.24 } },
  { id: 'itm-lampara', label: 'Lámpara', size: 'medium', box: { x: 0.695, y: 0.11, w: 0.12, h: 0.7 } },
  { id: 'itm-cafetera', label: 'Cafetera', size: 'small', box: { x: 0.784, y: 0.462, w: 0.098, h: 0.16 } },
]

export const SCENE_OBJECTS: SceneObject[] = SCENE.flatMap((entry) => {
  const item = snapshot.items.find((candidate) => candidate.id === entry.id)
  if (!item || item.price === undefined) return []
  return [{ ...entry, name: item.name, price: item.price }]
})

const sillon = SCENE_OBJECTS.find((object) => object.id === 'itm-sillon')
if (!sillon) throw new Error('El snapshot de demo dejó de traer el sillón.')
export const HERO_OBJECT: SceneObject = sillon

export const DEMO_QUESTION = (() => {
  const question = snapshot.questions.find((candidate) => candidate.status === 'pending')
  if (!question) throw new Error('El snapshot de demo dejó de traer una pregunta pendiente.')
  return question
})()

export const DEMO_STATUS_LABEL: Record<string, string> = {
  draft: 'Borrador',
  evaluated: 'Tasado',
  published: 'Publicado',
  sold: 'Vendido',
}

export const DEMO_ITEMS = snapshot.items
