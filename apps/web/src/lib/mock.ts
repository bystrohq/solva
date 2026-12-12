/**
 * Motor de simulación local. Permite probar TODO el producto sin servidor y
 * sin Mercado Libre: detección sobre la foto, tasación con las tablas reales
 * del contrato, publicación, preguntas, borradores y anti-ban.
 *
 * Reglas:
 *  - es determinístico para un mismo input (la demo no cambia entre clicks);
 *  - los precios son de ejemplo, pero el neto sale de `computeNetBreakdown`;
 *  - nada de contactos en los textos generados.
 */
import {
  computeNetBreakdown,
  detectAllContactLeaks,
  roundPrice,
  type BuyerQuestion,
  type CountrySite,
  type ItemSize,
  type NegotiationPolicy,
  type NegotiationTone,
  type PanelEvaluationView,
  type PanelSnapshot,
  type RoomItem,
} from '@solva/shared'
import { scaleFallbackPrice } from './camera'
import {
  DEMO_SELLER,
  ITEM_TEMPLATES,
  QUESTION_POOL,
  type ItemTemplate,
} from './constants'
import { money, round2, uid } from './format'

const RATIONALE =
  'Comparables usados en la misma categoría y estado. Se descuentan comisión de Mercado Libre, costo de cuotas y envío según el tamaño.'

export function mlUrl(mlItemId: string, site: CountrySite): string {
  const host =
    site === 'MLM'
      ? 'https://articulo.mercadolibre.com.mx'
      : site === 'MLC'
        ? 'https://articulo.mercadolibre.cl'
        : 'https://articulo.mercadolibre.com.ar'
  return `${host}/${mlItemId.replace(/^ML[A-Z]/, 'ML-')}`
}

function iso(now: number, offsetMs = 0): string {
  return new Date(now + offsetMs).toISOString()
}

export function evaluationFor(input: {
  site: CountrySite
  itemId: string
  price: number
  size: ItemSize
  now?: number
  comparableCount?: number
  costBasis?: number
}): PanelEvaluationView {
  const now = input.now ?? Date.now()
  const net = computeNetBreakdown({
    site: input.site,
    channel: 'ml',
    price: input.price,
    size: input.size,
    costBasis: input.costBasis,
  })
  return {
    itemId: input.itemId,
    listPrice: round2(input.price),
    suggestedPrice: round2(input.price),
    netPerUnit: net.netPerUnit,
    totalFees: net.totalFees,
    currency: net.currency,
    confidence: 0.72,
    rationale: RATIONALE,
    comparableCount: input.comparableCount ?? 14,
    priceRange: {
      low: roundPrice(input.price * 0.92, net.currency),
      high: roundPrice(input.price * 1.06, net.currency),
    },
    fees: net.fees,
    updatedAt: iso(now),
  }
}

export function itemFromTemplate(
  template: ItemTemplate,
  input: { site: CountrySite; roomId: string; now: number; index: number },
): RoomItem {
  const createdAt = iso(input.now, -86_400_000 * (input.index + 1))
  return {
    id: `itm-${template.key}`,
    roomId: input.roomId,
    name: template.name,
    ...(template.brand ? { brand: template.brand } : {}),
    condition: template.condition,
    quantity: 1,
    status: 'draft',
    bbox: { ...template.bbox },
    notes: template.notes,
    price: template.price[input.site],
    createdAt,
    updatedAt: iso(input.now, -60_000 * input.index),
  }
}

/** Detección simulada: 4 objetos con bbox calibrados contra la foto demo. */
export function detectObjects(input: {
  site: CountrySite
  roomId: string
  now?: number
}): RoomItem[] {
  const now = input.now ?? Date.now()
  return ITEM_TEMPLATES.map((template, index) =>
    itemFromTemplate(template, {
      site: input.site,
      roomId: input.roomId,
      now,
      index,
    }),
  )
}

