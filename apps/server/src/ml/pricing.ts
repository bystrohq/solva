/**
 * Live Mercado Libre fee & shipping quote service.
 *
 * Queries:
 * - `GET /sites/{SITE_ID}/listing_prices?price=...&category_id=...`
 * - `GET /users/{USER_ID}/shipping_preferences`
 *
 * Produces `MlFeeOverrides` for `computeNetBreakdown` without double-counting
 * `sale_fee_details.fixed_fee` or `financing_add_on_fee`, and degrades cleanly
 * to the local table when ML is disconnected or upstream requests fail.
 */
import { DEFAULT_ITEM_SIZE, getFeeTable, pct } from '@vendetodo/shared'
import type { CountrySite, ItemCondition, ItemSize, MlFeeOverrides } from '@vendetodo/shared'
import type { MlFeeQuote, MlFeeQuoteInput } from '../contracts.js'
import type { ServerStore } from '../store.js'
import type { MlCategoryResolver } from './categories.js'
import type { MlApiClient, MlListingPrice, MlShippingPreferences } from './client.js'
import type { MlOAuth } from './oauth.js'

const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000
const LISTING_TYPE_FALLBACK_ORDER = ['gold_special', 'gold_pro', 'free'] as const

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export interface MlPricingServiceDeps {
  store: ServerStore
  oauth: MlOAuth
  client: MlApiClient
  categoryResolver: MlCategoryResolver
  cacheTtlMs?: number
  now?: () => number
}

export class MlPricingService {
  private readonly store: ServerStore
  private readonly oauth: MlOAuth
  private readonly client: MlApiClient
  private readonly categoryResolver: MlCategoryResolver
  private readonly cacheTtlMs: number
  private readonly now: () => number
  private readonly listingPricesCache = new Map<string, CacheEntry<MlListingPrice[]>>()
  private readonly shippingPrefsCache = new Map<string, CacheEntry<MlShippingPreferences>>()

  constructor(deps: MlPricingServiceDeps) {
    this.store = deps.store
    this.oauth = deps.oauth
    this.client = deps.client
    this.categoryResolver = deps.categoryResolver
    this.cacheTtlMs = deps.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
    this.now = deps.now ?? (() => Date.now())
  }

  clearCache(): void {
    this.listingPricesCache.clear()
    this.shippingPrefsCache.clear()
  }

