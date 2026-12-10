/**
 * Datos de demo, compartidos por el panel y el servidor para que la demo del
 * Deskathon no dependa de la base ni de Mercado Libre.
 *
 * Regla: esto es EXCLUSIVAMENTE demo. Cuando el flujo real exista, `GET /api/state`
 * debe leer de SQLite y este archivo queda para `pnpm demo:seed`.
 * Los números cuadran con DEFAULT_FEE_TABLES.MLA.
 */
import type { BuyerQuestion, FeeLine, PanelSnapshot, RoomItem } from './schemas.js'

export const DEMO_ROOM_ID = 'room-living'

export function createDemoSnapshot(now: number = Date.now()): PanelSnapshot {
  const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString()

  const items: RoomItem[] = [
    {
      id: 'itm-sillon',
      roomId: DEMO_ROOM_ID,
      name: 'Sillón 3 cuerpos de pana verde',
      brand: 'Renzo',
      condition: 'used',
      quantity: 1,
      status: 'evaluated',
      price: 320000,
      bbox: { x: 0.12, y: 0.44, w: 0.31, h: 0.3, label: 'sillón', confidence: 0.81 },
      notes: 'Desgaste leve en el apoyabrazos derecho.',
      createdAt: iso(-86_400_000 * 3),
      updatedAt: iso(-1_800_000),
    },
    {
      id: 'itm-bici',
      roomId: DEMO_ROOM_ID,
      name: 'Bicicleta rodado 28',
      brand: 'Venzo',
      condition: 'used',
      quantity: 1,
      status: 'published',
      price: 185000,
      mlItemId: 'MLA1234567890',
      createdAt: iso(-86_400_000 * 3),
      updatedAt: iso(-7_200_000),
    },
    {
      id: 'itm-cafetera',
      roomId: DEMO_ROOM_ID,
      name: 'Cafetera expresso Oster',
      condition: 'used',
      quantity: 1,
      status: 'evaluated',
      price: 95000,
      createdAt: iso(-86_400_000 * 2),
      updatedAt: iso(-5_400_000),
    },
    {
      id: 'itm-auriculares',
      roomId: DEMO_ROOM_ID,
      name: 'Auriculares Sony WH-1000XM4',
      brand: 'Sony',
      condition: 'used',
      quantity: 1,
      status: 'draft',
      notes: 'Falta foto del estuche.',
      createdAt: iso(-86_400_000),
      updatedAt: iso(-3_600_000),
    },
    {
      id: 'itm-lampara',
      roomId: DEMO_ROOM_ID,
      name: 'Lámpara de pie de hierro',
      condition: 'used',
      quantity: 1,
      status: 'sold',
      price: 65000,
      mlItemId: 'MLA1234567891',
      createdAt: iso(-86_400_000 * 5),
      updatedAt: iso(-86_400_000),
    },
  ]

  const questions: BuyerQuestion[] = [
    {
      id: 'q-1',
      itemId: 'itm-sillon',
      mlQuestionId: 'MLQ-9001',
      text: '¿Hacés envío a Córdoba? ¿Cuánto tarda?',
      asker: 'Mariana R.',
      status: 'pending',
      receivedAt: iso(-1_200_000),
      blockReasons: [],
    },
    {
      id: 'q-2',
      itemId: 'itm-bici',
      text: '¿Es rodado 28? ¿Las cubiertas están en buen estado?',
      asker: 'Diego P.',
      status: 'answered',
      receivedAt: iso(-86_400_000),
      draft: 'Sí, es rodado 28 y las cubiertas están nuevas.',
      answer: 'Sí, es rodado 28 y las cubiertas están nuevas.',
      answeredAt: iso(-82_800_000),
      blockReasons: [],
    },
  ]

  const fees: FeeLine[] = [
    {
      id: 'commission',
      label: 'Comisión Mercado Libre (13%)',
      kind: 'commission',
      channel: 'ml',
      amount: 41600,
      currency: 'ARS',
    },
    {
      id: 'installments',
      label: 'Costo de cuotas (6%)',
      kind: 'installments',
      channel: 'ml',
      amount: 19200,
      currency: 'ARS',
    },
    {
      id: 'shipping',
      label: 'Envío grande a cargo del vendedor',
      kind: 'shipping',
      channel: 'ml',
      amount: 12500,
      currency: 'ARS',
    },
  ]

  return {
    roomId: DEMO_ROOM_ID,
    roomName: 'Living · Casa Palermo',
    items,
    questions,
    activeItemId: 'itm-sillon',
    evaluation: {
      itemId: 'itm-sillon',
      listPrice: 320000,
      suggestedPrice: 262400,
      netPerUnit: 246700,
      totalFees: 73300,
      currency: 'ARS',
      confidence: 0.72,
      rationale:
        '14 comparables usados en la misma categoría. Se descuentan comisión 13%, costo de cuotas y envío grande.',
      comparableCount: 14,
      priceRange: { low: 240000, high: 285000 },
      fees,
      updatedAt: iso(-1_800_000),
    },
    policy: {
      itemId: null,
      floorPrice: 210000,
      targetPrice: 300000,
      maxAutoDiscountPct: 12,
      minMarginPct: 20,
      autoReply: true,
      tone: 'friendly',
      blockedTerms: ['envío gratis', 'cuotas sin interés'],
      updatedAt: iso(-86_400_000 * 2),
    },
    ml: {
      connected: true,
      siteId: 'MLA',
      nickname: 'VENDETODO.DEMO',
      expiresAt: iso(3 * 3_600_000),
      scopes: ['offline_access', 'read', 'write'],
      tokenHealth: 'ok',
      lastSyncAt: iso(-600_000),
    },
    updatedAt: iso(),
  }
}
