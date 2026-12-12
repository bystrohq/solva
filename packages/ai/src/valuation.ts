/**
 * Item valuation: combines web comparables, the official shared fee tables
 * (`computeNetBreakdown`), packaging costs, channel recommendation
 * (`mercadolibre` vs `fb_whatsapp`) and ready-to-paste direct-sale copy.
 *
 * Pure (no store, no bus): the server persists the result, the cloud API returns it.
 * Both surfaces must produce the same price for the same inputs — that is the whole
 * point of sharing this module.
 */
import {
  computeNetBreakdown,
  currencyForSite,
  DEFAULT_ITEM_SIZE,
  DEFAULT_TARGET_MARGIN_PCT,
  detectAllContactLeaks,
  DirectKitSchema,
  EvaluationResultSchema,
  formatMoney,
  getFeeTable,
  roundPrice,
} from '@solva/shared'
import type {
  CountrySite,
  Currency,
  DirectKit,
  EvaluationResult,
  FeeLine,
  ItemCondition,
  ItemSize,
  MlFeeOverrides,
  NetBreakdown,
  PriceComp,
  RecommendedChannel,
  RoomItem,
} from '@solva/shared'
import { AiHttpError } from './errors.js'
import { filterPriceOutliers } from './search.js'

export const PACKAGING_COSTS: Record<CountrySite, Record<ItemSize, number>> = {
  MLA: { small: 1500, medium: 2800, large: 4800 },
  MLM: { small: 35, medium: 65, large: 110 },
  MLC: { small: 1200, medium: 2200, large: 3900 },
}

const RECOMMENDED_WEB_COMPARABLES = 3
const MAX_TOTAL_RATE = 0.9

function clampRate(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.min(value, MAX_TOTAL_RATE)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000
}

