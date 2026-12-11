/**
 * Official Mercado Libre category resolution for used items.
 *
 * Design invariants:
 * - MLA, MLM, and MLC never share site-specific numeric category IDs across sites.
 * - Uses ONLY official category endpoints (`GET /sites/{SITE_ID}/categories` and
 *   `GET /categories/{ID}`) with TTL caching — never `/search` or `/domain_discovery/search`.
 * - Bounded beam search (top 2 roots, max depth 5, max 12 `getCategory` calls per resolution)
 *   verifies leaf status, `listing_allowed !== false`, and `used` condition support.
 */
import type { CountrySite, ItemCondition, RoomItem } from '@vendetodo/shared'
import type { MlCategoryDetail, MlCategorySummary, ResolvedCategory } from '../contracts.js'
import type { MlApiClient } from './client.js'
import type { MlOAuth } from './oauth.js'

const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000
const MAX_ROOT_CANDIDATES = 2
const MAX_CHILDREN_PER_LEVEL = 2
const MAX_TREE_DEPTH = 5
const MAX_CATEGORY_FETCHES_PER_RESOLUTION = 12
const MAX_VISITED_PER_RESOLUTION = 24

export interface StaticCategoryRule {
  readonly keywords: readonly string[]
  readonly categoryId: string
}

/**
 * Site-specific static category rules.
 * MLM and MLC intentionally have no MLA numeric IDs; they rely on official
 * category tree traversal when ML is connected and per-site fallbacks otherwise.
 */
export const USED_CATEGORY_RULES_BY_SITE: Record<CountrySite, readonly StaticCategoryRule[]> = {
  MLA: [
    {
      keywords: ['monitor', 'pantalla', 'display'],
      categoryId: 'MLA14407',
    },
    {
      keywords: ['console', 'consola', 'playstation', 'ps4', 'ps5', 'xbox', 'nintendo', 'switch'],
      categoryId: 'MLA438566',
    },
    {
      keywords: ['chair', 'silla', 'sillon', 'sofa', 'butaca', 'poltrona'],
      categoryId: 'MLA436380',
    },
    {
      keywords: ['bike', 'bicicleta', 'bici', 'mountain bike', 'rodado'],
      categoryId: 'MLA6143',
    },
    {
      keywords: ['headphones', 'auricular', 'auriculares', 'audifono', 'audifonos', 'airpods', 'headset'],
      categoryId: 'MLA3697',
    },
    {
      keywords: ['coffee maker', 'cafetera', 'espresso', 'nespresso', 'dolce gusto'],
      categoryId: 'MLA4340',
    },
  ],
  MLM: [],
  MLC: [],
}

/** Per-site "Otros" fallback categories (distinct IDs per country site). */
export const FALLBACK_CATEGORY_IDS: Record<CountrySite, string> = {
  MLA: 'MLA3530',
  MLM: 'MLM1953',
  MLC: 'MLC1953',
}

/** EN→ES and domain-parent synonyms to match official ML category names in Spanish. */
const TOKEN_SYNONYMS: Record<string, readonly string[]> = {
  chair: ['silla', 'sillon', 'mueble', 'hogar'],
  sofa: ['sillon', 'sofa', 'mueble', 'hogar'],
  couch: ['sillon', 'sofa', 'mueble', 'hogar'],
  monitor: ['monitor', 'computacion', 'pantalla'],
  display: ['monitor', 'pantalla', 'computacion'],
  screen: ['pantalla', 'monitor', 'computacion'],
  bike: ['bicicleta', 'ciclismo', 'deportes'],
  bicycle: ['bicicleta', 'ciclismo', 'deportes'],
  lamp: ['lampara', 'iluminacion', 'hogar'],
  desk: ['escritorio', 'mueble', 'hogar'],
  table: ['mesa', 'mueble', 'hogar'],
  camera: ['camara', 'fotografia'],
  guitar: ['guitarra', 'instrumento', 'musica'],
  book: ['libro', 'libros'],
  watch: ['reloj', 'relojes', 'joyas'],
  phone: ['celular', 'telefono', 'celulares'],
  smartphone: ['celular', 'telefono', 'celulares'],
  tablet: ['tablet', 'computacion'],
  keyboard: ['teclado', 'computacion'],
  speaker: ['parlante', 'audio', 'electronica'],
  speakers: ['parlante', 'audio', 'electronica'],
  headphones: ['auriculares', 'audio', 'electronica'],
  microwave: ['microondas', 'electrodomestico', 'electrodomesticos'],
  coffee: ['cafetera', 'electrodomestico', 'electrodomesticos'],
  console: ['consola', 'consolas', 'videojuegos'],
  // Spanish item tokens -> ML root/parent category terms
  silla: ['mueble', 'muebles', 'hogar'],
  sillon: ['mueble', 'muebles', 'hogar'],
  escritorio: ['mueble', 'muebles', 'hogar'],
  mesa: ['mueble', 'muebles', 'hogar'],
  lampara: ['iluminacion', 'hogar'],
  bicicleta: ['ciclismo', 'deportes'],
  bici: ['bicicleta', 'ciclismo', 'deportes'],
  guitarra: ['instrumento', 'instrumentos', 'musicales'],
  camara: ['fotografia', 'camaras'],
  microondas: ['electrodomestico', 'electrodomesticos'],
  cafetera: ['electrodomestico', 'electrodomesticos'],
  teclado: ['computacion', 'perifericos'],
  parlante: ['audio', 'electronica'],
  auricular: ['audio', 'electronica'],
  auriculares: ['audio', 'electronica'],
  celular: ['telefono', 'celulares', 'telefonos'],
  telefono: ['celular', 'celulares', 'telefonos'],
  reloj: ['relojes', 'joyas'],
  libro: ['libros', 'revistas'],
  consola: ['consolas', 'videojuegos'],
}

const STOPWORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'en',
  'con',
  'sin',
  'por',
  'para',
  'un',
  'una',
  'unos',
  'unas',
  'y',
  'o',
  'a',
  'al',
  'usado',
  'usada',
  'nuevo',
  'nueva',
  'estado',
  'buen',
  'excelente',
  'muy',
  'the',
  'and',
  'for',
  'with',
  'used',
  'new',
])

export type CategoryItemInput = Pick<RoomItem, 'name' | 'description' | 'brand' | 'model'>
export type CategoryItemWithCondition = Pick<
  RoomItem,
  'name' | 'description' | 'brand' | 'model' | 'condition'
>

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

interface SearchBudget {
  fetchesRemaining: number
  visited: Set<string>
}

interface ScoredCandidate {
  summary: MlCategorySummary
  score: number
}

interface FrontierNode {
  detail: MlCategoryDetail
  pathScore: number
  depth: number
}

interface ScoredLeaf {
  detail: MlCategoryDetail
  score: number
}

export interface MlCategoryResolverDeps {
  client: MlApiClient
  oauth: MlOAuth
  cacheTtlMs?: number
  now?: () => number
}

function findStaticRuleCategoryId(item: CategoryItemInput, siteId: CountrySite): string | undefined {
  const rules = USED_CATEGORY_RULES_BY_SITE[siteId]
  const primaryHaystack = normalizeText(
    [item.name, item.brand ?? '', item.model ?? ''].join(' '),
  )
  for (const rule of rules) {
    if (rule.keywords.some((kw) => primaryHaystack.includes(kw))) {
      return rule.categoryId
    }
  }
  const descriptionHaystack = normalizeText(item.description ?? '')
  if (descriptionHaystack) {
    for (const rule of rules) {
      if (rule.keywords.some((kw) => descriptionHaystack.includes(kw))) {
        return rule.categoryId
      }
    }
  }
  return undefined
}

/**
 * Synchronous rule + per-site fallback resolver (safe offline).
 * Never shares MLA numeric category IDs with MLM or MLC.
 */
export function resolveUsedCategoryId(item: CategoryItemInput, siteId: CountrySite): string {
  return findStaticRuleCategoryId(item, siteId) ?? FALLBACK_CATEGORY_IDS[siteId]
}

export class MlCategoryResolver {
  private readonly client: MlApiClient
  private readonly oauth: MlOAuth
  private readonly cacheTtlMs: number
  private readonly now: () => number
  private readonly siteCategoriesCache = new Map<CountrySite, CacheEntry<MlCategorySummary[]>>()
  private readonly categoryDetailCache = new Map<string, CacheEntry<MlCategoryDetail>>()

  constructor(deps: MlCategoryResolverDeps) {
    this.client = deps.client
    this.oauth = deps.oauth
    this.cacheTtlMs = deps.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
    this.now = deps.now ?? (() => Date.now())
  }

  clearCache(): void {
    this.siteCategoriesCache.clear()
    this.categoryDetailCache.clear()
  }