/** Snapshot inicial del panel cuando no hay servidor ni storage. */
export function createSeedSnapshot(site: CountrySite, now = Date.now()): PanelSnapshot {
  const roomId = 'room-living'
  const items = detectObjects({ site, roomId, now })
  const [sillon, bici, cafetera] = items

  const seeded: RoomItem[] = items.map((item) => {
    if (item.id === sillon?.id) {
      return { ...item, status: 'evaluated', updatedAt: iso(now, -1_800_000) }
    }
    if (item.id === bici?.id) {
      return {
        ...item,
        status: 'published',
        mlItemId: 'MLA1234567890',
        updatedAt: iso(now, -7_200_000),
      }
    }
    if (item.id === cafetera?.id) {
      return { ...item, status: 'evaluated', updatedAt: iso(now, -5_400_000) }
    }
    return item
  })

  const questions: BuyerQuestion[] = [
    {
      id: 'q-1',
      itemId: sillon?.id ?? 'itm-sillon',
      mlQuestionId: 'MLQ-9001',
      text: '¿Hacés envío a Córdoba? ¿Cuánto tarda?',
      asker: 'Mariana R.',
      status: 'pending',
      receivedAt: iso(now, -1_200_000),
      blockReasons: [],
    },
    {
      id: 'q-2',
      itemId: bici?.id ?? 'itm-bici',
      text: '¿Es rodado 28? ¿Las cubiertas están en buen estado?',
      asker: 'Diego P.',
      status: 'answered',
      receivedAt: iso(now, -86_400_000),
      draft: 'Sí, es rodado 28 y las cubiertas están nuevas.',
      answer: 'Sí, es rodado 28 y las cubiertas están nuevas.',
      answeredAt: iso(now, -82_800_000),
      blockReasons: [],
    },
  ]

  const price = sillon?.price ?? 0
  const evaluation = sillon
    ? evaluationFor({ site, itemId: sillon.id, price, size: 'large', now })
    : null

  return {
    roomId,
    roomName: 'Living · Casa Palermo',
    items: seeded,
    questions,
    activeItemId: sillon?.id ?? null,
    evaluation,
    policy: {
      itemId: null,
      floorPrice: roundPrice(price * 0.66, evaluation?.currency ?? 'ARS'),
      targetPrice: roundPrice(price * 0.94, evaluation?.currency ?? 'ARS'),
      maxAutoDiscountPct: 12,
      minMarginPct: 20,
      autoReply: false,
      tone: 'friendly',
      blockedTerms: ['envío gratis'],
      updatedAt: iso(now, -86_400_000 * 2),
    },
    ml: {
      connected: true,
      siteId: site,
      nickname: DEMO_SELLER,
      expiresAt: iso(now, 3 * 3_600_000),
      scopes: ['offline_access', 'read', 'write'],
      tokenHealth: 'ok',
      lastSyncAt: iso(now, -600_000),
    },
    updatedAt: iso(now),
  }
}

export interface MockPublish {
  item: RoomItem
  url: string
  mlItemId: string
}

export function publishMock(item: RoomItem, site: CountrySite, now = Date.now()): MockPublish {
  const digits = String(Math.abs(hash(item.id + item.name)) % 1_000_000_000).padStart(9, '0')
  const mlItemId = `${site}${digits}`
  return {
    item: {
      ...item,
      status: 'published',
      mlItemId,
      updatedAt: iso(now),
    },
    url: mlUrl(mlItemId, site),
    mlItemId,
  }
}

export function delistMock(
  item: RoomItem,
  reason: 'sold_elsewhere' | 'sold' | 'pause' | 'error',
  now = Date.now(),
): RoomItem {
  const status =
    reason === 'sold' || reason === 'sold_elsewhere'
      ? 'sold'
      : reason === 'error'
        ? 'error'
        : 'paused'
  return { ...item, status, updatedAt: iso(now) }
}

