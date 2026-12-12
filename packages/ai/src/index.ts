/**
 * `@solva/ai` — motor de IA de Solva compartido por el server local y el API cloud.
 *
 * Todo es stateless y dependency-injected: visión (LLM), comparables web (Tavily /
 * SerpApi) y tasación pura con las tablas de fees de `@solva/shared`.
 */
export {
  AiHttpError,
  isAiHttpError,
  type AiHttpStatus,
} from './errors.js'

export {
  createChatModel,
  withRetiredModelFallback,
  isRetiredGoogleModelError,
  GOOGLE_FALLBACK_MODEL,
  GOOGLE_FALLBACK_MODELS,
  type AiModelConfig,
} from './model.js'

export {
  SITE_DOMAINS,
  buildComparableQueries,
  buildUsedComparableQuery,
  buildFallbackComparableQuery,
  buildBroadComparableQuery,
  extractPricesFromText,
  extractAnchoredPrice,
  filterPriceOutliers,
  isRelevantComparable,
  isSingleItemUrl,
  isUsedResult,
  searchUsedComparables,
  significantTokens,
  type FetchLike,
  type SearchCompsFn,
  type SearchCompsOptions,
  type SearchCompsQuery,
} from './search.js'

export {
  identifyWithWebDetection,
  visionHintFor,
  type VisionIdentification,
} from './lens.js'

export {
  DEMO_FALLBACK_WARNING,
  DetectedBoundingBoxSchema,
  DetectedObjectSchema,
  VisionDetectionOutputSchema,
  buildVisionPrompt,
  createVisionDetector,
  decodeImageBase64,
  isUsableDetection,
  normalizeDetectedBoundingBox,
  usableDetections,
  type DetectedObject,
  type ObjectDetectorFn,
  type ObjectDetectorInput,
  type ObjectDetectorResult,
  type SupportedImageMime,
  type VisionDetectorConfig,
} from './vision.js'

export {
  PACKAGING_COSTS,
  buildFbWaKit,
  decideComparablePrice,
  evaluateItemWithWebSearch,
  evaluateWithComparables,
  recommendChannel,
  type ComparablePriceDecision,
  type DecideComparablePriceInput,
  type EvaluateWithComparablesInput,
} from './valuation.js'