  async resolveCategory(
    item: CategoryItemWithCondition,
    siteId: CountrySite,
    explicitCategoryId?: string,
  ): Promise<ResolvedCategory> {
    const condition: ItemCondition = item.condition ?? 'used'
    const query = buildQueryTokens(item)
    const connected = this.oauth.isConnected()
    const budget: SearchBudget = {
      fetchesRemaining: MAX_CATEGORY_FETCHES_PER_RESOLUTION,
      visited: new Set<string>(),
    }

    // 1. Explicit caller category ID
    const trimmedExplicit = explicitCategoryId?.trim()
    if (trimmedExplicit) {
      if (!connected) {
        return { categoryId: trimmedExplicit, source: 'explicit' }
      }
      const detail = await this.fetchCategorySafe(trimmedExplicit, budget)
      if (!detail) {
        return { categoryId: trimmedExplicit, source: 'explicit' }
      }
      if ((detail.children_categories?.length ?? 0) > 0) {
        const leaf = await this.descendToValidLeaf(detail, condition, query, budget, true)
        if (leaf) {
          return {
            categoryId: leaf.id,
            categoryName: leaf.name,
            source: 'explicit',
            detail: leaf,
          }
        }
      }
      return {
        categoryId: detail.id,
        categoryName: detail.name,
        source: 'explicit',
        detail,
      }
    }

    // 2. Site-specific static rule (verified against ML when connected)
    const staticId = findStaticRuleCategoryId(item, siteId)
    if (staticId) {
      if (!connected) {
        return { categoryId: staticId, source: 'static-rule' }
      }
      const detail = await this.fetchCategorySafe(staticId, budget)
      if (!detail) {
        return { categoryId: staticId, source: 'static-rule' }
      }
      if (isValidLeafCategory(detail, condition)) {
        return {
          categoryId: detail.id,
          categoryName: detail.name,
          source: 'static-rule',
          detail,
        }
      }
      if ((detail.children_categories?.length ?? 0) > 0) {
        const leaf = await this.descendToValidLeaf(detail, condition, query, budget, true)
        if (leaf) {
          return {
            categoryId: leaf.id,
            categoryName: leaf.name,
            source: 'static-rule',
            detail: leaf,
          }
        }
      }
      // Static rule points to an invalid/disallowed category -> fall through to tree walk.
    }

    // 3. Official ML category tree traversal (bounded beam search)
    if (connected) {
      const leaf = await this.walkOfficialCategoryTree(siteId, condition, query, budget)
      if (leaf) {
        return {
          categoryId: leaf.id,
          categoryName: leaf.name,
          source: 'category-tree',
          detail: leaf,
        }
      }
    }

    // 4. Per-site fallback ("Otros")
    return {
      categoryId: FALLBACK_CATEGORY_IDS[siteId],
      source: 'fallback',
    }
  }

  private async walkOfficialCategoryTree(
    siteId: CountrySite,
    condition: ItemCondition,
    query: QueryTokens,
    budget: SearchBudget,
  ): Promise<MlCategoryDetail | null> {
    let roots: MlCategorySummary[]
    try {
      roots = await this.getSiteCategoriesCached(siteId)
    } catch {
      return null
    }
    if (roots.length === 0) return null

    const rankedRoots = rankCategories(roots, query)
      .filter((entry) => entry.score > 0)
      .slice(0, MAX_ROOT_CANDIDATES)

    if (rankedRoots.length === 0) {
      return null
    }

    const frontier: FrontierNode[] = []
    let bestLeaf: ScoredLeaf | null = null

    for (const candidate of rankedRoots) {
      const detail = await this.fetchCategorySafe(candidate.summary.id, budget)
      if (!detail) continue

      const nodeScore = candidate.score
      if (isValidLeafCategory(detail, condition)) {
        bestLeaf = pickBetterLeaf(bestLeaf, { detail, score: nodeScore })
      } else if ((detail.children_categories?.length ?? 0) > 0) {
        frontier.push({ detail, pathScore: nodeScore, depth: 1 })
      }
    }

    const descended = await this.runBeamSearch(frontier, condition, query, budget, false, bestLeaf)
    return descended?.detail ?? null
  }