export function nextQuestion(input: {
  items: RoomItem[]
  site: CountrySite
  index: number
  /** Si viene, la pregunta es sobre ese ítem (el seleccionado en la bandeja). */
  itemId?: string
  now?: number
}): BuyerQuestion | null {
  const now = input.now ?? Date.now()
  const candidates = input.items.filter(
    (item) => item.status !== 'sold' && item.status !== 'delisted',
  )
  if (candidates.length === 0) return null
  // Por defecto, el objeto de mayor valor: las ofertas quedan por encima del
  // piso global y la demo muestra una negociación que avanza, no un rechazo.
  const ranked = [...candidates].sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
  const item =
    (input.itemId ? candidates.find((candidate) => candidate.id === input.itemId) : undefined) ??
    ranked[0]
  if (!item) return null
  const pool = QUESTION_POOL[input.index % QUESTION_POOL.length] ?? QUESTION_POOL[0]
  if (!pool) return null
  const asker = pool.askers[input.index % pool.askers.length] ?? 'Comprador'
  const price = item.price ?? 0
  const offer = Math.round(price * 0.78)
  const formatted = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(offer)
  const text = pool.text.replace('$Precio', `$${formatted}`)
  return {
    id: uid('q'),
    itemId: item.id,
    text,
    asker,
    status: 'pending',
    receivedAt: iso(now),
    blockReasons: [],
  }
}

/**
 * Borrador del "broker": responde el 80% de los casos frecuentes y, si hay
 * una oferta, acepta dentro del piso o contraoferta. Nunca escribe contacto.
 */
export function draftAnswer(input: {
  question: BuyerQuestion
  item: RoomItem | null
  policy: NegotiationPolicy | null
  site: CountrySite
  tone?: NegotiationTone
}): string {
  const { question, item, policy } = input
  const text = question.text.toLowerCase()
  const tone = input.tone ?? policy?.tone ?? 'friendly'
  const itemPrice = item?.price ?? 0
  // Un piso global puede ser más alto que un objeto barato: nunca contraofertamos
  // por encima del precio de lista. Sin política, el piso implícito es el 75 %.
  const rawFloor = policy?.floorPrice ?? 0
  const rawTarget = policy?.targetPrice ?? itemPrice
  const floor =
    itemPrice > 0
      ? Math.min(rawFloor > 0 ? rawFloor : Math.round(itemPrice * 0.75), itemPrice)
      : rawFloor
  const target = itemPrice > 0 ? Math.min(rawTarget > 0 ? rawTarget : itemPrice, itemPrice) : rawTarget
  const currency = item?.price !== undefined ? currencyForItem(item, input.site) : 'ARS'

  const offer = parseOffer(question.text)

  if (offer !== null && floor > 0) {
    if (offer >= floor) {
      return tone === 'firm'
        ? `No, el precio es ${money(offer, currency)}. Es el mínimo que puedo dejar.`
        : `¡Sí! Te lo dejo en ${money(offer, currency)}. Coordinamos entrega por acá.`
    }
    const counter = Math.max(floor, Math.min(target, Math.round((offer + target) / 2)))
    return tone === 'firm'
      ? `No puedo bajar tanto. El precio más bajo es ${money(counter, currency)}.`
      : `Gracias por la oferta. Puedo dejártelo en ${money(
          counter,
          currency,
        )}, que es un muy buen precio por el estado.`
  }

  if (text.includes('envío') || text.includes('envio') || text.includes('córdoba')) {
    return 'Sí, hacemos envíos a todo el país con Mercado Envíos. Llega en 3 a 5 días hábiles y podés seguirlo desde la compra.'
  }
  if (text.includes('detalle') || text.includes('estado') || text.includes('falla')) {
    const detail = item?.notes?.trim()
    return detail
      ? `Te cuento: ${detail}. Está tal cual se ve en las fotos, sin sorpresas.`
      : 'Está en el estado que se ve en las fotos, sin detalles ocultos. Si querés te mando más imágenes por acá.'
  }
  if (text.includes('ver') || text.includes('palermo') || text.includes('retir')) {
    return 'Sí, se puede ver sin compromiso. Coordinamos día y horario por acá y lo tenés listo para retirar.'
  }
  if (text.includes('rodado') || text.includes('cubiertas')) {
    return 'Sí, es rodado 28 y las cubiertas están en buen estado. Tiene service reciente.'
  }
  if (text.includes('disponible') || text.includes('sigue')) {
    return 'Sí, sigue disponible. Cualquier duda me escribís por acá y te respondo al toque.'
  }

  return tone === 'firm'
    ? 'Sí, está disponible. El precio publicado es el que figura en la publicación.'
    : 'Sí, está disponible. Contame qué necesitás y vemos cómo coordinamos.'
}

