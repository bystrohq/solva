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
  ItemSize,
  NegotiationPolicy,
  RoomItem,
  RoomScanResult,
} from '@vendetodo/shared'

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
}

export interface NegotiationDraftResult {
  questionId: string
  draft: string
  detectedOffer?: number
  proposedAmount?: number
  decision: 'accept' | 'counter' | 'decline' | 'answer'
  shouldAutoSend: boolean
  blockedReasons: GuardrailViolationKind[]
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

export interface PublishItemRequest {
  price?: number
  categoryId?: string
  pictures?: string[]
  attributes?: Array<{ id: string; value_name: string }>
  listingTypeId?: string
  description?: string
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
  buildAuthorizationUrl(): { url: string; state: string }
  handleOAuthCallback(code: string, state: string): Promise<MlOAuthCallbackResult>
  publishItem(itemId: string, input: PublishItemRequest): Promise<RoomItem>
  linkMlItem(itemId: string, input: LinkMlRequest): Promise<RoomItem>
  delistItem(itemId: string, input: DelistItemRequest): Promise<RoomItem>
  answerMlQuestion(mlQuestionId: string, text: string): Promise<void>
  handleWebhook(payload: MlWebhookPayload): Promise<{ accepted: boolean; duplicate: boolean }>
  pollQuestionsOnce(): Promise<number>
  startPolling(): void
  stopPolling(): void
}
