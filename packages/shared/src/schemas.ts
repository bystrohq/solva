/**
 * Solva — Contrato compartido v1
 * Schemas Zod. Fuente de verdad de todas las formas que cruzan procesos.
 *
 * Reglas de evolución (ver docs/CONTRACT.md):
 *  - Un campo nuevo es OPCIONAL. Nunca cambies el tipo de uno existente.
 *  - Borrar o renombrar = v2. Va con label `contract-change` y PR de ambos lados.
 */
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Primitivos
// ---------------------------------------------------------------------------

/** ISO 8601 con offset o `Z`. Ej: `2026-12-10T18:04:00.000Z`. */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true })

/** Identificador opaco de fila (UUID, nanoid o slug interno). */
export const IdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._:-]+$/, 'id: sólo letras, números y . _ : -')

/** Identificador de publicación en Mercado Libre. Ej: `MLA1234567890`. */
export const MlItemIdSchema = z
  .string()
  .min(6)
  .max(32)
  .regex(/^ML[A-Z]\d{6,}$/, 'mlItemId: formato MLA1234567890')

export const CountrySiteSchema = z.enum(['MLA', 'MLM', 'MLC'])
export type CountrySite = z.infer<typeof CountrySiteSchema>

export const CurrencySchema = z.enum(['ARS', 'MXN', 'CLP'])
export type Currency = z.infer<typeof CurrencySchema>

export const ChannelSchema = z.enum(['ml', 'fb', 'wa'])
export type Channel = z.infer<typeof ChannelSchema>

export const ItemConditionSchema = z.enum(['new', 'used'])
export type ItemCondition = z.infer<typeof ItemConditionSchema>

/**
 * Estados del ciclo de vida de un ítem. La máquina de estados vive en
 * docs/CONTRACT.md y sólo el servidor la aplica.
 */
export const ItemStatusSchema = z.enum([
  'draft', // cargado, sin tasar
  'scanning', // el agente está identificando
  'evaluated', // tasado, listo para publicar
  'publishing', // POST /items en curso
  'published', // activo en ML
  'paused', // pausado en ML
  'sold', // vendido
  'delisted', // cerrado / dado de baja
  'error', // requiere intervención humana
])
export type ItemStatus = z.infer<typeof ItemStatusSchema>

/** Estados desde los que se puede publicar o re-publicar. */
export const PUBLISHABLE_STATUSES: readonly ItemStatus[] = [
  'draft',
  'evaluated',
  'paused',
  'delisted',
  'error',
]

// ---------------------------------------------------------------------------
// Visión / escaneo de habitación
// ---------------------------------------------------------------------------

/**
 * Caja normalizada sobre la imagen del cuarto. `x,y,w,h` en 0..1.
 * Invariante: x + w <= 1 y y + h <= 1 (no se valida en el schema para no
 * romper parseos parciales; usar `isBoundingBoxInsideFrame`).
 */
export const BoundingBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
  label: z.string().max(80).optional(),
  confidence: z.number().min(0).max(1).optional(),
})
export type BoundingBox = z.infer<typeof BoundingBoxSchema>

export function isBoundingBoxInsideFrame(box: BoundingBox, epsilon = 1e-6): boolean {
  return box.x + box.w <= 1 + epsilon && box.y + box.h <= 1 + epsilon
}