function parseOffer(text: string): number | null {
  const match = text.match(/\$\s*([\d.]{4,})/)
  if (!match?.[1]) return null
  const value = Number(match[1].replace(/\./g, ''))
  return Number.isFinite(value) && value > 0 ? value : null
}

function currencyForItem(item: RoomItem, site: CountrySite): 'ARS' | 'MXN' | 'CLP' {
  void item
  return site === 'MLM' ? 'MXN' : site === 'MLC' ? 'CLP' : 'ARS'
}

const FALLBACK_PRICE_BY_SIZE_ARS: Record<ItemSize, number> = {
  small: 35_000,
  medium: 85_000,
  large: 180_000,
}

const KEYWORD_FALLBACK_ARS: ReadonlyArray<readonly [RegExp, number]> = [
  [/\b(heladera|refrigerador|freezer)\b/, 520_000],
  [/\b(notebook|laptop|macbook|computadora|pc)\b/, 420_000],
  [/\b(sillon|sofa)\b/, 320_000],
  [/\b(bicicleta|bici)\b/, 290_000],
  [/\b(cama|colchon|sommier)\b/, 280_000],
  [/\b(celular|iphone|samsung|smartphone|telefono)\b/, 260_000],
  [/\b(monitor|televisor|smart\s*tv|\btv\b|pantalla)\b/, 240_000],
  [/\b(mesa|escritorio)\b/, 190_000],
  [/\b(horno|cocina)\b/, 185_000],
  [/\b(microondas)\b/, 165_000],
  [/\b(valija|maleta)\b/, 120_000],
  [/\b(cafetera|expresso|nespresso|raqueta|banco)\b/, 95_000],
  [/\b(silla|skate)\b/, 85_000],
  [/\b(lampara|velador|bolso|cartera|mochila)\b/, 60_000],
  [/\b(teclado|secador|tostadora)\b/, 45_000],
  [/\b(reloj|termo|botella)\b/, 35_000],
  [/\b(mouse|taza|florero|maceta|planta|pelota|peluche)\b/, 24_000],
  [/\b(libro|paraguas|copa|bowl|tijera|control)\b/, 18_000],
]

/** Precio de referencia usado cuando se tasa sin comparables web ni precio manual. */
export function estimateFallbackPrice(name: string, size: ItemSize, site: CountrySite): number {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  for (const [pattern, baseArs] of KEYWORD_FALLBACK_ARS) {
    if (pattern.test(normalized)) {
      return scaleFallbackPrice(baseArs, site)
    }
  }
  return scaleFallbackPrice(FALLBACK_PRICE_BY_SIZE_ARS[size], site)
}

export function safeAnswer(text: string): { safe: boolean; reasons: string[] } {
  const reasons = detectAllContactLeaks(text)
  return { safe: reasons.length === 0, reasons }
}

function hash(input: string): number {
  let value = 2_166_136_261
  for (let index = 0; index < input.length; index += 1) {
    value ^= input.charCodeAt(index)
    value = Math.imul(value, 16_777_619)
  }
  return value | 0
}
