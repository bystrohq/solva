/**
 * VendeTodo — Tablas de costos por país y canal.
 *
 * IMPORTANTE: estos valores son ESTIMACIONES CONFIGURABLES, no verdad fiscal.
 * Mercado Libre cambia comisiones y costos de envío por categoría, reputación,
 * tamaño y campaña. Antes de publicar, el servidor debe confirmar el costo real
 * con `GET /sites/{SITE_ID}/listing_prices?price=...&category_id=...` y
 * `GET /users/{id}/shipping_preferences` (ver skill `mercadolibre-api`).
 *
 * La tabla es la línea base para la demo y para el cálculo offline del panel.
 * Si cambia un número, cambialo acá y en docs/CONTRACT.md (sección Costos).
 */
import type { Channel, CountrySite, Currency, FeeLine, NetBreakdown } from './schemas.js'

export type ItemSize = 'small' | 'medium' | 'large'

export interface FeeTable {
  siteId: CountrySite
  country: string
  currency: Currency
  /** Fecha en que se revisaron estos números por última vez. */
  reviewedAt: string
  notes: string
  ml: {
    /** Comisión de ML como fracción del precio (0.13 = 13%). */
    commissionRate: number
    /** Cargo fijo por unidad, en moneda del sitio. */
    fixedFee: number
    /** Costo financiero de ofrecer cuotas sin interés (fracción del precio). */
    installmentsRate: number
    /** Envío pagado por el vendedor, estimado por tamaño. */
    shippingPaidBySeller: Record<ItemSize, number>
    /** Impuestos/retenciones modelables (fracción del precio). 0 = no modelado. */
    taxRate: number
  }
  /** Canales directos (Facebook Marketplace / WhatsApp): pasarela o 0. */
  direct: {
    feeRate: number
    shippingPaidBySeller: number
  }
}

/**
 * Defaults para la demo. `MLA` es el sitio primario.
 * Revisar contra el devcenter antes de la entrega final.
 */
export const DEFAULT_FEE_TABLES: Record<CountrySite, FeeTable> = {
  MLA: {
    siteId: 'MLA',
    country: 'AR',
    currency: 'ARS',
    reviewedAt: '2026-12-10',
    notes:
      'Estimación demo. Comisión clásica ~13% + costo de cuotas. Envío Mercado Envíos por tamaño.',
    ml: {
      commissionRate: 0.13,
      fixedFee: 0,
      installmentsRate: 0.06,
      shippingPaidBySeller: { small: 4200, medium: 7800, large: 12500 },
      taxRate: 0,
    },
    direct: { feeRate: 0, shippingPaidBySeller: 0 },
  },
  MLM: {
    siteId: 'MLM',
    country: 'MX',
    currency: 'MXN',
    reviewedAt: '2026-12-10',
    notes: 'Estimación demo. Comisión ~13.5%, envío por tamaño en MXN.',
    ml: {
      commissionRate: 0.135,
      fixedFee: 0,
      installmentsRate: 0.05,
      shippingPaidBySeller: { small: 90, medium: 150, large: 240 },
      taxRate: 0,
    },
    direct: { feeRate: 0, shippingPaidBySeller: 0 },
  },
  MLC: {
    siteId: 'MLC',
    country: 'CL',
    currency: 'CLP',
    reviewedAt: '2026-12-10',
    notes: 'Estimación demo. Comisión ~13%, envío por tamaño en CLP.',
    ml: {
      commissionRate: 0.13,
      fixedFee: 0,
      installmentsRate: 0.04,
      shippingPaidBySeller: { small: 3500, medium: 5900, large: 8900 },
      taxRate: 0,
    },
    direct: { feeRate: 0, shippingPaidBySeller: 0 },
  },
}

export const DEFAULT_ITEM_SIZE: ItemSize = 'medium'
export const DEFAULT_TARGET_MARGIN_PCT = 0.25

export function getFeeTable(site: CountrySite): FeeTable {
  return DEFAULT_FEE_TABLES[site]
}

export function currencyForSite(site: CountrySite): Currency {
  return DEFAULT_FEE_TABLES[site].currency
}

/** Redondeo comercial: ARS/CLP al siguiente múltiplo de 100; MXN a 2 decimales. */
export function roundPrice(amount: number, currency: Currency): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0
  if (currency === 'ARS' || currency === 'CLP') return Math.ceil(amount / 100) * 100
  return Math.round(amount * 100) / 100
}