function median(sorted: readonly number[]): number {
  const len = sorted.length
  if (len === 0) return 0
  const mid = Math.floor(len / 2)
  if (len % 2 === 1) return sorted[mid] ?? 0
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/**
 * Recommends Facebook Marketplace / WhatsApp when Mercado Libre fees destroy margin:
 * - ML net <= 0, OR
 * - ML total fees >= 35% of list price, OR
 * - ML net < 65% of direct-sale net.
 */
export function recommendChannel(
  mlNet: NetBreakdown,
  directNet: NetBreakdown,
): RecommendedChannel {
  if (mlNet.netPerUnit <= 0) return 'fb_whatsapp'
  if (mlNet.listPrice > 0 && mlNet.totalFees / mlNet.listPrice >= 0.35) return 'fb_whatsapp'
  if (mlNet.netPerUnit < directNet.netPerUnit * 0.65) return 'fb_whatsapp'
  return 'mercadolibre'
}

/**
 * Generates a ready-to-paste Spanish listing title and body for Facebook Marketplace / WhatsApp
 * with zero personal phone numbers, emails, URLs, or social handles.
 */
export function buildFbWaKit(item: RoomItem, price: number, currency: Currency): DirectKit {
  const safeName = item.name.trim()
  const brandSuffix =
    item.brand?.trim() && !safeName.toLowerCase().includes(item.brand.trim().toLowerCase())
      ? ` ${item.brand.trim()}`
      : ''
  const modelSuffix =
    item.model?.trim() && !safeName.toLowerCase().includes(item.model.trim().toLowerCase())
      ? ` ${item.model.trim()}`
      : ''

  let title = `${safeName}${brandSuffix}${modelSuffix}`.trim().slice(0, 160)
  if (detectAllContactLeaks(title).length > 0) {
    title = safeName.slice(0, 160)
  }

  const conditionText = item.condition === 'new' ? 'Nuevo' : 'Usado en muy buen estado'
  const lines: string[] = [`Vendo ${title}.`, `Estado: ${conditionText}.`]

  if (item.brand?.trim() || item.model?.trim()) {
    const spec = [item.brand?.trim(), item.model?.trim()].filter(Boolean).join(' · ')
    if (spec && detectAllContactLeaks(spec).length === 0) {
      lines.push(`Marca / modelo: ${spec}.`)
    }
  }

  if (item.description?.trim() && detectAllContactLeaks(item.description).length === 0) {
    lines.push(item.description.trim().slice(0, 600))
  }

  lines.push(`Precio: ${formatMoney(price, currency)} (sin comisiones de plataforma).`)
  lines.push(
    'Retiro a coordinar en persona o envío por mensajería a cargo del comprador. Acepto efectivo o transferencia al momento de la entrega.',
  )
  lines.push('Cualquier duda, escribime por mensaje privado.')

  const body = lines.join('\n').slice(0, 2000)

  return DirectKitSchema.parse({
    title,
    body,
    price,
    currency,
  })
}

function applyPackagingToMlNet(
  baseMlNet: NetBreakdown,
  packagingCost: number,
  site: CountrySite,
  size: ItemSize,
  costBasis?: number,
  mlOverrides?: MlFeeOverrides,
): NetBreakdown {
  const fees: FeeLine[] = [...baseMlNet.fees]
  const normalizedPackaging = Math.max(0, round2(packagingCost))

  if (normalizedPackaging > 0) {
    fees.push({
      id: 'packaging',
      label: 'Embalaje estimado',
      kind: 'other',
      channel: 'ml',
      amount: normalizedPackaging,
      currency: baseMlNet.currency,
    })
  }

  const totalFees = round2(fees.reduce((sum, fee) => sum + fee.amount, 0))
  const netPerUnit = round2(baseMlNet.listPrice - totalFees)
  const marginPct =
    costBasis !== undefined && baseMlNet.listPrice > 0
      ? round4((netPerUnit - costBasis) / baseMlNet.listPrice)
      : undefined

  const table = getFeeTable(site)
  const price = baseMlNet.listPrice
  const commissionRate =
    mlOverrides?.commissionRate !== undefined
      ? clampRate(mlOverrides.commissionRate)
      : price > 0 && mlOverrides?.commissionAmount !== undefined
        ? clampRate(Math.max(0, mlOverrides.commissionAmount) / price)
        : table.ml.commissionRate
  const installmentsRate =
    mlOverrides?.installmentsRate !== undefined
      ? clampRate(mlOverrides.installmentsRate)
      : price > 0 && mlOverrides?.installmentsAmount !== undefined
        ? clampRate(Math.max(0, mlOverrides.installmentsAmount) / price)
        : table.ml.installmentsRate
  const taxRate = clampRate(table.ml.taxRate)
  const totalRate = clampRate(commissionRate + installmentsRate + taxRate)

  const fixedFee = Math.max(0, mlOverrides?.fixedFee ?? table.ml.fixedFee)
  const shippingCost = Math.max(0, mlOverrides?.shippingCost ?? table.ml.shippingPaidBySeller[size])
  const fixedCosts = fixedFee + shippingCost + normalizedPackaging
  const baseCost = costBasis ?? 0
  const breakEvenRaw = (baseCost + fixedCosts) / (1 - totalRate)
  const recommendedRaw = (baseCost * (1 + DEFAULT_TARGET_MARGIN_PCT) + fixedCosts) / (1 - totalRate)

  return {
    ...baseMlNet,
    fees,
    totalFees,
    netPerUnit,
    ...(costBasis !== undefined ? { costBasis: round2(costBasis) } : {}),
    ...(marginPct !== undefined ? { marginPct } : {}),
    breakEvenPrice: roundPrice(breakEvenRaw, baseMlNet.currency),
    recommendedPrice: roundPrice(Math.max(recommendedRaw, breakEvenRaw), baseMlNet.currency),
  }
}

export interface ComparablePriceDecision {
  suggestedPrice: number
  listPrice: number
  priceRange: { low: number; high: number }
  source: EvaluationResult['source']
  confidence: number
  comparableCount: number
  sourceSummary: string
}

export interface DecideComparablePriceInput {
  comps: readonly PriceComp[]
  site: CountrySite
  currency?: Currency
  manualPrice?: number
  minimumComparables?: number
}

/**
 * Turns web comparables into a suggested price using the median. Keeps the same
 * confidence formula the local server has always used so both surfaces agree.
 */
export function decideComparablePrice(input: DecideComparablePriceInput): ComparablePriceDecision {
  const currency = input.currency ?? currencyForSite(input.site)
  const comps = filterPriceOutliers([...input.comps]).slice(0, 20)
  const hasManualPrice =
    typeof input.manualPrice === 'number' &&
    Number.isFinite(input.manualPrice) &&
    input.manualPrice > 0

  let suggestedPrice: number
  let listPrice: number
  let priceRange: { low: number; high: number }
  let source: EvaluationResult['source']
  let confidence: number

  if (comps.length >= RECOMMENDED_WEB_COMPARABLES) {
    const sortedPrices = comps.map((c) => c.price).sort((a, b) => a - b)
    const medianPrice = median(sortedPrices)
    suggestedPrice = roundPrice(medianPrice, currency)
    const lowRaw = sortedPrices[0] ?? suggestedPrice
    const highRaw = sortedPrices[sortedPrices.length - 1] ?? suggestedPrice
    priceRange = {
      low: Math.min(suggestedPrice, roundPrice(lowRaw, currency)),
      high: Math.max(suggestedPrice, roundPrice(highRaw, currency)),
    }
    listPrice = hasManualPrice ? (input.manualPrice as number) : suggestedPrice
    source = 'web-search'
    confidence = Math.min(0.92, round2(0.58 + comps.length * 0.04))
  } else if (comps.length >= 1 && !hasManualPrice) {
    const sortedPrices = comps.map((c) => c.price).sort((a, b) => a - b)
    const medianPrice = median(sortedPrices)
    suggestedPrice = roundPrice(medianPrice, currency)
    listPrice = suggestedPrice
    source = 'web-search'
    if (comps.length === 2) {
      const lowRaw = sortedPrices[0] ?? suggestedPrice
      const highRaw = sortedPrices[sortedPrices.length - 1] ?? suggestedPrice
      priceRange = {
        low: Math.min(suggestedPrice, roundPrice(lowRaw, currency)),
        high: Math.max(suggestedPrice, roundPrice(highRaw, currency)),
      }
      confidence = 0.52
    } else {
      priceRange = {
        low: roundPrice(suggestedPrice * 0.85, currency),
        high: roundPrice(suggestedPrice * 1.15, currency),
      }
      confidence = 0.38
    }
  } else if (hasManualPrice) {
    const manualPrice = input.manualPrice as number
    suggestedPrice = roundPrice(manualPrice, currency)
    listPrice = manualPrice
    priceRange = {
      low: roundPrice(suggestedPrice * 0.85, currency),
      high: roundPrice(suggestedPrice * 1.15, currency),
    }
    source = 'manual'
    confidence = comps.length > 0 ? 0.5 : 0.4
  } else {
    throw new AiHttpError(
      409,
      'no_comparables',
      'No se encontraron comparables usados reales. Indicá un precio manual para tasar.',
      { comparableCount: 0, minimumRequired: 1 },
    )
  }

  const compsAreUsed = comps.every((comp) => comp.condition !== 'new')
  const compNoun = compsAreUsed
    ? { one: 'comparable usado real', many: 'comparables usados reales' }
    : { one: 'comparable real', many: 'comparables reales (sin usados publicados)' }
  const sourceSummary =
    source === 'web-search'
      ? comps.length >= RECOMMENDED_WEB_COMPARABLES
        ? `${comps.length} ${compNoun.many} en ${input.site} (mediana ${formatMoney(suggestedPrice, currency)}).`
        : `Muestra acotada (${comps.length} ${comps.length === 1 ? compNoun.one : compNoun.many} en ${input.site}, confianza reducida; mediana ${formatMoney(suggestedPrice, currency)}).`
      : `Tasación con precio manual (${formatMoney(listPrice, currency)}).`

  // Muestra dispersa = el número es una referencia, no una verdad. Mejor decirlo.
  const prices = comps.map((comp) => comp.price).filter((price) => price > 0)
  const spread =
    prices.length >= 2 && Math.min(...prices) > 0
      ? Math.max(...prices) / Math.min(...prices)
      : 1
  const spreadNote =
    source === 'web-search' && spread >= 3
      ? ` Los precios encontrados van de ${formatMoney(Math.min(...prices), currency)} a ${formatMoney(Math.max(...prices), currency)}: confirmá el estado real antes de publicar.`
      : ''

  return {
    suggestedPrice,
    listPrice,
    priceRange,
    source,
    confidence,
    comparableCount: comps.length,
    sourceSummary: `${sourceSummary}${spreadNote}`,
  }
}
export interface EvaluateWithComparablesInput {
  item: RoomItem
  site: CountrySite
  comps: readonly PriceComp[]
  size?: ItemSize
  packagingCost?: number
  /** Precio que cargó la persona. Cuando existe, el sugerido sigue siendo la mediana. */
  manualPrice?: number
  condition?: ItemCondition
  costBasis?: number
  /** Overrides de fees reales de Mercado Libre (`/sites/.../listing_prices`). */
  mlOverrides?: MlFeeOverrides
  /** Ej. " Costos reales confirmados con Mercado Libre (gold_special, categoría MLA3530)." */
  feeConfirmation?: string
  now?: string
}

/**
 * Full evaluation from already-researched comparables: price decision, ML vs direct
 * net breakdown with packaging, channel recommendation and FB/WhatsApp kit.
 */
export function evaluateWithComparables(input: EvaluateWithComparablesInput): EvaluationResult {
  const { item, site } = input
  const currency = currencyForSite(site)
  const size: ItemSize = input.size ?? DEFAULT_ITEM_SIZE
  const packagingCost =
    input.packagingCost !== undefined
      ? Math.max(0, round2(input.packagingCost))
      : PACKAGING_COSTS[site][size]

  const decision = decideComparablePrice({
    comps: input.comps,
    site,
    currency,
    ...(input.manualPrice !== undefined ? { manualPrice: input.manualPrice } : {}),
  })

  const condition: ItemCondition = input.condition ?? item.condition
  const mlOverrides = input.mlOverrides

  const baseMlNet = computeNetBreakdown({
    site,
    channel: 'ml',
    price: decision.listPrice,
    ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
    size,
    ...(mlOverrides ? { mlOverrides } : {}),
  })

  const mlNet = applyPackagingToMlNet(
    baseMlNet,
    packagingCost,
    site,
    size,
    input.costBasis,
    mlOverrides,
  )

  const directNet = computeNetBreakdown({
    site,
    channel: 'fb',
    price: decision.listPrice,
    ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
    size,
  })

  const recommendedChannel = recommendChannel(mlNet, directNet)
  const fbWaKit = buildFbWaKit(item, decision.suggestedPrice, currency)

  const channelSummary =
    recommendedChannel === 'fb_whatsapp'
      ? `Conviene vender mano a mano (FB/WhatsApp): en ML te quedarían ${formatMoney(mlNet.netPerUnit, currency)} frente a ${formatMoney(directNet.netPerUnit, currency)} directos.`
      : `Conviene publicar en Mercado Libre: neto estimado ${formatMoney(mlNet.netPerUnit, currency)} tras comisiones, envío y embalaje.`

  // Si la marca no aparece en ningún comparable, decilo: son de la misma categoría,
  // no el mismo producto, y la persona merece saberlo antes de confiar en el número.
  const brand = item.brand?.trim()
  const brandGap =
    brand && decision.comparableCount > 0
      ? input.comps.some((comp) => comp.title.toLowerCase().includes(brand.toLowerCase()))
        ? ''
        : ` Ningún comparable es de la marca ${brand}: son de la misma categoría.`
      : ''

  return EvaluationResultSchema.parse({
    itemId: item.id,
    currency,
    suggestedPrice: decision.suggestedPrice,
    priceRange: decision.priceRange,
    comparableCount: decision.comparableCount,
    comps: decision.comparableCount > 0 ? [...input.comps].slice(0, 20) : [],
    net: mlNet,
    directNet,
    recommendedChannel,
    packagingCost,
    fbWaKit,
    confidence: decision.confidence,
    rationale: `${decision.sourceSummary}${brandGap} ${channelSummary}${input.feeConfirmation ?? ''}`.slice(
      0,
      1200,
    ),
    source: decision.source,
    createdAt: input.now ?? new Date().toISOString(),
  })
}

/**
 * Stateless convenience used by the cloud endpoint: searches comparables and evaluates
 * in one call. The server uses the two steps separately because it also asks Mercado
 * Libre for live listing prices in between.
 */
export async function evaluateItemWithWebSearch(input: {
  item: RoomItem
  site: CountrySite
  searchComps: (query: {
    name: string
    brand?: string
    model?: string
    site: CountrySite
  }) => Promise<PriceComp[]>
  size?: ItemSize
  packagingCost?: number
  manualPrice?: number
  costBasis?: number
  condition?: ItemCondition
  now?: string
}): Promise<EvaluationResult> {
  const rawComps = await input.searchComps({
    name: input.item.name,
    ...(input.item.brand ? { brand: input.item.brand } : {}),
    ...(input.item.model ? { model: input.item.model } : {}),
    site: input.site,
  })
  return evaluateWithComparables({
    item: input.item,
    site: input.site,
    comps: filterPriceOutliers(rawComps),
    ...(input.size ? { size: input.size } : {}),
    ...(input.packagingCost !== undefined ? { packagingCost: input.packagingCost } : {}),
    ...(input.manualPrice !== undefined ? { manualPrice: input.manualPrice } : {}),
    ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
    ...(input.condition ? { condition: input.condition } : {}),
    ...(input.now ? { now: input.now } : {}),
  })
}
