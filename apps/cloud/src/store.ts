/**
 * Acceso a datos del API cloud.
 *
 * Las consultas de negocio usan el cliente con JWT del usuario (`ctx.db`), así
 * RLS es la última barrera. Los tokens de ML, los states OAuth y los eventos
 * usan el service role porque `authenticated` no tiene grants sobre esas
 * tablas.
 */
import { z } from 'zod'
import {
  BlockReasonSchema,
  BoundingBoxSchema,
  EvaluationResultSchema,
  ItemConditionSchema,
  ItemStatusSchema,
  NegotiationPolicySchema,
  PUBLISHABLE_STATUSES,
  computeNetBreakdown,
  roundPrice,
} from '@solva/shared'
import type {
  BuyerQuestion,
  CountrySite,
  Currency,
  EvaluationResult,
  ItemSize,
  ItemStatus,
  MlConnectionStatus,
  NegotiationPolicy,
  PanelEvaluationView,
  PanelSnapshot,
  RoomItem,
} from '@solva/shared'
import type { AuthContext } from './auth.js'
import type { Env } from './env.js'
import { CloudHttpError } from './lib/errors.js'
import type { CloudSupabaseClient } from './supabase.js'
import type { Database, Json } from './supabase-types.gen.js'

type ItemUpdate = Database['solva']['Tables']['items']['Update']
type QuestionUpdate = Database['solva']['Tables']['questions']['Update']

const ItemRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  room_id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  condition: z.string(),
  quantity: z.number(),
  status: z.string(),
  price: z.union([z.number(), z.string()]).nullable(),
  ml_item_id: z.string().nullable(),
  ml_permalink: z.string().nullable(),
  image_url: z.string().nullable(),
  ml_picture_ids: z.unknown(),
  bbox: z.unknown(),
  notes: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
})

const RoomRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  name: z.string(),
  image_url: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
})

const QuestionRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  item_id: z.string(),
  ml_question_id: z.string().nullable(),
  text: z.string(),
  asker: z.string().nullable(),
  status: z.string(),
  draft: z.string().nullable(),
  answer: z.string().nullable(),
  block_reasons: z.unknown(),
  received_at: z.string(),
  answered_at: z.string().nullable(),
})

const EvaluationRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  item_id: z.string(),
  suggested_price: z.union([z.number(), z.string()]),
  currency: z.string(),
  payload: z.unknown(),
  created_at: z.string(),
})

const PolicyRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  item_id: z.string().nullable(),
  floor_price: z.union([z.number(), z.string()]),
  target_price: z.union([z.number(), z.string()]),
  max_auto_discount_pct: z.union([z.number(), z.string()]),
  min_margin_pct: z.union([z.number(), z.string()]),
  auto_reply: z.boolean(),
  tone: z.string(),
  blocked_terms: z.unknown(),
  updated_at: z.string(),
})

const MlConnectionRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  user_id: z.string().nullable(),
  site_id: z.string(),
  ml_user_id: z.string().nullable(),
  nickname: z.string().nullable(),
  access_token_enc: z.string().nullable(),
  refresh_token_enc: z.string().nullable(),
  expires_at: z.string().nullable(),
  scopes: z.unknown(),
  last_sync_at: z.string().nullable(),
  updated_at: z.string(),
})

const OAuthStateRowSchema = z.object({
  state: z.string(),
  tenant_id: z.string(),
  user_id: z.string(),
  code_verifier: z.string(),
  redirect_uri: z.string(),
  created_at: z.string(),
  expires_at: z.string(),
  used_at: z.string().nullable(),
})

const EventRowSchema = z.object({
  id: z.number(),
  tenant_id: z.string(),
  type: z.string(),
  payload: z.unknown(),
  created_at: z.string(),
})

export type ItemRow = z.infer<typeof ItemRowSchema>
export type RoomRow = z.infer<typeof RoomRowSchema>
export type QuestionRow = z.infer<typeof QuestionRowSchema>
export type EvaluationRow = z.infer<typeof EvaluationRowSchema>
export type PolicyRow = z.infer<typeof PolicyRowSchema>
export type MlConnectionRow = z.infer<typeof MlConnectionRowSchema>
export type OAuthStateRow = z.infer<typeof OAuthStateRowSchema>
export type CloudEventRow = z.infer<typeof EventRowSchema>

export interface SaveConnectionInput {
  tenantId: string
  userId: string
  siteId: CountrySite
  mlUserId?: string
  nickname?: string
  accessTokenEnc: string
  refreshTokenEnc?: string
  expiresAt: string
  scopes: string[]
  lastSyncAt?: string
}