  async getRealFeeQuote(input: MlFeeQuoteInput): Promise<MlFeeQuote> {
    const size: ItemSize = input.size ?? DEFAULT_ITEM_SIZE
    const condition: ItemCondition = input.condition ?? input.item?.condition ?? 'used'
    const itemForCategory = input.item ?? {
      name: 'Artículo usado',
      condition,
    }

    const resolvedCategory = await this.categoryResolver.resolveCategory(
      itemForCategory,
      input.siteId,
      input.categoryId,
    )

    if (!this.oauth.isConnected()) {
      return buildFallbackQuote(input, resolvedCategory.categoryId)
    }

    let prices: MlListingPrice[]
    try {
      prices = await this.getListingPricesCached(
        input.siteId,
        input.price,
        resolvedCategory.categoryId,
      )
    } catch {
      return buildFallbackQuote(input, resolvedCategory.categoryId)
    }

    const selected = selectListingPrice(prices, input.listingTypeId)
    if (!selected) {
      return buildFallbackQuote(input, resolvedCategory.categoryId)
    }

    // Decompose sale_fee_amount into variable commission, fixed fee, and financing
    // so computeNetBreakdown never double-counts fixed_fee or financing_add_on_fee.
    const fixedFromSale = nonNegative(selected.sale_fee_details?.fixed_fee)
    const financingFee = nonNegative(selected.sale_fee_details?.financing_add_on_fee)
    const saleFeeAmount = nonNegative(selected.sale_fee_amount)
    const listingFeeAmount = nonNegative(selected.listing_fee_amount)

    const variableCommission = Math.max(0, saleFeeAmount - fixedFromSale - financingFee)
    const fixedFee = fixedFromSale + listingFeeAmount
    const commissionRate =
      input.price > 0
        ? variableCommission / input.price
        : nonNegative(selected.sale_fee_details?.percentage_fee) / 100
    const installmentsRate = financingFee > 0 && input.price > 0 ? financingFee / input.price : 0

    const conn = this.store.getMlConnection()
    let prefs: MlShippingPreferences | null = null
    if (conn?.userId) {
      try {
        prefs = await this.getShippingPreferencesCached(conn.userId)
      } catch {
        prefs = null
      }
    }

    const rawSettings = resolvedCategory.detail?.settings
    const categoryShippingModes =
      rawSettings?.shipping_modes ??
      (rawSettings?.shipping_options
        ? rawSettings.shipping_options.map((opt) =>
            opt === 'carrier' ? 'me2' : opt === 'local' ? 'not_specified' : opt,
          )
        : undefined)
    const tableShippingCost = getFeeTable(input.siteId).ml.shippingPaidBySeller[size]

    let shippingMode: MlFeeQuote['shippingMode']
    let localPickUp: boolean
    let freeShippingThreshold: number | undefined
    let freeShipping: boolean
    let sellerPaysShipping: boolean
    let shippingCost: number
    let shippingLabel: string
    let notes: string

    if (prefs !== null) {
      shippingMode = resolveCompatibleShippingMode(prefs.modes, categoryShippingModes)
      localPickUp = prefs.local_pick_up ?? true
      freeShippingThreshold =
        shippingMode === 'me2' ? extractFreeShippingThreshold(prefs) : undefined
      freeShipping =
        shippingMode === 'me2' &&
        (input.freeShipping === true ||
          (freeShippingThreshold !== undefined && input.price >= freeShippingThreshold))
      sellerPaysShipping = freeShipping
      shippingCost = sellerPaysShipping ? tableShippingCost : 0
      shippingLabel = sellerPaysShipping
        ? 'Envío gratis Mercado Envíos (a cargo del vendedor)'
        : shippingMode === 'me2'
          ? 'Envío Mercado Envíos (a cargo del comprador)'
          : 'Retiro en persona / envío a convenir'
      notes = 'Costos reales confirmados con Mercado Libre (listing_prices + shipping_preferences).'
    } else {
      shippingMode = resolveFallbackShippingMode(categoryShippingModes)
      localPickUp = true
      freeShipping = shippingMode === 'me2' && Boolean(input.freeShipping)
      sellerPaysShipping = true
      shippingCost = tableShippingCost
      shippingLabel = 'Envío estimado a cargo del vendedor (sin preferencias ML)'
      notes =
        'Comisión real confirmada con Mercado Libre (listing_prices); envío estimado con tabla local porque no se pudieron consultar shipping_preferences.'
    }

    const listingLabel = selected.listing_type_name
      ? `${selected.listing_type_name} (${selected.listing_type_id})`
      : selected.listing_type_id
    const commissionLabel = `Comisión Mercado Libre ${listingLabel} (${pct(commissionRate)})`

    const overrides: MlFeeOverrides = {
      commissionRate,
      commissionAmount: round2(variableCommission),
      fixedFee: round2(fixedFee),
      installmentsRate,
      installmentsAmount: round2(financingFee),
      shippingCost: round2(shippingCost),
      commissionLabel,
      shippingLabel,
      notes,
    }

    return {
      source: 'ml-live',
      siteId: input.siteId,
      categoryId: resolvedCategory.categoryId,
      listingTypeId: selected.listing_type_id,
      ...(selected.listing_type_name ? { listingTypeName: selected.listing_type_name } : {}),
      requiresPicture: selected.requires_picture ?? true,
      shippingMode,
      localPickUp,
      freeShipping,
      sellerPaysShipping,
      ...(freeShippingThreshold !== undefined ? { freeShippingThreshold } : {}),
      overrides,
    }
  }

