/**
 * Web price research for used Mercado Libre comparables via Tavily or SerpApi.
 *
 * Two rules learned from real MLA data:
 * 1. Long AI-generated titles quoted verbatim return blog posts, not listings. The
 *    first pass keeps the exact query, but the plan quickly broadens to brand +
 *    model + the product noun before giving up.
 * 2. Search results include unrelated listados ("Notebook Rtx 3060" for an Acer
 *    Nitro 5) whose first price distorts the median. Every comparable must share a
 *    significant token with the item — the model token when the item has a model.
 *
 * IMPORTANT: Never call Mercado Libre `/sites/{SITE_ID}/search` or `/domain_discovery/search`
 * directly from this service (they return HTTP 403 for unapproved/restricted apps).
 */
import { currencyForSite, PriceCompSchema } from '@solva/shared'
import type { CountrySite, Currency, PriceComp } from '@solva/shared'
import { AiHttpError } from './errors.js'

export interface FetchLike {
  (input: string, init?: RequestInit): Promise<Response>
}

export const SITE_DOMAINS: Record<CountrySite, string> = {
  MLA: 'mercadolibre.com.ar',
  MLM: 'mercadolibre.com.mx',
  MLC: 'mercadolibre.com.cl',
}

export interface SearchCompsQuery {
  name: string
  brand?: string
  model?: string
  site: CountrySite
}

export interface SearchCompsOptions {
  provider: 'tavily' | 'serpapi'
  apiKey: string
  fetchFn?: FetchLike
}

export type SearchCompsFn = (query: SearchCompsQuery) => Promise<PriceComp[]>

/**
 * Parses a localized currency amount string according to site currency conventions:
 * - ARS/CLP: `.` as thousands separator, `,` as decimal separator (`250.000`, `1.250.000,50`)
 * - MXN: `,` as thousands separator, `.` as decimal separator (`2,450.50`, `1,850`)
 */
function parseLocalizedAmount(rawNumber: string, currency: Currency): number | null {
  const compact = rawNumber.replace(/\s+/g, '')
  if (!compact) return null

  let normalized: string
  if (currency === 'MXN') {
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(compact)) {
      normalized = compact.replace(/,/g, '')
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(compact)) {
      normalized = compact.replace(/\./g, '')
    } else if (/^\d+(?:\.\d{1,2})?$/.test(compact)) {
      normalized = compact
    } else if (/^\d+,\d{1,2}$/.test(compact)) {
      normalized = compact.replace(',', '.')
    } else {
      return null
    }
  } else {
    // ARS / CLP
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(compact)) {
      normalized = compact.replace(/\./g, '').replace(',', '.')
    } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(compact)) {
      // Some web snippets format ARS/CLP with English comma separators.
      normalized = compact.replace(/,/g, '')
    } else if (/^\d+(?:,\d{1,2})?$/.test(compact)) {
      normalized = compact.replace(',', '.')
    } else if (/^\d+(?:\.\d{1,2})?$/.test(compact)) {
      normalized = compact
    } else {
      return null
    }
  }

  const value = Number(normalized)
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value * 100) / 100
}

/**
 * Extracts real currency-marked prices from search titles and snippets.
 * Handles `$ 250.000`, `ARS 185.000`, `AR$ 120.500`, `CLP 95.000`, `$2,450.50`, `250.000 ARS`.
 */
export function extractPricesFromText(text: string, currency: Currency): number[] {
  if (!text) return []

  const prices: number[] = []
  const prefixRe =
    /(?:AR\$|MX\$|CL\$|US\$|ARS|MXN|CLP|\$)\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi
  const suffixRe =
    /(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d{3,}(?:[.,]\d{1,2})?)\s*(?:ARS|MXN|CLP|pesos)\b/gi

  for (const match of text.matchAll(prefixRe)) {
    // Skip USD prices when searching local currency marketplaces.
    if (match[0].toUpperCase().startsWith('US$')) continue
    const token = match[1]
    if (!token) continue
    const parsed = parseLocalizedAmount(token, currency)
    if (parsed !== null) prices.push(parsed)
  }

  for (const match of text.matchAll(suffixRe)) {
    const token = match[1]
    if (!token) continue
    const parsed = parseLocalizedAmount(token, currency)
    if (parsed !== null && !prices.includes(parsed)) {
      prices.push(parsed)
    }
  }

  return prices
}

function computeMedian(sortedValues: readonly number[]): number {
  const len = sortedValues.length
  if (len === 0) return 0
  const mid = Math.floor(len / 2)
  if (len % 2 === 1) {
    return sortedValues[mid] ?? 0
  }
  const left = sortedValues[mid - 1] ?? 0
  const right = sortedValues[mid] ?? 0
  return (left + right) / 2
}

