/**
 * Internal service contracts shared across backend modules (ML, AI, Security, App).
 * Keeping these interfaces here ensures parallel modules compile cleanly and wire together without drift.
 */
import type {
  BlockReason,
  BuyerQuestion,
  Channel,
  CountrySite,
  EvaluationResult,
  ItemCondition,
  ItemReviewsResponse,
  ItemSize,
  MlFeeOverrides,
  NegotiationPolicy,
  PostSaleMessage,
  PostSaleThread,
  RoomItem,
  RoomScanResult,
} from '@solva/shared'

export type FetchLike = typeof fetch

// ---------------------------------------------------------------------------
// Security & Guardrails (Subagent C)
// ---------------------------------------------------------------------------

export type GuardrailViolationKind =
  | BlockReason
  | 'below_floor_price'
  | 'floor_price_leak'
  | 'system_prompt_leak'
  | 'blocked_term'
  | 'message_too_long'

export interface AnswerGuardrailInput {
  answer: string
  policy?: NegotiationPolicy | null
  /** Explicit numeric counteroffer/accepted amount if known. */
  proposedAmount?: number
}

export interface AnswerGuardrailResult {
  allowed: boolean
  contactLeaks: BlockReason[]
  violations: GuardrailViolationKind[]
  reasons: string[]
}

export interface PostSaleGuardrailInput {
  text: string
  policy?: NegotiationPolicy | null
  maxLength?: number
}

export interface PostSaleGuardrailResult {
  allowed: boolean
  contactLeaks: BlockReason[]
  violations: GuardrailViolationKind[]
  reasons: string[]
}

// ---------------------------------------------------------------------------
// AI: Vision, Crops, Valuation & Negotiation (Subagent B)
// ---------------------------------------------------------------------------

export interface ScanRoomRequest {
  roomId?: string
  roomName?: string
  imageBase64: string
  mimeType: string
}

export interface EvaluateItemRequest {
  price?: number
  costBasis?: number
  size?: ItemSize
  channel?: Channel
  condition?: ItemCondition
  packagingCost?: number
  categoryId?: string
  listingTypeId?: string
}

export interface NegotiationDraftResult {
  questionId: string
  draft: string
  detectedOffer?: number
  proposedAmount?: number
  decision: 'accept' | 'counter' | 'decline' | 'answer'
  shouldAutoSend: boolean
  blockedReasons: GuardrailViolationKind[]
  source?: 'llm' | 'deterministic_fallback' | 'deterministic'
  fallbackReason?: string
}

export interface ScanRoomService {
  scanRoom(input: ScanRoomRequest): Promise<RoomScanResult>
}

export interface ValuationService {
  evaluateItem(item: RoomItem, input: EvaluateItemRequest): Promise<EvaluationResult>
}

export interface NegotiationService {
  negotiateQuestion(
    item: RoomItem,
    question: BuyerQuestion,
    policy: NegotiationPolicy | null,
  ): Promise<NegotiationDraftResult>
}

// ---------------------------------------------------------------------------
// Mercado Libre Integration (Subagent A)
// ---------------------------------------------------------------------------

export interface MlCategorySummary {
  id: string
  name: string
}

export interface MlCategorySettings {
  listing_allowed?: boolean
  item_conditions?: string[]
  shipping_modes?: string[]
  shipping_options?: string[]
  buying_modes?: string[]
  max_title_length?: number
}

export interface MlCategoryDetail {
  id: string
  name: string
  children_categories?: MlCategorySummary[]
  settings?: MlCategorySettings
  path_from_root?: MlCategorySummary[]
}

export interface ResolvedCategory {
  categoryId: string
  categoryName?: string
  source: 'explicit' | 'static-rule' | 'category-tree' | 'fallback'
  detail?: MlCategoryDetail
}

export type MlCategoryResolverFn = (
  item: Pick<RoomItem, 'name' | 'description' | 'brand' | 'model' | 'condition'>,
  siteId: CountrySite,
  explicitCategoryId?: string,
) => Promise<ResolvedCategory>

export interface MlFeeQuoteInput {
  siteId: CountrySite
  price: number
  categoryId?: string
  item?: Pick<RoomItem, 'name' | 'description' | 'brand' | 'model' | 'condition'>
  condition?: ItemCondition
  listingTypeId?: string
  size?: ItemSize
  freeShipping?: boolean
}

export interface MlFeeQuote {
  source: 'ml-live' | 'fallback-table'
  siteId: CountrySite
  categoryId: string
  listingTypeId: string
  listingTypeName?: string
  requiresPicture: boolean
  shippingMode: 'me2' | 'custom' | 'not_specified'
  localPickUp: boolean
  freeShipping: boolean
  sellerPaysShipping: boolean
  freeShippingThreshold?: number
  overrides: MlFeeOverrides
}

export type MlFeeQuoteProvider = (input: MlFeeQuoteInput) => Promise<MlFeeQuote>

export interface PublishItemRequest {
  price?: number
  categoryId?: string
  pictures?: string[]
  attributes?: Array<{ id: string; value_name?: string; value_id?: string }>
  listingTypeId?: string
  description?: string
  size?: ItemSize
  freeShipping?: boolean
}

export interface DelistItemRequest {
  reason: 'sold_elsewhere' | 'pause' | 'sold' | 'error'
}

export interface LinkMlRequest {
  mlItemId: string
}

export interface MlWebhookPayload {
  _id: string
  resource: string
  user_id: number | string
  topic: string
  application_id?: number | string
  attempts?: number
  sent?: string
  received?: string
}

export interface MlOAuthCallbackResult {
  ok: true
  siteId: CountrySite
  nickname?: string
  expiresAt: string
}

export interface MlIntegrationService {
  isConnected(): boolean
  buildAuthorizationUrl(): { url: string; state: string }
  handleOAuthCallback(code: string, state: string): Promise<MlOAuthCallbackResult>
  publishItem(itemId: string, input: PublishItemRequest): Promise<RoomItem>
  linkMlItem(itemId: string, input: LinkMlRequest): Promise<RoomItem>
  delistItem(itemId: string, input: DelistItemRequest): Promise<RoomItem>
  answerMlQuestion(mlQuestionId: string, text: string): Promise<void>
  isWebhookDuplicate?(eventId: string): boolean
  handleWebhook(payload: MlWebhookPayload): Promise<{ accepted: boolean; duplicate: boolean }>
  pollQuestionsOnce(): Promise<number>
  pollOrdersOnce(): Promise<number>
  pollMessagesOnce(): Promise<number>
  fetchPackMessages(packId: string): Promise<PostSaleThread>
  sendPackMessage(
    packId: string,
    text: string,
    options?: { toUserId?: string },
  ): Promise<PostSaleMessage>
  getItemReviews(
    itemId: string,
    options?: { refresh?: boolean },
  ): Promise<ItemReviewsResponse>
  startPolling(): void
  stopPolling(): void
  getRealFeeQuote?(input: MlFeeQuoteInput): Promise<MlFeeQuote>
}
