/**
 * Web price research for used Mercado Libre comparables.
 *
 * La implementación (plan de queries, parsers de precios, filtro de outliers y de
 * relevancia) vive en `@solva/ai` para que el server local y el API cloud devuelvan
 * exactamente los mismos comparables. Este módulo sólo re-exporta.
 */
export {
  SITE_DOMAINS,
  buildComparableQueries,
  buildUsedComparableQuery,
  buildFallbackComparableQuery,
  buildBroadComparableQuery,
  extractPricesFromText,
  filterPriceOutliers,
  isRelevantComparable,
  searchUsedComparables,
  significantTokens,
  type FetchLike,
  type SearchCompsFn,
  type SearchCompsOptions,
  type SearchCompsQuery,
} from '@solva/ai'