/**
 * Removes invalid (`<= 0`) prices and statistical outliers:
 * - Extreme ratio outliers (> 3x or < 0.25x median) when sample size >= 4
 * - Values > 3 standard deviations from the mean
 */
export function filterPriceOutliers(comps: PriceComp[]): PriceComp[] {
  const valid = comps.filter((c) => Number.isFinite(c.price) && c.price > 0)
  if (valid.length < 3) return valid

  let filtered = valid

  if (filtered.length >= 4) {
    const sorted = filtered.map((c) => c.price).sort((a, b) => a - b)
    const median = computeMedian(sorted)
    if (median > 0) {
      const ratioFiltered = filtered.filter(
        (c) => c.price <= median * 3 && c.price >= median * 0.25,
      )
      if (ratioFiltered.length > 0) {
        filtered = ratioFiltered
      }
    }
  }

  if (filtered.length >= 3) {
    const mean = filtered.reduce((sum, c) => sum + c.price, 0) / filtered.length
    const variance =
      filtered.reduce((sum, c) => sum + (c.price - mean) ** 2, 0) / filtered.length
    const stdDev = Math.sqrt(variance)

    if (stdDev > 0) {
      const sigmaFiltered = filtered.filter((c) => Math.abs(c.price - mean) <= 3 * stdDev)
      if (sigmaFiltered.length > 0) {
        filtered = sigmaFiltered
      }
    }
  }

  return filtered
}

function productNameOf(query: SearchCompsQuery): string {
  const parts: string[] = [query.name.trim()]
  const lowerName = query.name.toLowerCase()
  if (query.brand?.trim() && !lowerName.includes(query.brand.trim().toLowerCase())) {
    parts.push(query.brand.trim())
  }
  if (query.model?.trim() && !lowerName.includes(query.model.trim().toLowerCase())) {
    parts.push(query.model.trim())
  }
  return parts
    .filter(Boolean)
    .join(' ')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Condition, color, size and filler words that hurt web search precision.
 * Colors matter for the anchor: "Foamy ... Color Amarillo" must never count as a
 * comparable for a yellow bodysuit just because both share "amarillo".
 */
const QUERY_STOPWORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'con',
  'sin',
  'para',
  'por',
  'en',
  'y',
  'o',
  'un',
  'una',
  'unos',
  'unas',
  'usado',
  'usada',
  'usados',
  'usadas',
  'nuevo',
  'nueva',
  'impecable',
  'excelente',
  'buen',
  'bueno',
  'buena',
  'estado',
  'detalle',
  'detalles',
  'color',
  'negro',
  'negra',
  'blanco',
  'blanca',
  'rojo',
  'roja',
  'azul',
  'verde',
  'gris',
  'marron',
  'beige',
  'dorado',
  'dorada',
  'plateado',
  'plateada',
  'amarillo',
  'amarilla',
  'amarillos',
  'amarillas',
  'rosado',
  'rosada',
  'rosa',
  'violeta',
  'lila',
  'celeste',
  'turquesa',
  'naranja',
  'fucsia',
  'bordo',
  'granate',
  'crema',
  'marfil',
  'camel',
  'nude',
  'chocolate',
  'tiza',
  'oxford',
  'mostaza',
  'salmon',
  'coral',
  'menta',
  'melocoton',
  'talle',
  'talles',
  'talla',
  'tallas',
  'xl',
  'xxl',
  'unisex',
  'mujer',
  'hombre',
  'dama',
  'caballero',
  'nena',
  'nene',
  'como',
  'muy',
  'poco',
  'casi',
  'original',
  'originales',
])

function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function tokenize(text: string): string[] {
  return normalizeForMatch(text)
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean)
}

/** Significant tokens of the item: brand + model + first product nouns. */
export function significantTokens(query: SearchCompsQuery): string[] {
  const tokens: string[] = []
  const push = (value: string | undefined, limit: number): void => {
    if (!value?.trim()) return
    let added = 0
    for (const token of tokenize(value)) {
      if (token.length < 4 || QUERY_STOPWORDS.has(token)) continue
      if (tokens.includes(token)) continue
      tokens.push(token)
      added += 1
      if (added >= limit) break
    }
  }
  push(query.brand, 2)
  push(query.model, 2)
  push(query.name, 3)
  return tokens
}

function corePhraseOf(query: SearchCompsQuery): string {
  return significantTokens(query).join(' ')
}

function hasWordPrefix(haystack: string, token: string): boolean {
  if (token.length < 5) return haystack.includes(token)
  for (const word of tokenize(haystack)) {
    if (word.startsWith(token)) return true
    if (token.startsWith(word) && word.length >= 5) return true
  }
  return false
}