export const RoomItemSchema = z.object({
  id: IdSchema,
  roomId: IdSchema,
  name: z.string().min(1).max(160),
  description: z.string().max(4000).optional(),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  condition: ItemConditionSchema.default('used'),
  quantity: z.number().int().min(1).max(999).default(1),
  status: ItemStatusSchema.default('draft'),
  bbox: BoundingBoxSchema.optional(),
  /** URL absoluta servida por nuestro server, o data URL. Nunca un path local. */
  imageUrl: z.string().max(2048).optional(),
  notes: z.string().max(2000).optional(),
  mlItemId: MlItemIdSchema.optional(),
  /** Permalink público de Mercado Libre (`https://articulo.mercadolibre.com.ar/MLA-...`). */
  mlPermalink: z.string().max(2048).optional(),
  /** Último precio de lista, en la moneda del sitio. */
  price: z.number().nonnegative().optional(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
})
export type RoomItem = z.infer<typeof RoomItemSchema>

export const RoomScanResultSchema = z.object({
  roomId: IdSchema,
  capturedAt: IsoDateTimeSchema,
  sourceImageUrl: z.string().max(2048).optional(),
  items: z.array(RoomItemSchema).max(100),
  warnings: z.array(z.string().max(300)).max(20).default([]),
})
export type RoomScanResult = z.infer<typeof RoomScanResultSchema>

// ---------------------------------------------------------------------------
// Tasación
// ---------------------------------------------------------------------------

export const FeeKindSchema = z.enum([
  'commission',
  'fixed',
  'shipping',
  'installments',
  'tax',
  'other',
])
export type FeeKind = z.infer<typeof FeeKindSchema>

/** Una línea de costo. `amount` es absoluto y positivo (resta del neto). */
export const FeeLineSchema = z.object({
  id: z.string().max(60),
  label: z.string().max(80),
  kind: FeeKindSchema,
  channel: ChannelSchema,
  amount: z.number().nonnegative(),
  currency: CurrencySchema,
})
export type FeeLine = z.infer<typeof FeeLineSchema>

export const NetBreakdownSchema = z.object({
  channel: ChannelSchema,
  currency: CurrencySchema,
  listPrice: z.number().nonnegative(),
  /** Costo de adquisición del ítem (0 si es consigna sin costo). */
  costBasis: z.number().nonnegative().optional(),
  fees: z.array(FeeLineSchema).max(40),
  totalFees: z.number().nonnegative(),
  netPerUnit: z.number(),
  /** (neto - costo) / precio. Ausente si no hay costBasis. */
  marginPct: z.number().optional(),
  breakEvenPrice: z.number().nonnegative(),
  recommendedPrice: z.number().nonnegative(),
  notes: z.string().max(500).optional(),
})
export type NetBreakdown = z.infer<typeof NetBreakdownSchema>

export const PriceCompSchema = z.object({
  title: z.string().max(200),
  price: z.number().nonnegative(),
  currency: CurrencySchema,
  source: z.enum(['ml', 'web', 'manual']),
  url: z.string().max(2048).optional(),
  condition: ItemConditionSchema.optional(),
  retrievedAt: IsoDateTimeSchema,
})
export type PriceComp = z.infer<typeof PriceCompSchema>

export const RecommendedChannelSchema = z.enum(['mercadolibre', 'fb_whatsapp'])
export type RecommendedChannel = z.infer<typeof RecommendedChannelSchema>

export const DirectKitSchema = z.object({
  title: z.string().max(160),
  body: z.string().max(2000),
  price: z.number().nonnegative(),
  currency: CurrencySchema,
})
export type DirectKit = z.infer<typeof DirectKitSchema>

export const EvaluationResultSchema = z.object({
  itemId: IdSchema,
  currency: CurrencySchema,
  suggestedPrice: z.number().nonnegative(),
  priceRange: z.object({
    low: z.number().nonnegative(),
    high: z.number().nonnegative(),
  }),
  comparableCount: z.number().int().min(0).max(100),
  comps: z.array(PriceCompSchema).max(20).default([]),
  net: NetBreakdownSchema,
  /** Optional additive fields for channel comparison and direct-sale kit. */
  directNet: NetBreakdownSchema.optional(),
  recommendedChannel: RecommendedChannelSchema.optional(),
  packagingCost: z.number().nonnegative().optional(),
  fbWaKit: DirectKitSchema.optional(),
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(1200),
  source: z.enum(['ml-comps', 'web-search', 'manual', 'model']),
  createdAt: IsoDateTimeSchema,
})
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>

// ---------------------------------------------------------------------------
// Preguntas y negociación
// ---------------------------------------------------------------------------

export const QuestionStatusSchema = z.enum([
  'pending', // esperando borrador
  'drafted', // borrador listo, esperando aprobación humana
  'answered', // enviada a ML
  'blocked', // el filtro anti-ban la trabó
  'expired', // ML la cerró
])
export type QuestionStatus = z.infer<typeof QuestionStatusSchema>

/** Motivos por los que se bloquea una respuesta (regla anti-ban de ML). */
export const BlockReasonSchema = z.enum([
  'phone',
  'whatsapp',
  'email',
  'url',
  'social',
  'other_contact',
])
export type BlockReason = z.infer<typeof BlockReasonSchema>

export const BuyerQuestionSchema = z.object({
  id: IdSchema,
  itemId: IdSchema,
  mlQuestionId: z.string().max(64).optional(),
  text: z.string().min(1).max(2000),
  asker: z.string().max(80).optional(),
  status: QuestionStatusSchema.default('pending'),
  receivedAt: IsoDateTimeSchema,
  /** Borrador generado por el agente, nunca enviado sin aprobación. */
  draft: z.string().max(2000).optional(),
  answer: z.string().max(2000).optional(),
  answeredAt: IsoDateTimeSchema.optional(),
  blockReasons: z.array(BlockReasonSchema).max(6).default([]),
})
export type BuyerQuestion = z.infer<typeof BuyerQuestionSchema>

export const NegotiationToneSchema = z.enum(['friendly', 'firm', 'neutral'])
export type NegotiationTone = z.infer<typeof NegotiationToneSchema>

export const NegotiationPolicySchema = z
  .object({
    /** null = política global, no por ítem. */
    itemId: IdSchema.nullable().default(null),
    floorPrice: z.number().nonnegative(),
    targetPrice: z.number().nonnegative(),
    maxAutoDiscountPct: z.number().min(0).max(80).default(15),
    minMarginPct: z.number().min(0).max(90).default(20),
    autoReply: z.boolean().default(false),
    tone: NegotiationToneSchema.default('friendly'),
    /** Términos que el agente nunca debe escribir (marcas, promesas, etc.). */
    blockedTerms: z.array(z.string().max(40)).max(50).default([]),
    updatedAt: IsoDateTimeSchema,
  })
  .refine((p) => p.floorPrice <= p.targetPrice, {
    message: 'floorPrice no puede ser mayor que targetPrice',
    path: ['floorPrice'],
  })
export type NegotiationPolicy = z.infer<typeof NegotiationPolicySchema>

// ---------------------------------------------------------------------------
// Estado de la conexión con Mercado Libre
// ---------------------------------------------------------------------------

export const MlTokenHealthSchema = z.enum(['ok', 'expiring', 'expired', 'missing'])
export type MlTokenHealth = z.infer<typeof MlTokenHealthSchema>

export const MlConnectionStatusSchema = z.object({
  connected: z.boolean(),
  siteId: CountrySiteSchema,
  nickname: z.string().max(80).optional(),
  /** Vencimiento del access token (dura 6 h). */
  expiresAt: IsoDateTimeSchema.optional(),
  /** Refresh token: 6 meses, un solo uso. Nunca se expone al panel. */
  scopes: z.array(z.string().max(60)).max(30).default([]),
  tokenHealth: MlTokenHealthSchema.default('missing'),
  lastSyncAt: IsoDateTimeSchema.optional(),
})
export type MlConnectionStatus = z.infer<typeof MlConnectionStatusSchema>

// ---------------------------------------------------------------------------
// Snapshot del panel (`GET /api/state`)
// ---------------------------------------------------------------------------

/** Tasación tal como la dibuja el panel: subconjunto plano de EvaluationResult. */
export const PanelEvaluationViewSchema = z.object({
  itemId: IdSchema,
  listPrice: z.number().nonnegative(),
  suggestedPrice: z.number().nonnegative(),
  netPerUnit: z.number(),
  totalFees: z.number().nonnegative(),
  currency: CurrencySchema,
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(1200),
  comparableCount: z.number().int().min(0).max(100).optional(),
  priceRange: z
    .object({ low: z.number().nonnegative(), high: z.number().nonnegative() })
    .optional(),
  fees: z.array(FeeLineSchema).max(40),
  recommendedChannel: RecommendedChannelSchema.optional(),
  directNet: NetBreakdownSchema.optional(),
  fbWaKit: DirectKitSchema.optional(),
  updatedAt: IsoDateTimeSchema,
})
export type PanelEvaluationView = z.infer<typeof PanelEvaluationViewSchema>

/**
 * Todo lo que el panel necesita para dibujar su primera pantalla.
 * El servidor lo devuelve en `GET /api/state`; el panel también lo guarda en
 * `deska.storage` cuando corre sin red.
 */
export const PanelSnapshotSchema = z.object({
  roomId: IdSchema,
  roomName: z.string().min(1).max(120),
  items: z.array(RoomItemSchema).max(100),
  questions: z.array(BuyerQuestionSchema).max(200),
  activeItemId: IdSchema.nullable(),
  evaluation: PanelEvaluationViewSchema.nullable(),
  policy: NegotiationPolicySchema.nullable(),
  ml: MlConnectionStatusSchema,
  updatedAt: IsoDateTimeSchema,
})
export type PanelSnapshot = z.infer<typeof PanelSnapshotSchema>

// ---------------------------------------------------------------------------
// Envoltura HTTP
// ---------------------------------------------------------------------------

/** Error uniforme de la API. `code` es estable, `message` es para humanos. */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string().max(60),
    message: z.string().max(500),
    details: z.unknown().optional(),
    requestId: z.string().max(64).optional(),
  }),
})
export type ApiError = z.infer<typeof ApiErrorSchema>

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal('solva-server'),
  contract: z.string(),
  uptimeSec: z.number().nonnegative(),
  ml: MlConnectionStatusSchema,
  now: IsoDateTimeSchema,
})
export type HealthResponse = z.infer<typeof HealthResponseSchema>