export interface RotatedConnectionInput {
  tenantId: string
  expectedRefreshTokenEnc: string
  accessTokenEnc: string
  refreshTokenEnc: string
  expiresAt: string
  scopes: string[]
}

export interface CreateItemInput {
  roomId?: string
  name: string
  description?: string
  brand?: string
  model?: string
  condition?: 'new' | 'used'
  quantity?: number
  price?: number
  imageUrl?: string
  notes?: string
}

export interface UpdateItemPatch {
  name?: string
  description?: string
  brand?: string
  model?: string
  condition?: 'new' | 'used'
  quantity?: number
  price?: number
  imageUrl?: string
  notes?: string
  status?: ItemStatus
  mlItemId?: string
  mlPermalink?: string
}

export interface UpdateQuestionPatch {
  status?: BuyerQuestion['status']
  draft?: string | null
  answer?: string | null
  answeredAt?: string | null
  blockReasons?: BuyerQuestion['blockReasons']
}

export interface UpsertSyncedItemInput {
  roomId: string
  mlItemId: string
  name: string
  description?: string
  condition: 'new' | 'used'
  quantity: number
  price?: number
  status: ItemStatus
  permalink?: string
  imageUrl?: string
}

export interface UpsertSyncedQuestionInput {
  itemId: string
  mlQuestionId: string
  text: string
  asker?: string
  status: BuyerQuestion['status']
  answer?: string
  receivedAt: string
  answeredAt?: string
}

export interface CloudStorePort {
  getConnection(tenantId: string): Promise<MlConnectionRow | null>
  findActiveConnectionByMlUserId(mlUserId: string): Promise<MlConnectionRow | null>
  saveConnection(input: SaveConnectionInput): Promise<void>
  persistRotatedConnection(input: RotatedConnectionInput): Promise<boolean>
  clearConnection(tenantId: string): Promise<void>
  setTenantSite(tenantId: string, siteId: CountrySite, currency: Currency): Promise<void>
  saveOAuthState(input: {
    state: string
    tenantId: string
    userId: string
    codeVerifier: string
    redirectUri: string
    expiresAt: string
  }): Promise<void>
  consumeOAuthState(state: string): Promise<OAuthStateRow | null>
  markSynced(tenantId: string, syncedAt: string): Promise<void>
}

export interface CloudDataPort extends CloudStorePort {
  getSnapshot(ctx: AuthContext, ml: MlConnectionStatus): Promise<PanelSnapshot>
  listRooms(
    ctx: AuthContext,
  ): Promise<Array<{ id: string; name: string; imageUrl?: string; updatedAt: string }>>
  ensureRoom(ctx: AuthContext): Promise<{ id: string; name: string; updatedAt: string }>
  listItems(ctx: AuthContext): Promise<RoomItem[]>
  getItem(ctx: AuthContext, itemId: string): Promise<RoomItem | null>
  createItem(ctx: AuthContext, input: CreateItemInput): Promise<RoomItem>
  updateItem(ctx: AuthContext, itemId: string, patch: UpdateItemPatch): Promise<RoomItem>
  claimForPublish(
    ctx: AuthContext,
    itemId: string,
  ): Promise<{ item: RoomItem; previousStatus: ItemStatus } | null>
  saveEvaluation(ctx: AuthContext, evaluation: EvaluationResult): Promise<EvaluationResult>
  latestEvaluations(
    ctx: AuthContext,
    itemIds: string[],
  ): Promise<Record<string, PanelEvaluationView>>
  getPolicy(ctx: AuthContext, itemId: string | null): Promise<NegotiationPolicy | null>
  savePolicy(ctx: AuthContext, policy: NegotiationPolicy): Promise<NegotiationPolicy>
  listQuestions(ctx: AuthContext): Promise<BuyerQuestion[]>
  getQuestion(ctx: AuthContext, questionId: string): Promise<BuyerQuestion | null>
  updateQuestion(
    ctx: AuthContext,
    questionId: string,
    patch: UpdateQuestionPatch,
  ): Promise<BuyerQuestion>
  upsertSyncedItem(
    ctx: AuthContext,
    input: UpsertSyncedItemInput,
  ): Promise<{ item: RoomItem; created: boolean }>
  upsertSyncedQuestion(
    ctx: AuthContext,
    input: UpsertSyncedQuestionInput,
  ): Promise<{ created: boolean }>
  emitEvent(tenantId: string, type: string, payload: unknown): Promise<void>
  listEvents(tenantId: string, afterId: number, limit?: number): Promise<CloudEventRow[]>
}

