/**
 * Constantes de producto del panel: países, etapas, tamaños y las plantillas
 * que usa la simulación local. Los precios de ejemplo están en la moneda del
 * sitio; no son una tasación real (la tasación real la produce el agente con
 * comparables de Mercado Libre).
 */
import type { CountrySite, Currency, ItemSize, ItemStatus, NegotiationTone } from '@vendetodo/shared'
import type { Decision, Settings, Stage } from './model'

export const DEMO_PHOTO_URL = `${import.meta.env.BASE_URL}demo-room.svg`

export const SITE_OPTIONS: {
  site: CountrySite
  currency: Currency
  country: string
  flag: string
}[] = [
  { site: 'MLA', currency: 'ARS', country: 'Argentina', flag: 'AR' },
  { site: 'MLM', currency: 'MXN', country: 'México', flag: 'MX' },
  { site: 'MLC', currency: 'CLP', country: 'Chile', flag: 'CL' },
]

export function siteLabel(site: CountrySite): string {
  const option = SITE_OPTIONS.find((candidate) => candidate.site === site)
  return option ? `${option.country} · ${option.site}` : site
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  draft: 'Detectado',
  scanning: 'Escaneando',
  evaluated: 'Tasado',
  publishing: 'Publicando',
  published: 'Publicado en ML',
  paused: 'Pausado',
  sold: 'Vendido',
  delisted: 'Despublicado',
  error: 'Con error',
}

export const STAGE_META: Record<Stage, { label: string; short: string; tone: string; dot: string }> = {
  detectado: { label: 'Detectado', short: 'Detectado', tone: 'text-muted', dot: 'bg-faint' },
  tasado: { label: 'Tasado', short: 'Tasado', tone: 'text-info', dot: 'bg-info' },
  decidido: { label: 'Decidido', short: 'Decidido', tone: 'text-ink', dot: 'bg-ink' },
  publicado: { label: 'Publicado', short: 'En ML', tone: 'text-good', dot: 'bg-good' },
  pregunta: { label: 'Con pregunta', short: 'Pregunta', tone: 'text-bad', dot: 'bg-bad' },
  negociando: { label: 'Negociando', short: 'Negociando', tone: 'text-info', dot: 'bg-info' },
  vendido: { label: 'Vendido', short: 'Vendido', tone: 'text-good', dot: 'bg-good' },
  despublicado: { label: 'Despublicado', short: 'Baja', tone: 'text-muted', dot: 'bg-line-strong' },
  pausado: { label: 'Pausado', short: 'Pausado', tone: 'text-muted', dot: 'bg-line-strong' },
  error: { label: 'Con error', short: 'Error', tone: 'text-bad', dot: 'bg-bad' },
  descartado: { label: 'Descartado', short: 'Descartado', tone: 'text-faint', dot: 'bg-line-strong' },
}

export const DECISION_LABEL: Record<Decision, string> = {
  pending: 'Sin decidir',
  sell_ml: 'Publicar en ML',
  sell_direct: 'Mano a mano',
  discarded: 'Descartado',
}

export const SIZE_LABEL: Record<ItemSize, string> = {
  small: 'Chico',
  medium: 'Mediano',
  large: 'Grande',
}

export const SIZE_HINT: Record<ItemSize, string> = {
  small: 'Entra en una caja de zapatos',
  medium: 'Hasta el tamaño de una caja de mudanza',
  large: 'Mueble o bulto grande',
}

export const SIZE_OPTIONS: ItemSize[] = ['small', 'medium', 'large']

export const TONE_LABEL: Record<NegotiationTone, string> = {
  friendly: 'Cercano',
  firm: 'Firme',
  neutral: 'Neutral',
}

export const TONE_OPTIONS: NegotiationTone[] = ['friendly', 'neutral', 'firm']

export const DEFAULT_SETTINGS: Settings = {
  theme: 'auto',
  goal: 'money',
  autoPilot: false,
  directHagglePct: 8,
  packingBySite: { MLA: 1500, MLM: 60, MLC: 500 },
}

export interface ItemTemplate {
  key: string
  name: string
  brand?: string
  condition: 'new' | 'used'
  size: ItemSize
  bbox: { x: number; y: number; w: number; h: number; label: string; confidence: number }
  price: Record<CountrySite, number>
  notes: string
}

/**
 * Objetos de la foto de ejemplo. Los bbox están calibrados contra
 * `public/demo-room.svg`; en una foto real el detector del servidor devuelve
 * los suyos y estos sólo se usan para el ensayo local.
 */