// ---------------------------------------------------------------------------
// Órdenes, mensajería post-venta y reseñas solo lectura (aditivo v1)
// ---------------------------------------------------------------------------

/** Límite oficial de Mercado Libre para mensajes post-venta (caracteres). */
export const POST_SALE_MAX_LENGTH = 350 as const

export const OrderStatusSchema = z.enum([
  'paid',
  'confirmed',
  'payment_required',
  'payment_in_process',
  'partially_paid',
  'cancelled',
  'other',
])
export type OrderStatus = z.infer<typeof OrderStatusSchema>

export const OrderRecordSchema = z.object({
  orderId: IdSchema,
  packId: IdSchema,
  itemId: IdSchema.optional(),
  mlItemId: MlItemIdSchema.optional(),
  buyerId: z.string().max(64).optional(),
  buyerNickname: z.string().max(80).optional(),
  sellerId: z.string().max(64).optional(),
  status: OrderStatusSchema.default('paid'),
  totalAmount: z.number().nonnegative().default(0),
  currency: CurrencySchema,
  soldAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
})
export type OrderRecord = z.infer<typeof OrderRecordSchema>

export const PostSaleMessageDirectionSchema = z.enum(['inbound', 'outbound'])
export type PostSaleMessageDirection = z.infer<typeof PostSaleMessageDirectionSchema>