  private async descendToValidLeaf(
    startNode: MlCategoryDetail,
    condition: ItemCondition,
    query: QueryTokens,
    budget: SearchBudget,
    allowZeroScoreChildren: boolean,
  ): Promise<MlCategoryDetail | null> {
    const startScore = scoreCategoryName(startNode.name, query)
    const frontier: FrontierNode[] = [{ detail: startNode, pathScore: startScore, depth: 1 }]
    const found = await this.runBeamSearch(
      frontier,
      condition,
      query,
      budget,
      allowZeroScoreChildren,
      null,
    )
    return found?.detail ?? null
  }

  private async runBeamSearch(
    initialFrontier: FrontierNode[],
    condition: ItemCondition,
    query: QueryTokens,
    budget: SearchBudget,
    allowZeroScoreChildren: boolean,
    initialBestLeaf: ScoredLeaf | null,
  ): Promise<ScoredLeaf | null> {
    let frontier = initialFrontier
    let bestLeaf = initialBestLeaf

    while (frontier.length > 0 && budget.visited.size < MAX_VISITED_PER_RESOLUTION) {
      const nextCandidates: Array<{
        summary: MlCategorySummary
        childScore: number
        combinedScore: number
        depth: number
      }> = []

      for (const node of frontier) {
        if (node.depth >= MAX_TREE_DEPTH) continue
        const children = node.detail.children_categories ?? []
        if (children.length === 0) continue

        const ranked = rankCategories(children, query)
        const matching = ranked.filter((c) => c.score > 0)
        const pool =
          matching.length > 0
            ? matching
            : allowZeroScoreChildren
              ? ranked
              : ranked.slice(0, MAX_CHILDREN_PER_LEVEL)

        for (const candidate of pool) {
          if (budget.visited.has(candidate.summary.id)) continue
          nextCandidates.push({
            summary: candidate.summary,
            childScore: candidate.score,
            combinedScore: node.pathScore + candidate.score,
            depth: node.depth + 1,
          })
        }
      }

      if (nextCandidates.length === 0) break

      nextCandidates.sort((a, b) => b.combinedScore - a.combinedScore || b.childScore - a.childScore)

      const nextFrontier: FrontierNode[] = []
      let validLeavesAtLevel = 0

      for (const candidate of nextCandidates) {
        if (nextFrontier.length >= MAX_CHILDREN_PER_LEVEL && validLeavesAtLevel >= 1) {
          break
        }
        if (budget.visited.size >= MAX_VISITED_PER_RESOLUTION) break

        const detail = await this.fetchCategorySafe(candidate.summary.id, budget)
        if (!detail) {
          if (budget.fetchesRemaining <= 0) break
          continue
        }

        const isLeaf = (detail.children_categories?.length ?? 0) === 0
        if (isLeaf) {
          if (isValidLeafCategory(detail, condition)) {
            const leafBonus = candidate.childScore > 0 ? candidate.childScore * 0.5 : 0
            bestLeaf = pickBetterLeaf(bestLeaf, {
              detail,
              score: candidate.combinedScore + leafBonus,
            })
            validLeavesAtLevel += 1
          }
          // Invalid leaf (listing_allowed: false or condition mismatch) -> skip and continue checking siblings.
          continue
        }

        if (candidate.depth < MAX_TREE_DEPTH && nextFrontier.length < MAX_CHILDREN_PER_LEVEL) {
          nextFrontier.push({
            detail,
            pathScore: candidate.combinedScore,
            depth: candidate.depth,
          })
        }
      }

      frontier = nextFrontier
    }

    return bestLeaf
  }

  private async getSiteCategoriesCached(siteId: CountrySite): Promise<MlCategorySummary[]> {
    const nowMs = this.now()
    const cached = this.siteCategoriesCache.get(siteId)
    if (cached && cached.expiresAt > nowMs) {
      return cached.value
    }

    const categories = await this.client.getSiteCategories(siteId)
    this.siteCategoriesCache.set(siteId, {
      value: categories,
      expiresAt: nowMs + this.cacheTtlMs,
    })
    return categories
  }

  private async fetchCategorySafe(
    categoryId: string,
    budget: SearchBudget,
  ): Promise<MlCategoryDetail | null> {
    if (budget.visited.has(categoryId)) return null
    budget.visited.add(categoryId)

    const nowMs = this.now()
    const cached = this.categoryDetailCache.get(categoryId)
    if (cached && cached.expiresAt > nowMs) {
      return cached.value
    }

    if (budget.fetchesRemaining <= 0) {
      return null
    }
    budget.fetchesRemaining -= 1

    try {
      const detail = await this.client.getCategory(categoryId)
      this.categoryDetailCache.set(categoryId, {
        value: detail,
        expiresAt: nowMs + this.cacheTtlMs,
      })
      return detail
    } catch {
      return null
    }
  }
}

