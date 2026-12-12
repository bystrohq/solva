/**
 * Item valuation service (server local): web comparables + official shared fee math,
 * packaging, channel recommendation (`mercadolibre` vs `fb_whatsapp`) and the direct
 * sale kit. The pricing decision and net math live in `@solva/ai`; this service only
 * wires it to Mercado Libre's live fee quotes, SQLite and SSE.
 */
import {
  DEFAULT_ITEM_SIZE,
  currencyForSite,
} from '@solva/shared'
import type {
  CountrySite,
  EvaluationResult,
  ItemCondition,
  ItemSize,
  PriceComp,
  RoomItem,
} from '@solva/shared'
import {
  PACKAGING_COSTS,
  buildFbWaKit,
  decideComparablePrice,
  evaluateWithComparables,
  filterPriceOutliers,
  recommendChannel,
  searchUsedComparables,
  type SearchCompsFn,
} from '@solva/ai'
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

export { PACKAGING_COSTS, buildFbWaKit, recommendChannel }

function round2(n: number): number {
  return Math.round(n * 100) / 100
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
      const site: CountrySite = config.ML_SITE_ID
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

      // Live ML listing prices need the final list price, which is the median of the
      // comparables (or the manual price when the person typed one).
      let quote: MlFeeQuote | undefined
      if (deps.mlFeeQuoteProvider && (comps.length > 0 || hasManualPrice)) {
        const decision = decideComparablePrice({
          comps,
          site,
          currency,
          ...(hasManualPrice ? { manualPrice: input.price as number } : {}),
        })
        const condition: ItemCondition = input.condition ?? item.condition
        try {
          quote = await deps.mlFeeQuoteProvider({
            siteId: site,
            price: decision.listPrice,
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
      const feeConfirmation =
        quote?.source === 'ml-live'
          ? ` Costos reales confirmados con Mercado Libre (${quote.listingTypeId}, categoría ${quote.categoryId}).`
          : ''

      const evaluation = evaluateWithComparables({
        item,
        site,
        comps,
        size,
        packagingCost,
        ...(hasManualPrice ? { manualPrice: input.price as number } : {}),
        ...(input.condition ? { condition: input.condition } : {}),
        ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
        ...(mlOverrides ? { mlOverrides } : {}),
        ...(feeConfirmation ? { feeConfirmation } : {}),
      })

      const now = evaluation.createdAt
      const updatedItem =
        store.updateItem(item.id, { status: 'evaluated', price: evaluation.suggestedPrice }) ??
        store.upsertItem({
          ...item,
          status: 'evaluated',
          price: evaluation.suggestedPrice,
          updatedAt: now,
        })

      store.saveEvaluation(evaluation)
      publish('item:updated', { item: updatedItem })

      return evaluation
    },
  }
}