export class CloudStore implements CloudDataPort {
  constructor(
    private readonly admin: CloudSupabaseClient,
    private readonly config: Env,
    private readonly now: () => number = () => Date.now(),
  ) {}

  // --- Snapshot -------------------------------------------------------------

  async getSnapshot(ctx: AuthContext, ml: MlConnectionStatus): Promise<PanelSnapshot> {
    const rooms = await this.listRooms(ctx)
    const room = rooms[0] ?? (await this.ensureRoom(ctx))
    const items = await this.listItems(ctx)
    const questions = await this.listQuestions(ctx)
    const evaluations = await this.latestEvaluations(ctx, items.map((item) => item.id))
    const activeItemId = items[0]?.id ?? null
    const policy = activeItemId ? await this.getPolicy(ctx, activeItemId) : null
    const evaluation = activeItemId ? (evaluations[activeItemId] ?? null) : null

    const latest = [room.updatedAt, ...items.map((item) => item.updatedAt), ...questions.map((q) => q.receivedAt)]
      .filter(Boolean)
      .sort()
      .at(-1)

    return {
      roomId: room.id,
      roomName: room.name,
      items,
      questions,
      activeItemId,
      evaluation,
      policy: policy ?? (await this.getPolicy(ctx, null)),
      ml,
      updatedAt: latest ?? new Date(this.now()).toISOString(),
    }
  }

  async listRooms(ctx: AuthContext): Promise<Array<{ id: string; name: string; imageUrl?: string; updatedAt: string }>> {
    const { data, error } = await ctx.db
      .from('rooms')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .order('created_at', { ascending: true })
      .limit(50)
    if (error) throw dbError('rooms_read_failed', error)
    return (data ?? []).map((row) => {
      const parsed = RoomRowSchema.parse(row)
      return {
        id: parsed.id,
        name: parsed.name,
        ...(parsed.image_url ? { imageUrl: parsed.image_url } : {}),
        updatedAt: iso(parsed.updated_at),
      }
    })
  }

  async ensureRoom(ctx: AuthContext): Promise<{ id: string; name: string; updatedAt: string }> {
    const existing = await this.listRooms(ctx)
    if (existing[0]) return existing[0]

    const { data, error } = await ctx.db
      .from('rooms')
      .insert({
        tenant_id: ctx.tenant.id,
        name: 'Mi cuarto',
        created_by: ctx.user.id,
      })
      .select('*')
      .single()
    if (error) throw dbError('room_create_failed', error)
    const parsed = RoomRowSchema.parse(data)
    return { id: parsed.id, name: parsed.name, updatedAt: iso(parsed.updated_at) }
  }

  async listItems(ctx: AuthContext): Promise<RoomItem[]> {
    const { data, error } = await ctx.db
      .from('items')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .order('created_at', { ascending: true })
      .limit(500)
    if (error) throw dbError('items_read_failed', error)
    return (data ?? []).map((row) => mapItem(ItemRowSchema.parse(row)))
  }

  async getItem(ctx: AuthContext, itemId: string): Promise<RoomItem | null> {
    const { data, error } = await ctx.db
      .from('items')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', itemId)
      .maybeSingle()
    if (error) throw dbError('item_read_failed', error)
    return data ? mapItem(ItemRowSchema.parse(data)) : null
  }

  async getItemRow(ctx: AuthContext, itemId: string): Promise<ItemRow | null> {
    const { data, error } = await ctx.db
      .from('items')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', itemId)
      .maybeSingle()
    if (error) throw dbError('item_read_failed', error)
    return data ? ItemRowSchema.parse(data) : null
  }