export function isValidLeafCategory(detail: MlCategoryDetail, condition: ItemCondition): boolean {
  if ((detail.children_categories?.length ?? 0) > 0) return false
  if (detail.settings?.listing_allowed === false) return false

  const allowedConditions = detail.settings?.item_conditions
  if (allowedConditions && allowedConditions.length > 0) {
    if (condition === 'used') {
      return allowedConditions.includes('used') || allowedConditions.includes('not_specified')
    }
    return allowedConditions.includes(condition) || allowedConditions.includes('not_specified')
  }

  return true
}

interface QueryTokens {
  primary: Set<string>
  expanded: Set<string>
}

function buildQueryTokens(item: CategoryItemInput): QueryTokens {
  const combined = [item.name, item.description ?? '', item.brand ?? '', item.model ?? ''].join(' ')
  const rawTokens = tokenize(combined)

  const primary = new Set<string>()
  const expanded = new Set<string>()

  for (const token of rawTokens) {
    if (token.length < 2 || STOPWORDS.has(token)) continue
    primary.add(token)

    const singular = stemSingular(token)
    if (singular !== token && singular.length >= 2) {
      expanded.add(singular)
    }

    const directSynonyms = TOKEN_SYNONYMS[token] ?? TOKEN_SYNONYMS[singular]
    if (directSynonyms) {
      for (const syn of directSynonyms) {
        if (!primary.has(syn)) expanded.add(syn)
      }
    }
  }

  return { primary, expanded }
}

function rankCategories(
  categories: readonly MlCategorySummary[],
  query: QueryTokens,
): ScoredCandidate[] {
  return categories
    .map((summary) => ({
      summary,
      score: scoreCategoryName(summary.name, query),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      const aOther = isGenericOtherName(a.summary.name) ? 1 : 0
      const bOther = isGenericOtherName(b.summary.name) ? 1 : 0
      return aOther - bOther
    })
}

function scoreCategoryName(name: string, query: QueryTokens): number {
  const catTokens = tokenize(name).filter((t) => t.length >= 2 && !STOPWORDS.has(t))
  if (catTokens.length === 0) return 0

  let score = 0
  const matched = new Set<string>()

  for (const catToken of catTokens) {
    const catStem = stemSingular(catToken)

    if (query.primary.has(catToken) || query.primary.has(catStem)) {
      if (!matched.has(catToken)) {
        score += 6
        matched.add(catToken)
      }
      continue
    }

    if (query.expanded.has(catToken) || query.expanded.has(catStem)) {
      if (!matched.has(catToken)) {
        score += 3
        matched.add(catToken)
      }
      continue
    }

    let partialAdded = false
    for (const qToken of query.primary) {
      if (isPrefixMatch(catToken, qToken)) {
        score += 4
        partialAdded = true
        break
      }
    }
    if (partialAdded) continue

    for (const synToken of query.expanded) {
      if (isPrefixMatch(catToken, synToken)) {
        score += 2
        break
      }
    }
  }

  if (score > 0 && isGenericOtherName(name)) {
    score = Math.max(0.5, score - 1)
  }

  return score
}

function isPrefixMatch(a: string, b: string): boolean {
  if (a.length < 4 || b.length < 4) return false
  const minLen = Math.min(a.length, b.length)
  const prefixLen = Math.min(minLen, 5)
  return a.startsWith(b.slice(0, prefixLen)) || b.startsWith(a.slice(0, prefixLen))
}

function isGenericOtherName(name: string): boolean {
  const normalized = normalizeText(name)
  return normalized === 'otros' || normalized === 'otras' || normalized.startsWith('otras ') || normalized.startsWith('otros ')
}

function pickBetterLeaf(current: ScoredLeaf | null, candidate: ScoredLeaf): ScoredLeaf {
  if (!current) return candidate
  return candidate.score > current.score ? candidate : current
}

function stemSingular(token: string): string {
  if (token.length > 4 && token.endsWith('es')) {
    return token.slice(0, -2)
  }
  if (token.length > 3 && token.endsWith('s')) {
    return token.slice(0, -1)
  }
  return token
}

function tokenize(text: string): string[] {
  const normalized = normalizeText(text)
  return normalized ? normalized.split(' ').filter(Boolean) : []
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}