export const ITEM_TEMPLATES: ItemTemplate[] = [
  {
    key: 'sillon',
    name: 'Sillón 3 cuerpos de pana verde',
    brand: 'Renzo',
    condition: 'used',
    size: 'large',
    bbox: { x: 0.07, y: 0.46, w: 0.34, h: 0.3, label: 'sillón', confidence: 0.81 },
    price: { MLA: 320_000, MLM: 5_400, MLC: 285_000 },
    notes: 'Desgaste leve en el apoyabrazos derecho.',
  },
  {
    key: 'bici',
    name: 'Bicicleta rodado 28',
    brand: 'Venzo',
    condition: 'used',
    size: 'large',
    bbox: { x: 0.45, y: 0.44, w: 0.28, h: 0.34, label: 'bicicleta', confidence: 0.74 },
    price: { MLA: 185_000, MLM: 3_100, MLC: 165_000 },
    notes: 'Service hecho en noviembre. Cubiertas nuevas.',
  },
  {
    key: 'cafetera',
    name: 'Cafetera expresso Oster',
    condition: 'used',
    size: 'small',
    bbox: { x: 0.79, y: 0.47, w: 0.12, h: 0.14, label: 'cafetera', confidence: 0.68 },
    price: { MLA: 95_000, MLM: 1_600, MLC: 85_000 },
    notes: 'Funciona perfecto. Incluye filtro de repuesto.',
  },
  {
    key: 'lampara',
    name: 'Lámpara de pie de hierro',
    condition: 'used',
    size: 'medium',
    bbox: { x: 0.7, y: 0.12, w: 0.11, h: 0.36, label: 'lámpara', confidence: 0.63 },
    price: { MLA: 65_000, MLM: 1_100, MLC: 58_000 },
    notes: 'Base pesada, sin detalles. Bombilla incluida.',
  },
]

export const QUESTION_POOL: { text: string; askers: string[] }[] = [
  { text: '¿Sigue disponible?', askers: ['Mariana R.', 'Lucas G.', 'Sofía P.'] },
  {
    text: '¿Hacés envío a Córdoba? ¿Cuánto tarda?',
    askers: ['Diego P.', 'Carla M.', 'Nacho V.'],
  },
  {
    text: '¿Aceptás $Precio? Te lo compro hoy.',
    askers: ['Fede B.', 'Male T.', 'Julián S.'],
  },
  {
    text: '¿Tiene algún detalle que no se vea en las fotos?',
    askers: ['Agus L.', 'Rocío D.', 'Emi F.'],
  },
  {
    text: '¿Se puede ver en persona? Estoy por Palermo.',
    askers: ['Tomás A.', 'Belén C.', 'Ramiro E.'],
  },
]

export const DEMO_SELLER = 'VENDETODO.DEMO'

/** Acciones que hoy declara `panel.json` (contrato v1). */
export const DECLARED_ACTIONS: { name: string; kind: 'read' | 'write'; hint: string }[] = [
  { name: 'read_state', kind: 'read', hint: 'Lee sala, ítems, preguntas y ML.' },
  { name: 'focus_item', kind: 'write', hint: 'Selecciona un ítem en el panel.' },
  { name: 'apply_evaluation', kind: 'write', hint: 'Aplica precio, costos y neto.' },
  { name: 'set_negotiation_policy', kind: 'write', hint: 'Piso, objetivo, descuento y tono.' },
  { name: 'push_question', kind: 'write', hint: 'Agrega una pregunta a la bandeja.' },
  { name: 'stage_answer', kind: 'write', hint: 'Prepara respuesta con anti-ban.' },
]

/** Verbos de producto pedidos por el brief; esperan el issue #3. */
export const PRODUCT_ACTIONS: { name: string; kind: 'read' | 'write'; hint: string }[] = [
  { name: 'scan_room', kind: 'write', hint: 'Carga objetos detectados en la foto.' },
  { name: 'price_and_evaluate_item', kind: 'read', hint: 'Calcula neto por canal y recomienda.' },
  { name: 'publish_listing', kind: 'write', hint: 'Publica o deja listo para publicar.' },
  { name: 'list_inventory_status', kind: 'read', hint: 'Inventario con etapa, neto y canal.' },
  { name: 'answer_buyer_question', kind: 'write', hint: 'Responde con anti-ban.' },
  { name: 'delist_item', kind: 'write', hint: 'Pausa, vende o da de baja.' },
]