export const PostSaleMessageStatusSchema = z.enum(['received', 'sent', 'blocked'])
export type PostSaleMessageStatus = z.infer<typeof PostSaleMessageStatusSchema>

export const PostSaleMessageSchema = z.object({
  id: IdSchema,
  packId: IdSchema,
  orderId: IdSchema.optional(),
  itemId: IdSchema.optional(),
  mlItemId: MlItemIdSchema.optional(),
  mlMessageId: z.string().max(128).optional(),
  fromUserId: z.string().max(64),
  toUserId: z.string().max(64),
  direction: PostSaleMessageDirectionSchema,
  text: z.string().min(1).max(2000),
  status: PostSaleMessageStatusSchema.default('received'),
  blockReasons: z.array(BlockReasonSchema).max(6).default([]),
  createdAt: IsoDateTimeSchema,
  readAt: IsoDateTimeSchema.optional(),
})
export type PostSaleMessage = z.infer<typeof PostSaleMessageSchema>

export const PostSaleThreadSchema = z.object({
  packId: IdSchema,
  orderId: IdSchema.optional(),
  itemId: IdSchema.optional(),
  mlItemId: MlItemIdSchema.optional(),
  buyerId: z.string().max(64).optional(),
  buyerNickname: z.string().max(80).optional(),
  sellerId: z.string().max(64).optional(),
  unreadCount: z.number().int().nonnegative().default(0),
  lastMessageAt: IsoDateTimeSchema.optional(),
  messages: z.array(PostSaleMessageSchema).max(200),
})
export type PostSaleThread = z.infer<typeof PostSaleThreadSchema>

export const ProductRatingLevelsSchema = z.object({
  oneStar: z.number().int().nonnegative().default(0),
  twoStar: z.number().int().nonnegative().default(0),
  threeStar: z.number().int().nonnegative().default(0),
  fourStar: z.number().int().nonnegative().default(0),
  fiveStar: z.number().int().nonnegative().default(0),
})
export type ProductRatingLevels = z.infer<typeof ProductRatingLevelsSchema>

export const ProductReviewItemSchema = z.object({
  id: z.string().max(64),
  rate: z.number().min(0).max(5),
  title: z.string().max(240).optional(),
  content: z.string().max(4000).default(''),
  dateCreated: IsoDateTimeSchema,
  likes: z.number().int().nonnegative().default(0),
  dislikes: z.number().int().nonnegative().default(0),
  status: z.string().max(40).optional(),
})
export type ProductReviewItem = z.infer<typeof ProductReviewItemSchema>

export const ItemReviewsResponseSchema = z.object({
  itemId: IdSchema,
  mlItemId: MlItemIdSchema,
  ratingAverage: z.number().min(0).max(5).default(0),
  total: z.number().int().nonnegative().default(0),
  ratingLevels: ProductRatingLevelsSchema,
  reviews: z.array(ProductReviewItemSchema).max(100),
  readOnly: z.literal(true),
  fetchedAt: IsoDateTimeSchema,
  source: z.enum(['ml', 'cache', 'disconnected']).optional(),
})
export type ItemReviewsResponse = z.infer<typeof ItemReviewsResponseSchema>
