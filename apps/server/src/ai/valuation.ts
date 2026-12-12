/**
 * Item valuation service: combines web comparables research, official shared fee calculations
 * (`computeNetBreakdown`), packaging costs, channel recommendation (`mercadolibre` vs `fb_whatsapp`),
 * and ready-to-paste direct-sale listing copy.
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
import type {
  EvaluateItemRequest,
  MlFeeQuote,
  MlFeeQuoteProvider,
  ValuationService,
} from '../contracts.js'
import { getEffectiveSearchApiKey } from '../env.js'
import type { Env } from '../env.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import { AiHttpError, isAiHttpError } from './errors.js'
import { filterPriceOutliers, searchUsedComparables } from './search.js'
import type { SearchCompsFn } from './search.js'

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
  const lines: string[] = [
    `Vendo ${title}.`,
    `Estado: ${conditionText}.`,
  ]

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

export interface ValuationServiceDeps {
  store: ServerStore
  config: Env
  searchFn?: SearchCompsFn
  mlFeeQuoteProvider?: MlFeeQuoteProvider
}

export function createValuationService(deps: ValuationServiceDeps): ValuationService {
  const { store, config } = deps

  const defaultSearch: SearchCompsFn = async (query) => {
    const apiKey = getEffectiveSearchApiKey(config)
    if (!apiKey) return []
    return searchUsedComparables(query, {
      provider: config.SEARCH_PROVIDER,
      apiKey,
    })
  }

  const searchFn = deps.searchFn ?? defaultSearch

  return {
    async evaluateItem(item: RoomItem, input: EvaluateItemRequest): Promise<EvaluationResult> {
      const site = config.ML_SITE_ID
      const currency = currencyForSite(site)
      const size: ItemSize = input.size ?? DEFAULT_ITEM_SIZE
      const packagingCost =
        input.packagingCost !== undefined
          ? Math.max(0, round2(input.packagingCost))
          : PACKAGING_COSTS[site][size]

      const hasManualPrice =
        typeof input.price === 'number' && Number.isFinite(input.price) && input.price > 0

      let rawComps: PriceComp[] = []
      try {
        rawComps = await searchFn({
          name: item.name,
          ...(item.brand ? { brand: item.brand } : {}),
          ...(item.model ? { model: item.model } : {}),
          site,
        })
      } catch (err) {
        if (!hasManualPrice) {
          if (isAiHttpError(err)) throw err
          throw new AiHttpError(
            502,
            'search_provider_error',
            'No se pudieron consultar comparables web en este momento.',
          )
        }
        rawComps = []
      }

      const comps = filterPriceOutliers(rawComps).slice(0, 20)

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
        listPrice = hasManualPrice ? (input.price as number) : suggestedPrice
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
        const manualPrice = input.price as number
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

      const condition: ItemCondition = input.condition ?? item.condition
      let quote: MlFeeQuote | undefined
      if (deps.mlFeeQuoteProvider) {
        try {
          quote = await deps.mlFeeQuoteProvider({
            siteId: site,
            price: listPrice,
            item,
            condition,
            size,
            ...(input.categoryId ? { categoryId: input.categoryId } : {}),
            ...(input.listingTypeId ? { listingTypeId: input.listingTypeId } : {}),
          })
        } catch {
          quote = undefined
        }
      }

      const mlOverrides = quote?.source === 'ml-live' ? quote.overrides : undefined

      const baseMlNet = computeNetBreakdown({
        site,
        channel: 'ml',
        price: listPrice,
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
        price: listPrice,
        ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
        size,
      })

      const recommendedChannel = recommendChannel(mlNet, directNet)
      const fbWaKit = buildFbWaKit(item, suggestedPrice, currency)

      const channelSummary =
        recommendedChannel === 'fb_whatsapp'
          ? `Conviene vender mano a mano (FB/WhatsApp): en ML te quedarían ${formatMoney(mlNet.netPerUnit, currency)} frente a ${formatMoney(directNet.netPerUnit, currency)} directos.`
          : `Conviene publicar en Mercado Libre: neto estimado ${formatMoney(mlNet.netPerUnit, currency)} tras comisiones, envío y embalaje.`

      const sourceSummary =
        source === 'web-search'
          ? comps.length >= RECOMMENDED_WEB_COMPARABLES
            ? `${comps.length} comparables usados reales en ${site} (mediana ${formatMoney(suggestedPrice, currency)}).`
            : `Muestra acotada (${comps.length} ${comps.length === 1 ? 'comparable usado real' : 'comparables usados reales'} en ${site}, confianza reducida; mediana ${formatMoney(suggestedPrice, currency)}).`
          : `Tasación con precio manual (${formatMoney(listPrice, currency)}).`

      const feeConfirmationSummary =
        quote?.source === 'ml-live'
          ? ` Costos reales confirmados con Mercado Libre (${quote.listingTypeId}, categoría ${quote.categoryId}).`
          : ''

      const now = new Date().toISOString()
      const evaluation: EvaluationResult = EvaluationResultSchema.parse({
        itemId: item.id,
        currency,
        suggestedPrice,
        priceRange,
        comparableCount: comps.length,
        comps,
        net: mlNet,
        directNet,
        recommendedChannel,
        packagingCost,
        fbWaKit,
        confidence,
        rationale: `${sourceSummary} ${channelSummary}${feeConfirmationSummary}`.slice(0, 1200),
        source,
        createdAt: now,
      })

      const updatedItem =
        store.updateItem(item.id, { status: 'evaluated', price: suggestedPrice }) ??
        store.upsertItem({
          ...item,
          status: 'evaluated',
          price: suggestedPrice,
          updatedAt: now,
        })

      store.saveEvaluation(evaluation)
      publish('item:updated', { item: updatedItem })

      return evaluation
    },
  }
}