  private async getListingPricesCached(
    siteId: CountrySite,
    price: number,
    categoryId: string,
  ): Promise<MlListingPrice[]> {
    const roundedPrice = Math.round(price)
    const cacheKey = `${siteId}:${categoryId}:${roundedPrice}`
    const nowMs = this.now()
    const cached = this.listingPricesCache.get(cacheKey)
    if (cached && cached.expiresAt > nowMs) {
      return cached.value
    }

    const prices = await this.client.getListingPrices(siteId, price, categoryId)
    this.listingPricesCache.set(cacheKey, {
      value: prices,
      expiresAt: nowMs + this.cacheTtlMs,
    })
    return prices
  }

  private async getShippingPreferencesCached(userId: string): Promise<MlShippingPreferences> {
    const nowMs = this.now()
    const cached = this.shippingPrefsCache.get(userId)
    if (cached && cached.expiresAt > nowMs) {
      return cached.value
    }

    const prefs = await this.client.getShippingPreferences(userId)
    this.shippingPrefsCache.set(userId, {
      value: prefs,
      expiresAt: nowMs + this.cacheTtlMs,
    })
    return prefs
  }
}

function buildFallbackQuote(input: MlFeeQuoteInput, categoryId: string): MlFeeQuote {
  return {
    source: 'fallback-table',
    siteId: input.siteId,
    categoryId,
    listingTypeId: input.listingTypeId ?? 'gold_special',
    requiresPicture: true,
    shippingMode: 'me2',
    localPickUp: true,
    freeShipping: Boolean(input.freeShipping),
    sellerPaysShipping: true,
    overrides: {},
  }
}

function selectListingPrice(
  prices: readonly MlListingPrice[],
  preferredListingTypeId?: string,
): MlListingPrice | undefined {
  if (prices.length === 0) return undefined

  if (preferredListingTypeId) {
    const exact = prices.find((p) => p.listing_type_id === preferredListingTypeId)
    if (exact) return exact
  }

  for (const candidateType of LISTING_TYPE_FALLBACK_ORDER) {
    const match = prices.find((p) => p.listing_type_id === candidateType)
    if (match) return match
  }

  return prices[0]
}

function resolveCompatibleShippingMode(
  sellerModes: readonly string[] | undefined,
  categoryModes: readonly string[] | undefined,
): MlFeeQuote['shippingMode'] {
  const sellerList = sellerModes ?? []
  const hasCategoryRestriction = Boolean(categoryModes && categoryModes.length > 0)
  const categoryAllows = (mode: string): boolean =>
    !hasCategoryRestriction || categoryModes!.includes(mode)

  if (sellerList.includes('me2') && categoryAllows('me2')) {
    return 'me2'
  }
  if (sellerList.includes('custom') && categoryAllows('custom')) {
    return 'custom'
  }
  return 'not_specified'
}

function resolveFallbackShippingMode(
  categoryModes: readonly string[] | undefined,
): MlFeeQuote['shippingMode'] {
  if (!categoryModes || categoryModes.length === 0) return 'me2'
  if (categoryModes.includes('me2')) return 'me2'
  if (categoryModes.includes('custom')) return 'custom'
  return 'not_specified'
}

function extractFreeShippingThreshold(prefs: MlShippingPreferences): number | undefined {
  const configs = prefs.free_configurations
  if (!Array.isArray(configs)) return undefined

  let lowest: number | undefined
  for (const cfg of configs) {
    const threshold = cfg.condition?.value
    if (
      cfg.rule?.free_shipping_flag === true &&
      typeof threshold === 'number' &&
      Number.isFinite(threshold) &&
      threshold > 0
    ) {
      if (lowest === undefined || threshold < lowest) {
        lowest = threshold
      }
    }
  }
  return lowest
}

function nonNegative(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  return value
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}