/**
 * A comparable is usable only when it talks about the same product:
 * - never blog/help/storefront pages (they carry unrelated prices in snippets)
 * - when the item has a model (`Nitro 5`), the model token must appear
 * - otherwise a *product name* token must prefix-match; the brand alone (an
 *   official storefront, a generic listado) is not a product match
 */
export function isRelevantComparable(comp: PriceComp, query: SearchCompsQuery): boolean {
  const url = comp.url ?? ''
  if (/\/(blog|ayuda|help|shorts|inmuebles|autos|tienda|pagina)\//i.test(url)) return false
  const haystack = normalizeForMatch(`${comp.title} ${url}`)
  const modelTokens = significantTokens({ name: '', brand: '', model: query.model ?? '', site: query.site })
  if (modelTokens.length > 0) return modelTokens.some((token) => hasWordPrefix(haystack, token))
  const nameTokens = significantTokens({ name: query.name, site: query.site })
  if (nameTokens.length > 0) return nameTokens.some((token) => hasWordPrefix(haystack, token))
  const brandTokens = significantTokens({ name: '', brand: query.brand ?? '', site: query.site })
  return brandTokens.some((token) => hasWordPrefix(haystack, token))
}

/**
 * Condition comes from the result itself: used ML listings say `(Usado)`,
 * `Producto usado` or live under the `/usado` facet. Anything else is `new`,
 * and a used listing must never be priced with brand-new comparables.
 */
export function isUsedResult(title: string, url: string, content: string): boolean {
  const haystack = normalizeForMatch(`${title} ${url} ${content}`).slice(0, 2_000)
  return /(?:^|[^a-z])(?:usad[oa]s?|segunda mano)(?:[^a-z]|$)/.test(haystack)
}

export function buildUsedComparableQuery(query: SearchCompsQuery): string {
  const domain = SITE_DOMAINS[query.site]
  return `site:${domain} "${productNameOf(query)}" usado`
}

/**
 * Broader query used when the exact (quoted) search returns fewer than 3 comparables.
 * Quoting a long generated title is the main reason Tavily returns nothing.
 */
export function buildFallbackComparableQuery(query: SearchCompsQuery): string {
  const domain = SITE_DOMAINS[query.site]
  return `site:${domain} ${productNameOf(query)} usado`
}

/** Last-resort query: drops the condition term so listings that omit "usado" still match. */
export function buildBroadComparableQuery(query: SearchCompsQuery): string {
  const domain = SITE_DOMAINS[query.site]
  return `site:${domain} ${productNameOf(query)}`
}

/**
 * Search plan, ordered from most to least specific. Real MLA data says the
 * decisive passes are `brand + model + usado` ("acer nitro 5 usado" returns
 * three real used listings) and the bare noun ("enterizo usado" finds the used
 * facet of the clothing category), so those come before dropping the condition.
 * 1. exact quoted title + condition
 * 2. brand + model + condition
 * 3. brand + model + core nouns + condition
 * 4. brand + primary noun + condition (brand storefronts)
 * 5. all name tokens + condition
 * 6. primary noun + condition (weakest used pass)
 * 7. core nouns without condition
 */
export function buildComparableQueries(query: SearchCompsQuery): string[] {
  const domain = SITE_DOMAINS[query.site]
  const brand = query.brand?.trim()
  const model = query.model?.trim()
  const core = corePhraseOf(query)
  const nameTokens = significantTokens({ name: query.name, site: query.site })
  const primary = nameTokens[0]
  const queries = [
    buildUsedComparableQuery(query),
    brand && model ? `site:${domain} ${brand} ${model} usado` : null,
    `site:${domain} ${core} usado`,
    brand && primary ? `site:${domain} ${brand} ${primary} usado` : null,
    nameTokens.length > 0 ? `site:${domain} ${nameTokens.join(' ')} usado` : null,
    primary ? `site:${domain} ${primary} usado` : null,
    `site:${domain} ${core}`,
  ]
  return Array.from(new Set(queries.filter((value): value is string => Boolean(value))))
}

interface TavilyResponse {
  results?: Array<{
    title?: string
    url?: string
    content?: string
  }>
}

interface SerpApiResponse {
  organic_results?: Array<{
    title?: string
    link?: string
    snippet?: string
    rich_snippet?: {
      top?: { detected_extensions?: { price?: number } }
      bottom?: { detected_extensions?: { price?: number } }
    }
  }>
}

function toComp(
  title: string,
  price: number,
  currency: Currency,
  url: string | undefined,
  retrievedAt: string,
  used: boolean,
): PriceComp | null {
  const parsed = PriceCompSchema.safeParse({
    title: (title.trim() || 'Comparable Mercado Libre').slice(0, 200),
    price,
    currency,
    source: 'web',
    ...(url && url.length <= 2048 ? { url } : {}),
    condition: used ? 'used' : 'new',
    retrievedAt,
  })
  return parsed.success ? parsed.data : null
}

function dedupeComps(comps: readonly PriceComp[]): PriceComp[] {
  const seen = new Set<string>()
  const unique: PriceComp[] = []
  for (const comp of comps) {
    const key = comp.url?.trim() || `${comp.title.toLowerCase()}|${comp.price}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(comp)
  }
  return unique
}

/**
 * Searches web results on the country's Mercado Libre domain using Tavily or SerpApi,
 * extracts real prices and keeps only comparables that match the product. It walks the
 * query plan until it has at least 3 relevant comparables, then removes outliers.
 */
export async function searchUsedComparables(
  query: SearchCompsQuery,
  options: SearchCompsOptions,
): Promise<PriceComp[]> {
  const apiKey = options.apiKey.trim()
  if (!apiKey) return []

  const fetchImpl: FetchLike = options.fetchFn ?? fetch
  const currency = currencyForSite(query.site)
  const now = new Date().toISOString()

  const runSearch = async (searchQuery: string): Promise<PriceComp[]> => {
    const rawComps: PriceComp[] = []

    if (options.provider === 'tavily') {
      const response = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          query: searchQuery,
          search_depth: 'basic',
          max_results: 10,
          include_answer: false,
        }),
      })

      if (!response.ok) {
        throw new AiHttpError(
          502,
          'search_provider_error',
          `Tavily respondió con estado ${response.status}.`,
          { provider: 'tavily', status: response.status },
        )
      }

      const payload = (await response.json()) as TavilyResponse
      for (const entry of payload.results ?? []) {
        const title = entry.title ?? ''
        const content = entry.content ?? ''
        const prices = extractPricesFromText(title, currency)
        const fallbackPrices = prices.length > 0 ? prices : extractPricesFromText(content, currency)
        const price = fallbackPrices[0]
        if (price === undefined) continue
        const comp = toComp(
          title,
          price,
          currency,
          entry.url,
          now,
          isUsedResult(title, entry.url ?? '', content),
        )
        if (comp) rawComps.push(comp)
      }
    } else {
      const url = new URL('https://serpapi.com/search.json')
      url.searchParams.set('engine', 'google')
      url.searchParams.set('q', searchQuery)
      url.searchParams.set('api_key', apiKey)
      url.searchParams.set('num', '10')

      const response = await fetchImpl(url.toString(), { method: 'GET' })
      if (!response.ok) {
        throw new AiHttpError(
          502,
          'search_provider_error',
          `SerpApi respondió con estado ${response.status}.`,
          { provider: 'serpapi', status: response.status },
        )
      }

      const payload = (await response.json()) as SerpApiResponse
      for (const entry of payload.organic_results ?? []) {
        const title = entry.title ?? ''
        const snippet = entry.snippet ?? ''
        const richPrice =
          entry.rich_snippet?.top?.detected_extensions?.price ??
          entry.rich_snippet?.bottom?.detected_extensions?.price

        let price: number | undefined
        if (typeof richPrice === 'number' && Number.isFinite(richPrice) && richPrice > 0) {
          price = richPrice
        } else {
          const prices = extractPricesFromText(title, currency)
          const fallbackPrices = prices.length > 0 ? prices : extractPricesFromText(snippet, currency)
          price = fallbackPrices[0]
        }

        if (price === undefined) continue
        const comp = toComp(
          title,
          price,
          currency,
          entry.link,
          now,
          isUsedResult(title, entry.link ?? '', snippet),
        )
        if (comp) rawComps.push(comp)
      }
    }

    return rawComps
  }

  const queries = buildComparableQueries(query)
  const usedCollected: PriceComp[] = []
  const otherCollected: PriceComp[] = []

  for (let pass = 0; pass < queries.length; pass += 1) {
    const searchQuery = queries[pass]!
    let results: PriceComp[]
    try {
      results = await runSearch(searchQuery)
    } catch (error) {
      // A failed broadening pass must not discard comparables the exact query found.
      if (usedCollected.length === 0 && otherCollected.length === 0 && pass === 0) throw error
      continue
    }
    for (const comp of results) {
      if (!isRelevantComparable(comp, query)) continue
      if (comp.condition === 'used') usedCollected.push(comp)
      else otherCollected.push(comp)
    }
    if (filterPriceOutliers(dedupeComps(usedCollected)).length >= 3) break
  }

  // Used listings are the honest anchor for a used item. New prices are only a
  // last resort when the web has no used listing for this product at all.
  const pool = usedCollected.length > 0 ? usedCollected : otherCollected
  return filterPriceOutliers(dedupeComps(pool)).slice(0, 20)
}