const MONEY_LOCALE: Record<Currency, string> = {
  ARS: 'es-AR',
  MXN: 'es-MX',
  CLP: 'es-CL',
}

export function formatMoney(amount: number, currency: Currency): string {
  return new Intl.NumberFormat(MONEY_LOCALE[currency], {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'MXN' ? 2 : 0,
  }).format(amount)
}

export interface NetInput {
  site: CountrySite
  channel: Channel
  price: number
  /** Costo de adquisición. Omitir si es consigna sin costo. */
  costBasis?: number
  size?: ItemSize
  /** Sobrescribe la tasa de impuestos de la tabla (fracción del precio). */
  taxRate?: number
  /** Margen objetivo sobre el costo, para `recommendedPrice`. Default 0.25. */
  targetMarginPct?: number
}

const MAX_TOTAL_RATE = 0.9

/**
 * Calcula el desglose neto de una venta. Puro y determinístico: el panel y el
 * servidor deben llegar al mismo número con el mismo input.
 *
 *   neto = precio - (comisión + fijo + envío + cuotas + impuestos)
 */
export function computeNetBreakdown(input: NetInput): NetBreakdown {
  const table = getFeeTable(input.site)
  const currency = table.currency
  const price = Math.max(0, input.price)
  const taxRate = clampRate(input.taxRate ?? table.ml.taxRate)
  const isMl = input.channel === 'ml'
  const size = input.size ?? DEFAULT_ITEM_SIZE

  const commissionRate = isMl ? table.ml.commissionRate : table.direct.feeRate
  const installmentsRate = isMl ? table.ml.installmentsRate : 0
  const fixedFee = isMl ? table.ml.fixedFee : 0
  const shipping = isMl ? table.ml.shippingPaidBySeller[size] : table.direct.shippingPaidBySeller

  const fees: FeeLine[] = []
  const push = (id: string, label: string, kind: FeeLine['kind'], amount: number) => {
    if (amount <= 0) return
    fees.push({
      id,
      label,
      kind,
      channel: input.channel,
      amount: Math.round(amount * 100) / 100,
      currency,
    })
  }

  push('commission', isMl ? `Comisión Mercado Libre (${pct(commissionRate)})` : 'Comisión pasarela', 'commission', price * commissionRate)
  push('fixed', 'Cargo fijo', 'fixed', fixedFee)
  push('shipping', 'Envío a cargo del vendedor', 'shipping', shipping)
  push('installments', `Costo de cuotas (${pct(installmentsRate)})`, 'installments', price * installmentsRate)
  push('tax', `Impuestos (${pct(taxRate)})`, 'tax', price * taxRate)

  const totalFees = round2(fees.reduce((sum, fee) => sum + fee.amount, 0))
  const netPerUnit = round2(price - totalFees)

  const costBasis = input.costBasis
  const marginPct =
    costBasis !== undefined && price > 0 ? round4((netPerUnit - costBasis) / price) : undefined

  const totalRate = clampRate(commissionRate + installmentsRate + taxRate)
  const fixedCosts = fixedFee + shipping
  const baseCost = costBasis ?? 0
  const breakEvenRaw = (baseCost + fixedCosts) / (1 - totalRate)
  const targetMargin = clampRate(input.targetMarginPct ?? DEFAULT_TARGET_MARGIN_PCT)
  const recommendedRaw = (baseCost * (1 + targetMargin) + fixedCosts) / (1 - totalRate)

  const breakdown: NetBreakdown = {
    channel: input.channel,
    currency,
    listPrice: round2(price),
    fees,
    totalFees,
    netPerUnit,
    breakEvenPrice: roundPrice(breakEvenRaw, currency),
    recommendedPrice: roundPrice(Math.max(recommendedRaw, breakEvenRaw), currency),
    notes: isMl ? table.notes : 'Venta directa: sin comisión de marketplace.',
  }
  if (costBasis !== undefined) breakdown.costBasis = round2(costBasis)
  if (marginPct !== undefined) breakdown.marginPct = marginPct
  return breakdown
}

/** Precio mínimo que cubre el costo (neto = 0 o = costBasis). */
export function breakEvenPrice(input: Omit<NetInput, 'price'>): number {
  return computeNetBreakdown({ ...input, price: 0 }).breakEvenPrice
}

export function pct(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`
}

function clampRate(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.min(value, MAX_TOTAL_RATE)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}
