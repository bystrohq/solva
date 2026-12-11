import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computeNetBreakdown, getFeeTable } from '@vendetodo/shared'
import type { CountrySite, PriceComp, RoomItem } from '@vendetodo/shared'
import { createValuationService } from '../src/ai/valuation.js'
import type { FetchLike, MlCategoryDetail, MlCategorySummary } from '../src/contracts.js'
import { parseEnv } from '../src/env.js'
import type { Env } from '../src/env.js'
import { encryptToken } from '../src/lib/crypto.js'
import {
  FALLBACK_CATEGORY_IDS,
  MlCategoryResolver,
  USED_CATEGORY_RULES_BY_SITE,
  resolveUsedCategoryId,
} from '../src/ml/categories.js'
import { MlApiClient } from '../src/ml/client.js'
import type { MlListingPrice, MlShippingPreferences } from '../src/ml/client.js'
import { MlOAuth } from '../src/ml/oauth.js'
import type { MlOAuthConfig } from '../src/ml/oauth.js'
import { MlPricingService } from '../src/ml/pricing.js'
import { ServerStore } from '../src/store.js'

const TEST_ENCRYPTION_KEY = randomBytes(32).toString('base64')

function makeOAuthConfig(siteId: CountrySite = 'MLA'): MlOAuthConfig {
  return {
    ML_CLIENT_ID: 'client-123',
    ML_CLIENT_SECRET: 'secret-456',
    ML_SITE_ID: siteId,
    ML_REDIRECT_URI: 'http://localhost:3456/api/ml/callback',
    TOKEN_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
  }
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  const base = parseEnv({
    NODE_ENV: 'test',
    PUBLIC_BASE_URL: 'http://127.0.0.1:3456',
    ML_SITE_ID: 'MLA',
    TOKEN_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    LLM_API_KEY: '',
    SEARCH_API_KEY: '',
  })
  return { ...base, ...overrides }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function seedConnectedMl(
  store: ServerStore,
  options: { siteId?: CountrySite; userId?: string | null } = {},
): void {
  const nowIso = new Date().toISOString()
  store.saveMlConnection({
    siteId: options.siteId ?? 'MLA',
    ...(options.userId === null ? {} : { userId: options.userId ?? '778899' }),
    nickname: 'VENDEDOR.REAL',
    accessTokenEnc: encryptToken('APP_USR-live-token', TEST_ENCRYPTION_KEY),
    refreshTokenEnc: encryptToken('TG-refresh-live', TEST_ENCRYPTION_KEY),
    expiresAt: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
    scopes: ['offline_access', 'read', 'write'],
    updatedAt: nowIso,
  })
}

function makeRoomItem(overrides: Partial<RoomItem> = {}): RoomItem {
  const now = new Date().toISOString()
  return {
    id: 'itm-1',
    roomId: 'room-1',
    name: 'Monitor LG 27 pulgadas',
    description: 'Monitor IPS usado en excelente estado',
    brand: 'LG',
    model: '27GL850',
    condition: 'used',
    quantity: 1,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeComp(price: number): PriceComp {
  return {
    title: 'Monitor usado',
    price,
    currency: 'ARS',
    source: 'web',
    url: 'https://articulo.mercadolibre.com.ar/MLA-999',
    condition: 'used',
    retrievedAt: new Date().toISOString(),
  }
}

describe('Cross-site category isolation & MlCategoryResolver', () => {
  let store: ServerStore

  beforeEach(() => {
    store = new ServerStore()
  })

  afterEach(() => {
    store.close()
  })

  it('never shares MLA numeric category IDs with MLM or MLC', () => {
    const monitor = makeRoomItem({ name: 'Monitor gamer 27', description: 'Pantalla LED' })
    const chair = makeRoomItem({ name: 'Silla ergonómica', description: 'Sillón oficina' })
    const coffee = makeRoomItem({
      name: 'Cafetera espresso',
      description: 'Cafetera de cápsulas usada en excelente estado',
      brand: 'Nespresso',
      model: 'Essenza',
    })

    expect(resolveUsedCategoryId(monitor, 'MLA')).toBe('MLA14407')
    expect(resolveUsedCategoryId(chair, 'MLA')).toBe('MLA436380')
    expect(resolveUsedCategoryId(coffee, 'MLA')).toBe('MLA4340')

    // MLM and MLC MUST NOT reuse MLA numeric IDs (e.g. never MLM14407 / MLC14407)
    expect(USED_CATEGORY_RULES_BY_SITE.MLM).toEqual([])
    expect(USED_CATEGORY_RULES_BY_SITE.MLC).toEqual([])
    expect(resolveUsedCategoryId(monitor, 'MLM')).toBe('MLM1953')
    expect(resolveUsedCategoryId(chair, 'MLM')).toBe('MLM1953')
    expect(resolveUsedCategoryId(monitor, 'MLC')).toBe('MLC1953')
    expect(resolveUsedCategoryId(chair, 'MLC')).toBe('MLC1953')

    // Distinct per-site fallbacks
    expect(FALLBACK_CATEGORY_IDS).toEqual({
      MLA: 'MLA3530',
      MLM: 'MLM1953',
      MLC: 'MLC1953',
    })
  })

  it('traverses official ML category tree, skips invalid/new-only leaves, caches results, and never calls /search or /domain_discovery', async () => {
    seedConnectedMl(store, { siteId: 'MLM' })

    const requestedPaths: string[] = []
    const roots: MlCategorySummary[] = [
      { id: 'MLM1051', name: 'Celulares y Telefonía' },
      { id: 'MLM1574', name: 'Hogar, Muebles y Jardín' },
      { id: 'MLM1276', name: 'Deportes y Fitness' },
    ]
    const details: Record<string, MlCategoryDetail> = {
      MLM1574: {
        id: 'MLM1574',
        name: 'Hogar, Muebles y Jardín',
        children_categories: [
          { id: 'MLM1631', name: 'Iluminación para el Hogar' },
          { id: 'MLM1575', name: 'Muebles para el Hogar' },
        ],
        settings: { listing_allowed: false },
      },
      MLM1631: {
        id: 'MLM1631',
        name: 'Iluminación para el Hogar',
        children_categories: [
          { id: 'MLM1632', name: 'Lámparas de Escritorio Premium' },
          { id: 'MLM1633', name: 'Lámparas de Escritorio Catálogo' },
          { id: 'MLM1634', name: 'Lámparas de Mesa y Escritorio' },
        ],
        settings: { listing_allowed: false },
      },
      // Invalid leaf: listing_allowed === false
      MLM1632: {
        id: 'MLM1632',
        name: 'Lámparas de Escritorio Premium',
        children_categories: [],
        settings: { listing_allowed: false, item_conditions: ['new', 'used'] },
      },
      // Invalid leaf for used item: only 'new' allowed
      MLM1633: {
        id: 'MLM1633',
        name: 'Lámparas de Escritorio Catálogo',
        children_categories: [],
        settings: { listing_allowed: true, item_conditions: ['new'] },
      },
      // Valid leaf supporting 'used'
      MLM1634: {
        id: 'MLM1634',
        name: 'Lámparas de Mesa y Escritorio',
        children_categories: [],
        settings: {
          listing_allowed: true,
          item_conditions: ['new', 'used'],
          shipping_modes: ['me2', 'not_specified'],
        },
      },
      MLM1575: {
        id: 'MLM1575',
        name: 'Muebles para el Hogar',
        children_categories: [
          { id: 'MLM1576', name: 'Escritorios' },
        ],
        settings: { listing_allowed: false },
      },
      MLM1576: {
        id: 'MLM1576',
        name: 'Escritorios',
        children_categories: [],
        settings: { listing_allowed: true, item_conditions: ['used'] },
      },
    }

    const fetchFn: FetchLike = async (url) => {
      const parsed = new URL(String(url))
      requestedPaths.push(parsed.pathname)

      if (parsed.pathname === '/sites/MLM/categories') {
        return jsonResponse(roots)
      }
      const match = /^\/categories\/([^/]+)$/.exec(parsed.pathname)
      if (match && match[1] && details[match[1]]) {
        return jsonResponse(details[match[1]])
      }
      return jsonResponse({ message: 'Not found' }, 404)
    }

    let nowMs = 1_000_000
    const oauth = new MlOAuth({ store, config: makeOAuthConfig('MLM'), fetchFn, now: () => nowMs })
    const client = new MlApiClient({ oauth, fetchFn, baseRetryDelayMs: 0 })
    const resolver = new MlCategoryResolver({ client, oauth, cacheTtlMs: 60_000, now: () => nowMs })

    // English input exercises EN->ES synonyms (lamp -> lampara, iluminacion, hogar; desk -> escritorio)
    const lampItem = makeRoomItem({
      name: 'Desk lamp vintage',
      description: 'Brass reading lamp',
      brand: undefined,
      model: undefined,
      condition: 'used',
    })

    const resolved = await resolver.resolveCategory(lampItem, 'MLM')
    expect(resolved.source).toBe('category-tree')
    expect(resolved.categoryId).toBe('MLM1634')
    expect(resolved.categoryName).toBe('Lámparas de Mesa y Escritorio')
    expect(resolved.detail?.settings?.listing_allowed).toBe(true)

    // Verify ZERO calls to forbidden CloudFront endpoints
    expect(requestedPaths.some((p) => p.includes('/search') || p.includes('domain_discovery'))).toBe(
      false,
    )
    expect(requestedPaths).toContain('/sites/MLM/categories')

    // Second call hits TTL cache (zero additional HTTP requests)
    const countAfterFirst = requestedPaths.length
    const resolvedCached = await resolver.resolveCategory(lampItem, 'MLM')
    expect(resolvedCached.categoryId).toBe('MLM1634')
    expect(requestedPaths.length).toBe(countAfterFirst)

    // clearCache forces re-fetch
    resolver.clearCache()
    await resolver.resolveCategory(lampItem, 'MLM')
    expect(requestedPaths.length).toBeGreaterThan(countAfterFirst)
  })

  it('descends from non-leaf explicit and static-rule categories and respects the 12-call cap', async () => {
    seedConnectedMl(store, { siteId: 'MLA' })

    let getCategoryCalls = 0
    const details: Record<string, MlCategoryDetail> = {
      // Static rule MLA14407 mocked as a non-leaf parent -> must descend to valid leaf
      MLA14407: {
        id: 'MLA14407',
        name: 'Monitores y Accesorios',
        children_categories: [
          { id: 'MLA14407A', name: 'Monitores Gamer' },
          { id: 'MLA14407B', name: 'Soportes para Monitores' },
        ],
        settings: { listing_allowed: false },
      },
      MLA14407A: {
        id: 'MLA14407A',
        name: 'Monitores Gamer',
        children_categories: [],
        settings: { listing_allowed: true, item_conditions: ['new', 'used'] },
      },
      MLA14407B: {
        id: 'MLA14407B',
        name: 'Soportes para Monitores',
        children_categories: [],
        settings: { listing_allowed: true, item_conditions: ['new', 'used'] },
      },
      // Wide/deep tree to verify hard cap of 12 getCategory calls
      MLA_DEEP_ROOT: {
        id: 'MLA_DEEP_ROOT',
        name: 'Instrumentos Musicales',
        children_categories: Array.from({ length: 20 }, (_, i) => ({
          id: `MLA_INVALID_${i}`,
          name: `Guitarra Modelo ${i}`,
        })),
        settings: { listing_allowed: false },
      },
    }

    const fetchFn: FetchLike = async (url) => {
      const parsed = new URL(String(url))
      if (parsed.pathname === '/sites/MLA/categories') {
        return jsonResponse([{ id: 'MLA_DEEP_ROOT', name: 'Instrumentos Musicales' }])
      }
      const match = /^\/categories\/([^/]+)$/.exec(parsed.pathname)
      if (match && match[1]) {
        getCategoryCalls += 1
        const id = match[1]
        if (details[id]) return jsonResponse(details[id])
        // All 20 children are invalid leaves so beam search keeps scanning until budget cap
        return jsonResponse({
          id,
          name: `Guitarra ${id}`,
          children_categories: [],
          settings: { listing_allowed: false },
        } satisfies MlCategoryDetail)
      }
      return jsonResponse({ message: 'Not found' }, 404)
    }

    const oauth = new MlOAuth({ store, config: makeOAuthConfig('MLA'), fetchFn })
    const client = new MlApiClient({ oauth, fetchFn, baseRetryDelayMs: 0 })
    const resolver = new MlCategoryResolver({ client, oauth })

    // Static rule non-leaf -> descends to leaf
    const monitor = makeRoomItem({ name: 'Monitor gamer 144Hz' })
    const staticResolved = await resolver.resolveCategory(monitor, 'MLA')
    expect(staticResolved.source).toBe('static-rule')
    expect(staticResolved.categoryId).toBe('MLA14407A')

    // Explicit non-leaf -> descends to leaf
    resolver.clearCache()
    const explicitResolved = await resolver.resolveCategory(monitor, 'MLA', 'MLA14407')
    expect(explicitResolved.source).toBe('explicit')
    expect(explicitResolved.categoryId).toBe('MLA14407A')

    // Hard cap of 12 getCategory calls per resolution even with 20 invalid leaves
    resolver.clearCache()
    getCategoryCalls = 0
    const guitar = makeRoomItem({
      name: 'Guitarra eléctrica usada',
      description: 'Instrumento musical',
      brand: 'Fender',
      model: 'Stratocaster',
    })
    const fallbackResult = await resolver.resolveCategory(guitar, 'MLA')
    expect(getCategoryCalls).toBeLessThanOrEqual(12)
    expect(fallbackResult).toEqual({ categoryId: 'MLA3530', source: 'fallback' })
  })
})

describe('MlPricingService (listing_prices + shipping_preferences)', () => {
  let store: ServerStore

  beforeEach(() => {
    store = new ServerStore()
  })

  afterEach(() => {
    store.close()
  })

  it('decomposes sale_fee_details without double-counting fixed_fee and sets zero installments on gold_special', async () => {
    seedConnectedMl(store, { siteId: 'MLA', userId: '555111' })

    let listingPriceCalls = 0
    let shippingPrefCalls = 0

    const listingPrices: MlListingPrice[] = [
      {
        listing_type_id: 'gold_special',
        listing_type_name: 'Clásica',
        sale_fee_amount: 14_500,
        listing_fee_amount: 0,
        sale_fee_details: {
          percentage_fee: 13.5,
          fixed_fee: 1_000,
          financing_add_on_fee: 0,
          gross_amount: 14_500,
        },
        requires_picture: true,
        currency_id: 'ARS',
      },
      {
        listing_type_id: 'gold_pro',
        listing_type_name: 'Premium',
        sale_fee_amount: 21_500,
        listing_fee_amount: 0,
        sale_fee_details: {
          percentage_fee: 13.5,
          fixed_fee: 1_000,
          financing_add_on_fee: 7_000,
          gross_amount: 21_500,
        },
        requires_picture: true,
        currency_id: 'ARS',
      },
    ]

    const shippingPrefs: MlShippingPreferences = {
      modes: ['me2', 'not_specified'],
      local_pick_up: true,
      free_configurations: [
        {
          condition: { value: 33_000, type: 'price' },
          rule: { default: true, free_mode: 'country', free_shipping_flag: true },
        },
      ],
    }

    const fetchFn: FetchLike = async (url) => {
      const parsed = new URL(String(url))
      if (parsed.pathname === '/categories/MLA14407') {
        return jsonResponse({
          id: 'MLA14407',
          name: 'Monitores',
          children_categories: [],
          settings: {
            listing_allowed: true,
            item_conditions: ['new', 'used'],
            shipping_modes: ['me2', 'not_specified'],
          },
        } satisfies MlCategoryDetail)
      }
      if (parsed.pathname === '/sites/MLA/listing_prices') {
        listingPriceCalls += 1
        return jsonResponse(listingPrices)
      }
      if (parsed.pathname === '/users/555111/shipping_preferences') {
        shippingPrefCalls += 1
        return jsonResponse(shippingPrefs)
      }
      return jsonResponse({ message: 'Not found' }, 404)
    }

    const oauth = new MlOAuth({ store, config: makeOAuthConfig('MLA'), fetchFn })
    const client = new MlApiClient({ oauth, fetchFn, baseRetryDelayMs: 0 })
    const categoryResolver = new MlCategoryResolver({ client, oauth })
    const pricing = new MlPricingService({ store, oauth, client, categoryResolver })

    // Price $100.000 >= threshold $33.000 -> freeShipping: true, sellerPaysShipping: true
    const quoteAbove = await pricing.getRealFeeQuote({
      siteId: 'MLA',
      price: 100_000,
      item: makeRoomItem(),
      size: 'medium',
    })

    expect(quoteAbove.source).toBe('ml-live')
    expect(quoteAbove.categoryId).toBe('MLA14407')
    expect(quoteAbove.listingTypeId).toBe('gold_special')
    expect(quoteAbove.shippingMode).toBe('me2')
    expect(quoteAbove.freeShippingThreshold).toBe(33_000)
    expect(quoteAbove.freeShipping).toBe(true)
    expect(quoteAbove.sellerPaysShipping).toBe(true)
    expect(quoteAbove.overrides.commissionAmount).toBe(13_500)
    expect(quoteAbove.overrides.fixedFee).toBe(1_000)
    expect(quoteAbove.overrides.installmentsRate).toBe(0)
    expect(quoteAbove.overrides.installmentsAmount).toBe(0)
    expect(quoteAbove.overrides.shippingCost).toBe(getFeeTable('MLA').ml.shippingPaidBySeller.medium)
    expect(quoteAbove.overrides.notes).toContain('Costos reales confirmados con Mercado Libre')

    // Feed overrides into computeNetBreakdown: totalFees = 13500 + 1000 + 7800 = 22300 (NO double counting!)
    const breakdownAbove = computeNetBreakdown({
      site: 'MLA',
      channel: 'ml',
      price: 100_000,
      size: 'medium',
      mlOverrides: quoteAbove.overrides,
    })
    expect(breakdownAbove.totalFees).toBe(22_300)
    expect(breakdownAbove.fees.find((f) => f.kind === 'installments')).toBeUndefined()

    // Price $20.000 < threshold $33.000 -> buyer pays shipping (shippingCost = 0)
    const quoteBelow = await pricing.getRealFeeQuote({
      siteId: 'MLA',
      price: 20_000,
      categoryId: 'MLA14407',
      size: 'medium',
      listingTypeId: 'gold_pro',
    })
    expect(quoteBelow.listingTypeId).toBe('gold_pro')
    expect(quoteBelow.freeShipping).toBe(false)
    expect(quoteBelow.sellerPaysShipping).toBe(false)
    expect(quoteBelow.overrides.shippingCost).toBe(0)
    expect(quoteBelow.overrides.installmentsAmount).toBe(7_000)
    expect(quoteBelow.overrides.installmentsRate).toBeCloseTo(0.35, 4)

    // Caching: shipping preferences fetched only once for same userId
    expect(shippingPrefCalls).toBe(1)
    expect(listingPriceCalls).toBe(2)

    // Re-querying same site/category/price hits listing_prices cache
    await pricing.getRealFeeQuote({
      siteId: 'MLA',
      price: 100_000,
      categoryId: 'MLA14407',
      size: 'medium',
    })
    expect(listingPriceCalls).toBe(2)
  })

  it('handles listing_type_id fallback order (gold_special -> gold_pro -> free) and categories forbidding me2', async () => {
    seedConnectedMl(store, { siteId: 'MLA', userId: '222333' })

    const fetchFn: FetchLike = async (url) => {
      const parsed = new URL(String(url))
      if (parsed.pathname === '/categories/MLA436380') {
        return jsonResponse({
          id: 'MLA436380',
          name: 'Sillones y Sofás',
          children_categories: [],
          settings: {
            listing_allowed: true,
            item_conditions: ['used'],
            // Furniture category forbids me2!
            shipping_modes: ['custom', 'not_specified'],
          },
        } satisfies MlCategoryDetail)
      }
      if (parsed.pathname === '/sites/MLA/listing_prices') {
        // Omit gold_special and gold_pro so fallback selects 'free'
        return jsonResponse([
          {
            listing_type_id: 'bronze',
            listing_type_name: 'Bronce',
            sale_fee_amount: 5_000,
          },
          {
            listing_type_id: 'free',
            listing_type_name: 'Gratuita',
            sale_fee_amount: 0,
            listing_fee_amount: 0,
            requires_picture: false,
          },
        ] satisfies MlListingPrice[])
      }
      if (parsed.pathname === '/users/222333/shipping_preferences') {
        return jsonResponse({
          modes: ['me2'],
          local_pick_up: true,
          free_configurations: [
            {
              condition: { value: 20_000, type: 'price' },
              rule: { free_shipping_flag: true },
            },
          ],
        } satisfies MlShippingPreferences)
      }
      return jsonResponse({ message: 'Not found' }, 404)
    }

    const oauth = new MlOAuth({ store, config: makeOAuthConfig('MLA'), fetchFn })
    const client = new MlApiClient({ oauth, fetchFn, baseRetryDelayMs: 0 })
    const categoryResolver = new MlCategoryResolver({ client, oauth })
    const pricing = new MlPricingService({ store, oauth, client, categoryResolver })

    const quote = await pricing.getRealFeeQuote({
      siteId: 'MLA',
      price: 250_000,
      categoryId: 'MLA436380',
      size: 'large',
    })

    expect(quote.source).toBe('ml-live')
    expect(quote.listingTypeId).toBe('free')
    expect(quote.requiresPicture).toBe(false)
    // Category forbids me2 and seller only has me2 -> falls back to not_specified, seller pays 0 shipping
    expect(quote.shippingMode).toBe('not_specified')
    expect(quote.freeShipping).toBe(false)
    expect(quote.sellerPaysShipping).toBe(false)
    expect(quote.overrides.shippingCost).toBe(0)
    expect(quote.overrides.commissionAmount).toBe(0)
  })

  it('degrades cleanly when offline or when shipping_preferences fails', async () => {
    // 1. Offline / disconnected
    const offlineFetch: FetchLike = async () => {
      throw new Error('should not be called when offline')
    }
    const offlineOAuth = new MlOAuth({ store, config: makeOAuthConfig('MLM'), fetchFn: offlineFetch })
    const offlineClient = new MlApiClient({ oauth: offlineOAuth, fetchFn: offlineFetch })
    const offlineResolver = new MlCategoryResolver({ client: offlineClient, oauth: offlineOAuth })
    const offlinePricing = new MlPricingService({
      store,
      oauth: offlineOAuth,
      client: offlineClient,
      categoryResolver: offlineResolver,
    })

    const offlineQuote = await offlinePricing.getRealFeeQuote({
      siteId: 'MLM',
      price: 1_500,
      item: makeRoomItem({ name: 'Monitor 24' }),
    })

    expect(offlineQuote).toEqual({
      source: 'fallback-table',
      siteId: 'MLM',
      categoryId: 'MLM1953',
      listingTypeId: 'gold_special',
      requiresPicture: true,
      shippingMode: 'me2',
      localPickUp: true,
      freeShipping: false,
      sellerPaysShipping: true,
      overrides: {},
    })

    // 2. Connected, listing_prices succeeds, shipping_preferences returns 500
    seedConnectedMl(store, { siteId: 'MLA', userId: '999000' })
    const partialFetch: FetchLike = async (url) => {
      const parsed = new URL(String(url))
      if (parsed.pathname === '/categories/MLA14407') {
        return jsonResponse({
          id: 'MLA14407',
          name: 'Monitores',
          children_categories: [],
          settings: { listing_allowed: true },
        })
      }
      if (parsed.pathname === '/sites/MLA/listing_prices') {
        return jsonResponse([
          {
            listing_type_id: 'gold_pro',
            listing_type_name: 'Premium',
            sale_fee_amount: 16_000,
            sale_fee_details: { percentage_fee: 14, fixed_fee: 2_000, financing_add_on_fee: 0 },
          },
        ] satisfies MlListingPrice[])
      }
      if (parsed.pathname === '/users/999000/shipping_preferences') {
        return jsonResponse({ message: 'Upstream failure' }, 500)
      }
      return jsonResponse({ message: 'Not found' }, 404)
    }

    const oauth = new MlOAuth({ store, config: makeOAuthConfig('MLA'), fetchFn: partialFetch })
    const client = new MlApiClient({ oauth, fetchFn: partialFetch, maxRetries: 0, baseRetryDelayMs: 0 })
    const resolver = new MlCategoryResolver({ client, oauth })
    const pricing = new MlPricingService({ store, oauth, client, categoryResolver: resolver })

    const partialQuote = await pricing.getRealFeeQuote({
      siteId: 'MLA',
      price: 100_000,
      categoryId: 'MLA14407',
      size: 'small',
    })

    expect(partialQuote.source).toBe('ml-live')
    expect(partialQuote.listingTypeId).toBe('gold_pro')
    expect(partialQuote.overrides.commissionAmount).toBe(14_000)
    expect(partialQuote.overrides.fixedFee).toBe(2_000)
    expect(partialQuote.overrides.shippingCost).toBe(getFeeTable('MLA').ml.shippingPaidBySeller.small)
    expect(partialQuote.overrides.notes).toContain('shipping_preferences')
  })
})

describe('ValuationService integration with live mlFeeQuoteProvider vs offline fallback', () => {
  let store: ServerStore

  beforeEach(() => {
    store = new ServerStore()
  })

  afterEach(() => {
    store.close()
  })

  it('uses live ML fee overrides and computes breakEvenPrice/recommendedPrice with real rates', async () => {
    const config = makeEnv()
    const item = makeRoomItem({ id: 'itm-val-live' })
    store.upsertRoom({
      id: item.roomId,
      name: 'Oficina',
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })
    store.upsertItem(item)

    const valuation = createValuationService({
      store,
      config,
      searchFn: async () => [makeComp(95_000), makeComp(100_000), makeComp(105_000)],
      mlFeeQuoteProvider: async (quoteInput) => {
        expect(quoteInput.siteId).toBe('MLA')
        expect(quoteInput.price).toBe(100_000)
        expect(quoteInput.categoryId).toBe('MLA14407')
        expect(quoteInput.listingTypeId).toBe('gold_special')
        return {
          source: 'ml-live',
          siteId: 'MLA',
          categoryId: 'MLA14407',
          listingTypeId: 'gold_special',
          listingTypeName: 'Clásica',
          requiresPicture: true,
          shippingMode: 'me2',
          localPickUp: true,
          freeShipping: false,
          sellerPaysShipping: false,
          overrides: {
            commissionRate: 0.13,
            commissionAmount: 13_000,
            fixedFee: 1_000,
            installmentsRate: 0,
            installmentsAmount: 0,
            shippingCost: 0,
            commissionLabel: 'Comisión Mercado Libre Clásica (gold_special) (13%)',
            shippingLabel: 'Envío Mercado Envíos (a cargo del comprador)',
            notes: 'Costos reales confirmados con Mercado Libre (listing_prices + shipping_preferences).',
          },
        }
      },
    })

    const result = await valuation.evaluateItem(item, {
      size: 'medium',
      costBasis: 50_000,
      packagingCost: 2_000,
      categoryId: 'MLA14407',
      listingTypeId: 'gold_special',
    })

    // Live ML fees: 13000 commission + 1000 fixed + 0 installments + 0 shipping + 2000 packaging = 16000
    expect(result.net.totalFees).toBe(16_000)
    expect(result.net.netPerUnit).toBe(84_000)
    expect(result.net.fees.find((f) => f.kind === 'installments')).toBeUndefined()
    expect(result.net.fees.find((f) => f.kind === 'shipping')).toBeUndefined()
    expect(result.net.fees.find((f) => f.id === 'packaging')?.amount).toBe(2_000)

    // Real breakEven with overrides: (50000 + 1000 + 0 + 2000) / (1 - 0.13) = 60919.54 -> 61000
    // (Old hardcoded table would have used rate 0.19 and shipping 7800 -> (50000+7800+2000)/0.81 = 73900)
    expect(result.net.breakEvenPrice).toBe(61_000)
    // Real recommended: (50000 * 1.25 + 1000 + 0 + 2000) / 0.87 = 75287.35 -> 75300
    expect(result.net.recommendedPrice).toBe(75_300)
    expect(result.rationale).toContain('Costos reales confirmados con Mercado Libre')
    expect(result.recommendedChannel).toBe('mercadolibre')
  })

  it('falls back cleanly to static fee table if mlFeeQuoteProvider returns fallback-table or throws', async () => {
    const config = makeEnv()
    const item = makeRoomItem({ id: 'itm-val-fallback' })
    store.upsertRoom({
      id: item.roomId,
      name: 'Oficina',
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })
    store.upsertItem(item)

    const throwingValuation = createValuationService({
      store,
      config,
      searchFn: async () => [makeComp(95_000), makeComp(100_000), makeComp(105_000)],
      mlFeeQuoteProvider: async () => {
        throw new Error('ML timeout')
      },
    })

    const resAfterThrow = await throwingValuation.evaluateItem(item, {
      size: 'medium',
      packagingCost: 2_800,
    })
    // Default MLA table: 13% (13000) + 6% (6000) + medium shipping (7800) + packaging (2800) = 29600
    expect(resAfterThrow.net.totalFees).toBe(29_600)
    expect(resAfterThrow.net.netPerUnit).toBe(70_400)
    expect(resAfterThrow.rationale).not.toContain('Costos reales confirmados')

    const fallbackQuoteValuation = createValuationService({
      store,
      config,
      searchFn: async () => [makeComp(95_000), makeComp(100_000), makeComp(105_000)],
      mlFeeQuoteProvider: async () => ({
        source: 'fallback-table',
        siteId: 'MLA',
        categoryId: 'MLA14407',
        listingTypeId: 'gold_special',
        requiresPicture: true,
        shippingMode: 'me2',
        localPickUp: true,
        freeShipping: false,
        sellerPaysShipping: true,
        overrides: {},
      }),
    })

    const resAfterFallback = await fallbackQuoteValuation.evaluateItem(item, {
      size: 'medium',
      packagingCost: 2_800,
    })
    expect(resAfterFallback.net.totalFees).toBe(29_600)
    expect(resAfterFallback.net.netPerUnit).toBe(70_400)
  })
})