  async createItem(ctx: AuthContext, input: CreateItemInput): Promise<RoomItem> {
    const room = input.roomId
      ? { id: input.roomId }
      : { id: (await this.ensureRoom(ctx)).id }

    const { data, error } = await ctx.db
      .from('items')
      .insert({
        tenant_id: ctx.tenant.id,
        room_id: room.id,
        name: input.name,
        description: input.description ?? null,
        brand: input.brand ?? null,
        model: input.model ?? null,
        condition: input.condition ?? 'used',
        quantity: input.quantity ?? 1,
        price: input.price ?? null,
        image_url: input.imageUrl ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single()
    if (error) throw dbError('item_create_failed', error)
    const item = mapItem(ItemRowSchema.parse(data))
    await this.emitEvent(ctx.tenant.id, 'item:updated', { item })
    return item
  }

  async updateItem(ctx: AuthContext, itemId: string, patch: UpdateItemPatch): Promise<RoomItem> {
    const update: ItemUpdate = {}
    if (patch.name !== undefined) update.name = patch.name
    if (patch.description !== undefined) update.description = patch.description
    if (patch.brand !== undefined) update.brand = patch.brand
    if (patch.model !== undefined) update.model = patch.model
    if (patch.condition !== undefined) update.condition = patch.condition
    if (patch.quantity !== undefined) update.quantity = patch.quantity
    if (patch.price !== undefined) update.price = patch.price
    if (patch.imageUrl !== undefined) update.image_url = patch.imageUrl
    if (patch.notes !== undefined) update.notes = patch.notes
    if (patch.status !== undefined) update.status = patch.status
    if (patch.mlItemId !== undefined) update.ml_item_id = patch.mlItemId
    if (patch.mlPermalink !== undefined) update.ml_permalink = patch.mlPermalink

    const { data, error } = await ctx.db
      .from('items')
      .update(update)
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', itemId)
      .select('*')
      .maybeSingle()
    if (error) throw dbError('item_update_failed', error)
    if (!data) throw new CloudHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    const item = mapItem(ItemRowSchema.parse(data))
    await this.emitEvent(ctx.tenant.id, 'item:updated', { item })
    return item
  }

  async claimForPublish(
    ctx: AuthContext,
    itemId: string,
  ): Promise<{ item: RoomItem; previousStatus: ItemStatus } | null> {
    const existing = await this.getItem(ctx, itemId)
    if (!existing) return null
    if (!PUBLISHABLE_STATUSES.includes(existing.status) || existing.mlItemId) {
      return null
    }

    const { data, error } = await ctx.db
      .from('items')
      .update({ status: 'publishing' })
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', itemId)
      .in('status', [...PUBLISHABLE_STATUSES])
      .is('ml_item_id', null)
      .select('*')
      .maybeSingle()
    if (error) throw dbError('item_claim_failed', error)
    if (!data) return null

    const item = mapItem(ItemRowSchema.parse(data))
    await this.emitEvent(ctx.tenant.id, 'item:updated', { item })
    return { item, previousStatus: existing.status }
  }

  async saveEvaluation(
    ctx: AuthContext,
    evaluation: EvaluationResult,
  ): Promise<EvaluationResult> {
    const { error } = await ctx.db.from('evaluations').insert({
      tenant_id: ctx.tenant.id,
      item_id: evaluation.itemId,
      suggested_price: evaluation.suggestedPrice,
      currency: evaluation.currency,
      payload: evaluation,
    })
    if (error) throw dbError('evaluation_save_failed', error)
    return evaluation
  }

  async latestEvaluations(
    ctx: AuthContext,
    itemIds: string[],
  ): Promise<Record<string, PanelEvaluationView>> {
    if (itemIds.length === 0) return {}
    const { data, error } = await ctx.db
      .from('evaluations')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .in('item_id', itemIds)
      .order('created_at', { ascending: false })
      .limit(500)
    if (error) throw dbError('evaluations_read_failed', error)

    const result: Record<string, PanelEvaluationView> = {}
    for (const row of data ?? []) {
      const parsed = EvaluationRowSchema.parse(row)
      if (result[parsed.item_id]) continue
      const evaluation = EvaluationResultSchema.safeParse(parsed.payload)
      if (!evaluation.success) continue
      result[parsed.item_id] = evaluationView(evaluation.data)
    }
    return result
  }

  async getPolicyRow(ctx: AuthContext, itemId: string | null): Promise<PolicyRow | null> {
    let query = ctx.db.from('policies').select('*').eq('tenant_id', ctx.tenant.id)
    query = itemId ? query.eq('item_id', itemId) : query.is('item_id', null)
    const { data, error } = await query.maybeSingle()
    if (error) throw dbError('policy_read_failed', error)
    return data ? PolicyRowSchema.parse(data) : null
  }

  async getPolicy(ctx: AuthContext, itemId: string | null): Promise<NegotiationPolicy | null> {
    const row = await this.getPolicyRow(ctx, itemId)
    return row ? mapPolicy(row) : null
  }

  async savePolicy(ctx: AuthContext, policy: NegotiationPolicy): Promise<NegotiationPolicy> {
    const existing = await this.getPolicyRow(ctx, policy.itemId)
    const payload = {
      tenant_id: ctx.tenant.id,
      item_id: policy.itemId,
      floor_price: policy.floorPrice,
      target_price: policy.targetPrice,
      max_auto_discount_pct: policy.maxAutoDiscountPct,
      min_margin_pct: policy.minMarginPct,
      auto_reply: policy.autoReply,
      tone: policy.tone,
      blocked_terms: policy.blockedTerms,
      updated_at: new Date(this.now()).toISOString(),
    }
    const query = existing
      ? ctx.db.from('policies').update(payload).eq('tenant_id', ctx.tenant.id).eq('id', existing.id)
      : ctx.db.from('policies').insert(payload)
    const { error } = await query
    if (error) throw dbError('policy_save_failed', error)
    return policy
  }

  async listQuestions(ctx: AuthContext): Promise<BuyerQuestion[]> {
    const { data, error } = await ctx.db
      .from('questions')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .order('received_at', { ascending: false })
      .limit(500)
    if (error) throw dbError('questions_read_failed', error)
    return (data ?? []).map((row) => mapQuestion(QuestionRowSchema.parse(row)))
  }

  async getQuestion(ctx: AuthContext, questionId: string): Promise<BuyerQuestion | null> {
    const { data, error } = await ctx.db
      .from('questions')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', questionId)
      .maybeSingle()
    if (error) throw dbError('question_read_failed', error)
    return data ? mapQuestion(QuestionRowSchema.parse(data)) : null
  }

  async updateQuestion(
    ctx: AuthContext,
    questionId: string,
    patch: UpdateQuestionPatch,
  ): Promise<BuyerQuestion> {
    const update: QuestionUpdate = {}
    if (patch.status !== undefined) update.status = patch.status
    if (patch.draft !== undefined) update.draft = patch.draft
    if (patch.answer !== undefined) update.answer = patch.answer
    if (patch.answeredAt !== undefined) update.answered_at = patch.answeredAt
    if (patch.blockReasons !== undefined) update.block_reasons = patch.blockReasons

    const { data, error } = await ctx.db
      .from('questions')
      .update(update)
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', questionId)
      .select('*')
      .maybeSingle()
    if (error) throw dbError('question_update_failed', error)
    if (!data) throw new CloudHttpError(404, 'not_found', `No existe la pregunta ${questionId}.`)
    const question = mapQuestion(QuestionRowSchema.parse(data))
    await this.emitEvent(ctx.tenant.id, 'question:answered', { question })
    return question
  }

  // --- Sync desde Mercado Libre --------------------------------------------

  async upsertSyncedItem(
    ctx: AuthContext,
    input: UpsertSyncedItemInput,
  ): Promise<{ item: RoomItem; created: boolean }> {
    const existing = await this.findItemRowByMlId(ctx, input.mlItemId)
    if (existing) {
      return { item: await this.applySyncedItemUpdate(ctx, existing, input), created: false }
    }

    const { data, error } = await ctx.db
      .from('items')
      .insert({
        tenant_id: ctx.tenant.id,
        room_id: input.roomId,
        name: input.name,
        description: input.description ?? null,
        condition: input.condition,
        quantity: input.quantity,
        price: input.price ?? null,
        status: input.status,
        ml_item_id: input.mlItemId,
        ml_permalink: input.permalink ?? null,
        image_url: input.imageUrl ?? null,
      })
      .select('*')
      .single()
    if (error) {
      // Partial unique index conflicts cannot use ON CONFLICT cleanly across all predicates;
      // retry once with SELECT + UPDATE on unique violation (23505).
      if (error.code === '23505') {
        const conflicted = await this.findItemRowByMlId(ctx, input.mlItemId)
        if (conflicted) {
          return {
            item: await this.applySyncedItemUpdate(ctx, conflicted, input),
            created: false,
          }
        }
      }
      throw dbError('item_create_failed', error)
    }
    return { item: mapItem(ItemRowSchema.parse(data)), created: true }
  }

  private async findItemRowByMlId(ctx: AuthContext, mlItemId: string): Promise<ItemRow | null> {
    const { data, error } = await ctx.db
      .from('items')
      .select('*')
      .eq('tenant_id', ctx.tenant.id)
      .eq('ml_item_id', mlItemId)
      .maybeSingle()
    if (error) throw dbError('item_read_failed', error)
    return data ? ItemRowSchema.parse(data) : null
  }

  private async applySyncedItemUpdate(
    ctx: AuthContext,
    row: ItemRow,
    input: UpsertSyncedItemInput,
  ): Promise<RoomItem> {
    const { data, error } = await ctx.db
      .from('items')
      .update({
        // Preserve locally edited name and description when already populated.
        name: row.name.trim() ? row.name : input.name,
        description: row.description?.trim() ? row.description : (input.description ?? null),
        condition: input.condition,
        quantity: input.quantity,
        price: input.price ?? (row.price === null ? null : Number(row.price)),
        status: input.status,
        ml_item_id: row.ml_item_id ?? input.mlItemId,
        ml_permalink: input.permalink ?? row.ml_permalink,
        image_url: input.imageUrl ?? row.image_url,
      })
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', row.id)
      .select('*')
      .single()
    if (error) throw dbError('item_update_failed', error)
    return mapItem(ItemRowSchema.parse(data))
  }

  async upsertSyncedQuestion(
    ctx: AuthContext,
    input: UpsertSyncedQuestionInput,
  ): Promise<{ created: boolean }> {
    const existing = await this.findQuestionByMlId(ctx, input.mlQuestionId)
    if (existing) {
      await this.applySyncedQuestionUpdate(ctx, existing, input)
      return { created: false }
    }

    const { error } = await ctx.db.from('questions').insert({
      tenant_id: ctx.tenant.id,
      item_id: input.itemId,
      ml_question_id: input.mlQuestionId,
      text: input.text,
      asker: input.asker ?? null,
      status: input.status,
      answer: input.answer ?? null,
      received_at: input.receivedAt,
      answered_at: input.answeredAt ?? null,
    })
    if (error) {
      if (error.code === '23505') {
        const conflicted = await this.findQuestionByMlId(ctx, input.mlQuestionId)
        if (conflicted) {
          await this.applySyncedQuestionUpdate(ctx, conflicted, input)
          return { created: false }
        }
      }
      throw dbError('question_create_failed', error)
    }
    return { created: true }
  }

  private async findQuestionByMlId(
    ctx: AuthContext,
    mlQuestionId: string,
  ): Promise<{ id: string; status: string } | null> {
    const { data, error } = await ctx.db
      .from('questions')
      .select('id, status')
      .eq('tenant_id', ctx.tenant.id)
      .eq('ml_question_id', mlQuestionId)
      .maybeSingle()
    if (error) throw dbError('question_read_failed', error)
    return data ?? null
  }

  private async applySyncedQuestionUpdate(
    ctx: AuthContext,
    existing: { id: string; status: string },
    input: UpsertSyncedQuestionInput,
  ): Promise<void> {
    if (existing.status === input.status || existing.status === 'answered') {
      return
    }
    const { error } = await ctx.db
      .from('questions')
      .update({
        status: input.status,
        ...(input.answer ? { answer: input.answer } : {}),
        ...(input.answeredAt ? { answered_at: input.answeredAt } : {}),
      })
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', existing.id)
    if (error) throw dbError('question_update_failed', error)
  }

  // --- Mercado Libre (service role) ----------------------------------------

  async getConnection(tenantId: string): Promise<MlConnectionRow | null> {
    const { data, error } = await this.admin
      .from('ml_connections')
      .select('*')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error) throw dbError('ml_connection_read_failed', error)
    return data ? MlConnectionRowSchema.parse(data) : null
  }

  async findActiveConnectionByMlUserId(mlUserId: string): Promise<MlConnectionRow | null> {
    const { data, error } = await this.admin
      .from('ml_connections')
      .select('*')
      .eq('ml_user_id', mlUserId)
      .not('access_token_enc', 'is', null)
      .limit(1)
      .maybeSingle()
    if (error) throw dbError('ml_connection_read_failed', error)
    return data ? MlConnectionRowSchema.parse(data) : null
  }

  async saveConnection(input: SaveConnectionInput): Promise<void> {
    if (input.mlUserId) {
      const existing = await this.findActiveConnectionByMlUserId(input.mlUserId)
      if (existing && existing.tenant_id !== input.tenantId) {
        throw new CloudHttpError(
          409,
          'ml_account_in_use',
          'Esa cuenta de Mercado Libre ya está conectada a otro espacio de Solva.',
        )
      }
    }

    const { error } = await this.admin.from('ml_connections').upsert(
      {
        tenant_id: input.tenantId,
        user_id: input.userId,
        site_id: input.siteId,
        ml_user_id: input.mlUserId ?? null,
        nickname: input.nickname ?? null,
        access_token_enc: input.accessTokenEnc,
        refresh_token_enc: input.refreshTokenEnc ?? null,
        expires_at: input.expiresAt,
        scopes: input.scopes,
        last_sync_at: input.lastSyncAt ?? null,
        updated_at: new Date(this.now()).toISOString(),
      },
      { onConflict: 'tenant_id' },
    )
    if (error) {
      if (error.code === '23505') {
        throw new CloudHttpError(
          409,
          'ml_account_in_use',
          'Esa cuenta de Mercado Libre ya está conectada a otro espacio de Solva.',
        )
      }
      throw dbError('ml_connection_save_failed', error)
    }
  }

  async persistRotatedConnection(input: RotatedConnectionInput): Promise<boolean> {
    const { data, error } = await this.admin
      .from('ml_connections')
      .update({
        access_token_enc: input.accessTokenEnc,
        refresh_token_enc: input.refreshTokenEnc,
        expires_at: input.expiresAt,
        scopes: input.scopes,
        updated_at: new Date(this.now()).toISOString(),
      })
      .eq('tenant_id', input.tenantId)
      .eq('refresh_token_enc', input.expectedRefreshTokenEnc)
      .select('id')
      .maybeSingle()
    if (error) throw dbError('ml_connection_save_failed', error)
    return Boolean(data)
  }

  async clearConnection(tenantId: string): Promise<void> {
    const { error } = await this.admin
      .from('ml_connections')
      .update({
        ml_user_id: null,
        access_token_enc: null,
        refresh_token_enc: null,
        expires_at: null,
        updated_at: new Date(this.now()).toISOString(),
      })
      .eq('tenant_id', tenantId)
    if (error) throw dbError('ml_connection_clear_failed', error)
  }

  async setTenantSite(tenantId: string, siteId: CountrySite, currency: Currency): Promise<void> {
    const { error } = await this.admin
      .from('tenants')
      .update({
        site_id: siteId,
        currency,
        updated_at: new Date(this.now()).toISOString(),
      })
      .eq('id', tenantId)
    if (error) throw dbError('tenant_update_failed', error)
  }

  async markSynced(tenantId: string, syncedAt: string): Promise<void> {
    const { error } = await this.admin
      .from('ml_connections')
      .update({ last_sync_at: syncedAt })
      .eq('tenant_id', tenantId)
    if (error) throw dbError('ml_connection_save_failed', error)
  }

  // --- OAuth states (service role) -----------------------------------------

  async saveOAuthState(input: {
    state: string
    tenantId: string
    userId: string
    codeVerifier: string
    redirectUri: string
    expiresAt: string
  }): Promise<void> {
    await this.admin
      .from('ml_oauth_states')
      .delete()
      .lt('expires_at', new Date(this.now()).toISOString())

    const { error } = await this.admin.from('ml_oauth_states').insert({
      state: input.state,
      tenant_id: input.tenantId,
      user_id: input.userId,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      expires_at: input.expiresAt,
    })
    if (error) throw dbError('oauth_state_save_failed', error)
  }

  async consumeOAuthState(state: string): Promise<OAuthStateRow | null> {
    const { data, error } = await this.admin
      .from('ml_oauth_states')
      .select('*')
      .eq('state', state)
      .maybeSingle()
    if (error) throw dbError('oauth_state_read_failed', error)
    if (!data) return null

    const row = OAuthStateRowSchema.parse(data)
    if (row.used_at) return null
    if (Date.parse(row.expires_at) <= this.now()) return null

    const { data: consumed, error: consumeError } = await this.admin
      .from('ml_oauth_states')
      .update({ used_at: new Date(this.now()).toISOString() })
      .eq('state', state)
      .is('used_at', null)
      .select('*')
      .maybeSingle()
    if (consumeError) throw dbError('oauth_state_consume_failed', consumeError)
    return consumed ? OAuthStateRowSchema.parse(consumed) : null
  }

  // --- Eventos --------------------------------------------------------------

  async emitEvent(tenantId: string, type: string, payload: unknown): Promise<void> {
    await this.admin.from('events').insert({ tenant_id: tenantId, type, payload: toJson(payload) })
  }

  async listEvents(tenantId: string, afterId: number, limit = 50): Promise<CloudEventRow[]> {
    const { data, error } = await this.admin
      .from('events')
      .select('*')
      .eq('tenant_id', tenantId)
      .gt('id', afterId)
      .order('id', { ascending: true })
      .limit(limit)
    if (error) throw dbError('events_read_failed', error)
    return (data ?? []).map((row) => EventRowSchema.parse(row))
  }
}

// ---------------------------------------------------------------------------
// Mapping row -> contrato
// ---------------------------------------------------------------------------

export function mapItem(row: ItemRow): RoomItem {
  const condition = ItemConditionSchema.catch('used').parse(row.condition)
  const status = ItemStatusSchema.catch('draft').parse(row.status)
  const bbox = BoundingBoxSchema.safeParse(row.bbox)
  const price = row.price === null ? undefined : Number(row.price)

  return {
    id: row.id,
    roomId: row.room_id,
    name: row.name,
    ...(row.description ? { description: row.description } : {}),
    ...(row.brand ? { brand: row.brand } : {}),
    ...(row.model ? { model: row.model } : {}),
    condition,
    quantity: row.quantity,
    status,
    ...(bbox.success ? { bbox: bbox.data } : {}),
    ...(row.image_url ? { imageUrl: row.image_url } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    ...(row.ml_item_id ? { mlItemId: row.ml_item_id } : {}),
    ...(row.ml_permalink ? { mlPermalink: row.ml_permalink } : {}),
    ...(price !== undefined && Number.isFinite(price) ? { price } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  }
}

export function mapQuestion(row: QuestionRow): BuyerQuestion {
  const status = z
    .enum(['pending', 'drafted', 'answered', 'blocked', 'expired'])
    .catch('pending')
    .parse(row.status)
  const blockReasons = z
    .array(BlockReasonSchema)
    .catch([])
    .parse(row.block_reasons)

  return {
    id: row.id,
    itemId: row.item_id,
    ...(row.ml_question_id ? { mlQuestionId: row.ml_question_id } : {}),
    text: row.text,
    ...(row.asker ? { asker: row.asker } : {}),
    status,
    receivedAt: iso(row.received_at),
    ...(row.draft ? { draft: row.draft } : {}),
    ...(row.answer ? { answer: row.answer } : {}),
    ...(row.answered_at ? { answeredAt: iso(row.answered_at) } : {}),
    blockReasons,
  }
}

export function mapPolicy(row: PolicyRow): NegotiationPolicy {
  return {
    itemId: row.item_id,
    floorPrice: Number(row.floor_price),
    targetPrice: Number(row.target_price),
    maxAutoDiscountPct: Number(row.max_auto_discount_pct),
    minMarginPct: Number(row.min_margin_pct),
    autoReply: row.auto_reply,
    tone: z.enum(['friendly', 'firm', 'neutral']).catch('friendly').parse(row.tone),
    blockedTerms: parseStringArray(row.blocked_terms),
    updatedAt: iso(row.updated_at),
  }
}

export function evaluationView(result: EvaluationResult): PanelEvaluationView {
  return {
    itemId: result.itemId,
    listPrice: result.net.listPrice,
    suggestedPrice: result.suggestedPrice,
    netPerUnit: result.net.netPerUnit,
    totalFees: result.net.totalFees,
    currency: result.currency,
    confidence: result.confidence,
    rationale: result.rationale,
    comparableCount: result.comparableCount,
    priceRange: result.priceRange,
    fees: result.net.fees,
    updatedAt: result.createdAt,
  }
}

/** Tasación base con las tablas reales del contrato, sin comparables externos. */
export function buildBaseEvaluation(input: {
  item: RoomItem
  siteId: CountrySite
  currency: Currency
  price: number
  size?: ItemSize
  costBasis?: number
  now?: number
}): EvaluationResult {
  const net = computeNetBreakdown({
    site: input.siteId,
    channel: 'ml',
    price: input.price,
    size: input.size ?? 'medium',
    ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
  })
  const createdAt = new Date(input.now ?? Date.now()).toISOString()
  return {
    itemId: input.item.id,
    currency: input.currency,
    suggestedPrice: roundPrice(input.price, input.currency),
    priceRange: {
      low: roundPrice(input.price * 0.92, input.currency),
      high: roundPrice(input.price * 1.06, input.currency),
    },
    comparableCount: 0,
    comps: [],
    net,
    confidence: 0.55,
    rationale:
      'Tasación base con comisión, cuotas y envío reales de Mercado Libre. Sin comparables externos todavía.',
    source: 'manual',
    createdAt,
  }
}

export function assertPublishable(item: RoomItem): void {
  if (!PUBLISHABLE_STATUSES.includes(item.status)) {
    throw new CloudHttpError(
      409,
      'invalid_status',
      `El ítem está en estado ${item.status}; no se puede publicar desde ahí.`,
    )
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dbError(code: string, error: { message?: string; code?: string }): CloudHttpError {
  console.error(`[solva-cloud][db] ${code}`, {
    dbCode: error.code ?? 'unknown',
    message: error.message ?? 'unknown',
  })
  return new CloudHttpError(500, code, 'Error de base de datos.')
}

function iso(value: string): string {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString()
}

function parseStringArray(value: unknown): string[] {
  const parsed = z.array(z.string().max(200)).catch([]).parse(value)
  return parsed
}

function toJson(value: unknown): NonNullable<Json> {
  return JSON.parse(JSON.stringify(value)) as NonNullable<Json>
}
