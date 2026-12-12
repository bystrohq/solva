import { randomUUID } from 'node:crypto'
import { PUBLISHABLE_STATUSES } from '@solva/shared'
import type {
  BuyerQuestion,
  CloudTenantRole,
  CountrySite,
  Currency,
  EvaluationResult,
  ItemStatus,
  MlConnectionStatus,
  NegotiationPolicy,
  PanelEvaluationView,
  PanelSnapshot,
  RoomItem,
} from '@solva/shared'
import type { AuthContext } from '../../src/auth.js'
import { parseEnv, type Env } from '../../src/env.js'
import { CloudHttpError } from '../../src/lib/errors.js'
import type { MlOAuthPort, OAuthCallbackResult } from '../../src/ml/oauth.js'
import {
  evaluationView,
  type CloudDataPort,
  type CloudEventRow,
  type CreateItemInput,
  type MlConnectionRow,
  type OAuthStateRow,
  type RotatedConnectionInput,
  type SaveConnectionInput,
  type UpdateItemPatch,
  type UpdateQuestionPatch,
  type UpsertSyncedItemInput,
  type UpsertSyncedQuestionInput,
} from '../../src/store.js'

export const TEST_TENANT_A = '11111111-1111-4111-8111-111111111111'
export const TEST_TENANT_B = '22222222-2222-4222-8222-222222222222'
export const TEST_USER_A = '33333333-3333-4333-8333-333333333333'
export const TEST_ROOM_A = '44444444-4444-4444-8444-444444444444'
export const TEST_ITEM_1 = '55555555-5555-4555-8555-555555555555'
export const TEST_QUESTION_1 = '66666666-6666-4666-8666-666666666666'

export function makeTestConfig(overrides: Record<string, string> = {}): Env {
  return parseEnv({
    NODE_ENV: 'test',
    ...overrides,
  })
}

export function makeAuthContext(
  overrides: {
    userId?: string
    email?: string
    tenantId?: string
    tenantName?: string
    siteId?: CountrySite
    currency?: Currency
    role?: CloudTenantRole
  } = {},
): AuthContext {
  return {
    accessToken: 'test-supabase-jwt',
    user: {
      id: overrides.userId ?? TEST_USER_A,
      email: overrides.email ?? 'owner@solva.test',
    },
    tenant: {
      id: overrides.tenantId ?? TEST_TENANT_A,
      name: overrides.tenantName ?? 'Solva Test',
      siteId: overrides.siteId ?? 'MLA',
      currency: overrides.currency ?? 'ARS',
      role: overrides.role ?? 'owner',
    },
    db: {} as unknown as AuthContext['db'],
  }
}

export function makeItem(overrides: Partial<RoomItem> = {}): RoomItem {
  const now = '2026-12-11T12:00:00.000Z'
  return {
    id: overrides.id ?? TEST_ITEM_1,
    roomId: overrides.roomId ?? TEST_ROOM_A,
    name: overrides.name ?? 'Silla ergonomica de oficina',
    condition: overrides.condition ?? 'used',
    quantity: overrides.quantity ?? 1,
    status: overrides.status ?? 'evaluated',
    price: overrides.price ?? 120_000,
    imageUrl: overrides.imageUrl ?? 'https://cdn.solva.test/silla.jpg',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    ...(overrides.description !== undefined ? { description: overrides.description } : {}),
    ...(overrides.brand !== undefined ? { brand: overrides.brand } : {}),
    ...(overrides.model !== undefined ? { model: overrides.model } : {}),
    ...(overrides.notes !== undefined ? { notes: overrides.notes } : {}),
    ...(overrides.mlItemId !== undefined ? { mlItemId: overrides.mlItemId } : {}),
    ...(overrides.mlPermalink !== undefined ? { mlPermalink: overrides.mlPermalink } : {}),
  }
}

export function makeQuestion(overrides: Partial<BuyerQuestion> = {}): BuyerQuestion {
  return {
    id: overrides.id ?? TEST_QUESTION_1,
    itemId: overrides.itemId ?? TEST_ITEM_1,
    mlQuestionId: overrides.mlQuestionId ?? '900001',
    text: overrides.text ?? 'Hola, esta disponible?',
    status: overrides.status ?? 'pending',
    receivedAt: overrides.receivedAt ?? '2026-12-11T12:00:00.000Z',
    blockReasons: overrides.blockReasons ?? [],
    ...(overrides.asker !== undefined ? { asker: overrides.asker } : {}),
    ...(overrides.draft !== undefined ? { draft: overrides.draft } : {}),
    ...(overrides.answer !== undefined ? { answer: overrides.answer } : {}),
    ...(overrides.answeredAt !== undefined ? { answeredAt: overrides.answeredAt } : {}),
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

export class FakeCloudDataStore implements CloudDataPort {
  rooms = new Map<string, Array<{ id: string; name: string; imageUrl?: string; updatedAt: string }>>()
  items = new Map<string, RoomItem>()
  questions = new Map<string, BuyerQuestion>()
  evaluations = new Map<string, EvaluationResult[]>()
  policies = new Map<string, NegotiationPolicy>()
  connections = new Map<string, MlConnectionRow>()
  states = new Map<string, OAuthStateRow>()
  events: CloudEventRow[] = []
  tenantSites = new Map<string, { siteId: CountrySite; currency: Currency }>()
  private nextEventId = 1

  /** Optional hooks for fault injection in tests. */
  onUpdateItem?: (itemId: string, patch: UpdateItemPatch) => void
  onUpdateQuestion?: (questionId: string, patch: UpdateQuestionPatch) => void
  onListItems?: () => void

  constructor(private readonly now: () => number = () => Date.parse('2026-12-11T12:00:00.000Z')) {}

  seedRoom(tenantId: string, room = { id: TEST_ROOM_A, name: 'Mi cuarto', updatedAt: '2026-12-11T12:00:00.000Z' }) {
    const existing = this.rooms.get(tenantId) ?? []
    existing.push(room)
    this.rooms.set(tenantId, existing)
  }

  seedItem(item: RoomItem) {
    this.items.set(item.id, { ...item })
  }

  seedQuestion(question: BuyerQuestion) {
    this.questions.set(question.id, { ...question })
  }

  seedConnection(row: MlConnectionRow) {
    this.connections.set(row.tenant_id, { ...row })
  }

  async getSnapshot(ctx: AuthContext, ml: MlConnectionStatus): Promise<PanelSnapshot> {
    const room = await this.ensureRoom(ctx)
    const items = await this.listItems(ctx)
    const questions = await this.listQuestions(ctx)
    const activeItemId = items[0]?.id ?? null
    const evalMap = await this.latestEvaluations(
      ctx,
      items.map((item) => item.id),
    )
    return {
      roomId: room.id,
      roomName: room.name,
      items,
      questions,
      activeItemId,
      evaluation: activeItemId ? (evalMap[activeItemId] ?? null) : null,
      policy: (activeItemId ? await this.getPolicy(ctx, activeItemId) : null) ?? (await this.getPolicy(ctx, null)),
      ml,
      updatedAt: new Date(this.now()).toISOString(),
    }
  }

  async listRooms(
    ctx: AuthContext,
  ): Promise<Array<{ id: string; name: string; imageUrl?: string; updatedAt: string }>> {
    return [...(this.rooms.get(ctx.tenant.id) ?? [])]
  }

  async ensureRoom(ctx: AuthContext): Promise<{ id: string; name: string; updatedAt: string }> {
    const existing = this.rooms.get(ctx.tenant.id)
    if (existing?.[0]) return existing[0]
    const room = { id: TEST_ROOM_A, name: 'Mi cuarto', updatedAt: new Date(this.now()).toISOString() }
    this.rooms.set(ctx.tenant.id, [room])
    return room
  }

  async listItems(_ctx: AuthContext): Promise<RoomItem[]> {
    this.onListItems?.()
    return Array.from(this.items.values())
  }

  async getItem(_ctx: AuthContext, itemId: string): Promise<RoomItem | null> {
    const item = this.items.get(itemId)
    return item ? { ...item } : null
  }

  async createItem(ctx: AuthContext, input: CreateItemInput): Promise<RoomItem> {
    const room = input.roomId ? { id: input.roomId } : await this.ensureRoom(ctx)
    const isoNow = new Date(this.now()).toISOString()
    const item: RoomItem = {
      id: randomUUID(),
      roomId: room.id,
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      ...(input.brand ? { brand: input.brand } : {}),
      ...(input.model ? { model: input.model } : {}),
      condition: input.condition ?? 'used',
      quantity: input.quantity ?? 1,
      status: 'draft',
      ...(input.price !== undefined ? { price: input.price } : {}),
      ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      createdAt: isoNow,
      updatedAt: isoNow,
    }
    this.items.set(item.id, item)
    await this.emitEvent(ctx.tenant.id, 'item:updated', { item })
    return { ...item }
  }

  async updateItem(ctx: AuthContext, itemId: string, patch: UpdateItemPatch): Promise<RoomItem> {
    this.onUpdateItem?.(itemId, patch)
    const existing = this.items.get(itemId)
    if (!existing) {
      throw new CloudHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }
    const updated: RoomItem = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.brand !== undefined ? { brand: patch.brand } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.condition !== undefined ? { condition: patch.condition } : {}),
      ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}),
      ...(patch.price !== undefined ? { price: patch.price } : {}),
      ...(patch.imageUrl !== undefined ? { imageUrl: patch.imageUrl } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.mlItemId !== undefined ? { mlItemId: patch.mlItemId } : {}),
      ...(patch.mlPermalink !== undefined ? { mlPermalink: patch.mlPermalink } : {}),
      updatedAt: new Date(this.now()).toISOString(),
    }
    this.items.set(itemId, updated)
    await this.emitEvent(ctx.tenant.id, 'item:updated', { item: updated })
    return { ...updated }
  }

  async claimForPublish(
    ctx: AuthContext,
    itemId: string,
  ): Promise<{ item: RoomItem; previousStatus: ItemStatus } | null> {
    const existing = this.items.get(itemId)
    if (!existing) return null
    if (!PUBLISHABLE_STATUSES.includes(existing.status) || existing.mlItemId) {
      return null
    }
    const previousStatus = existing.status
    const claimed: RoomItem = {
      ...existing,
      status: 'publishing',
      updatedAt: new Date(this.now()).toISOString(),
    }
    this.items.set(itemId, claimed)
    await this.emitEvent(ctx.tenant.id, 'item:updated', { item: claimed })
    return { item: { ...claimed }, previousStatus }
  }

  async saveEvaluation(_ctx: AuthContext, evaluation: EvaluationResult): Promise<EvaluationResult> {
    const list = this.evaluations.get(evaluation.itemId) ?? []
    list.unshift(evaluation)
    this.evaluations.set(evaluation.itemId, list)
    return evaluation
  }

  async latestEvaluations(
    _ctx: AuthContext,
    itemIds: string[],
  ): Promise<Record<string, PanelEvaluationView>> {
    const result: Record<string, PanelEvaluationView> = {}
    for (const id of itemIds) {
      const latest = this.evaluations.get(id)?.[0]
      if (latest) result[id] = evaluationView(latest)
    }
    return result
  }

  async getPolicy(ctx: AuthContext, itemId: string | null): Promise<NegotiationPolicy | null> {
    return this.policies.get(`${ctx.tenant.id}:${itemId ?? 'global'}`) ?? null
  }

  async savePolicy(ctx: AuthContext, policy: NegotiationPolicy): Promise<NegotiationPolicy> {
    this.policies.set(`${ctx.tenant.id}:${policy.itemId ?? 'global'}`, policy)
    return policy
  }

  async listQuestions(_ctx: AuthContext): Promise<BuyerQuestion[]> {
    return Array.from(this.questions.values()).map((q) => ({ ...q }))
  }

  async getQuestion(_ctx: AuthContext, questionId: string): Promise<BuyerQuestion | null> {
    const q = this.questions.get(questionId)
    return q ? { ...q } : null
  }

  async updateQuestion(
    ctx: AuthContext,
    questionId: string,
    patch: UpdateQuestionPatch,
  ): Promise<BuyerQuestion> {
    this.onUpdateQuestion?.(questionId, patch)
    const existing = this.questions.get(questionId)
    if (!existing) {
      throw new CloudHttpError(404, 'not_found', `No existe la pregunta ${questionId}.`)
    }
    const updated: BuyerQuestion = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.draft !== undefined ? (patch.draft === null ? {} : { draft: patch.draft }) : {}),
      ...(patch.answer !== undefined ? (patch.answer === null ? {} : { answer: patch.answer }) : {}),
      ...(patch.answeredAt !== undefined
        ? patch.answeredAt === null
          ? {}
          : { answeredAt: patch.answeredAt }
        : {}),
      ...(patch.blockReasons !== undefined ? { blockReasons: patch.blockReasons } : {}),
    }
    this.questions.set(questionId, updated)
    await this.emitEvent(ctx.tenant.id, 'question:answered', { question: updated })
    return { ...updated }
  }

  async upsertSyncedItem(
    _ctx: AuthContext,
    input: UpsertSyncedItemInput,
  ): Promise<{ item: RoomItem; created: boolean }> {
    const existing = Array.from(this.items.values()).find((i) => i.mlItemId === input.mlItemId)
    const isoNow = new Date(this.now()).toISOString()
    if (existing) {
      const updated: RoomItem = {
        ...existing,
        name: existing.name.trim() ? existing.name : input.name,
        ...(existing.description?.trim()
          ? { description: existing.description }
          : input.description
            ? { description: input.description }
            : {}),
        condition: input.condition,
        quantity: input.quantity,
        ...(input.price !== undefined ? { price: input.price } : {}),
        status: input.status,
        mlItemId: existing.mlItemId ?? input.mlItemId,
        ...(input.permalink ? { mlPermalink: input.permalink } : {}),
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
        updatedAt: isoNow,
      }
      this.items.set(updated.id, updated)
      return { item: { ...updated }, created: false }
    }

    const created: RoomItem = {
      id: randomUUID(),
      roomId: input.roomId,
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      condition: input.condition,
      quantity: input.quantity,
      ...(input.price !== undefined ? { price: input.price } : {}),
      status: input.status,
      mlItemId: input.mlItemId,
      ...(input.permalink ? { mlPermalink: input.permalink } : {}),
      ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
      createdAt: isoNow,
      updatedAt: isoNow,
    }
    this.items.set(created.id, created)
    return { item: { ...created }, created: true }
  }

  async upsertSyncedQuestion(
    _ctx: AuthContext,
    input: UpsertSyncedQuestionInput,
  ): Promise<{ created: boolean }> {
    const existing = Array.from(this.questions.values()).find(
      (q) => q.mlQuestionId === input.mlQuestionId,
    )
    if (existing) {
      if (existing.status === input.status || existing.status === 'answered') {
        return { created: false }
      }
      const updated: BuyerQuestion = {
        ...existing,
        status: input.status,
        ...(input.answer ? { answer: input.answer } : {}),
        ...(input.answeredAt ? { answeredAt: input.answeredAt } : {}),
      }
      this.questions.set(updated.id, updated)
      return { created: false }
    }

    const created: BuyerQuestion = {
      id: randomUUID(),
      itemId: input.itemId,
      mlQuestionId: input.mlQuestionId,
      text: input.text,
      ...(input.asker ? { asker: input.asker } : {}),
      status: input.status,
      ...(input.answer ? { answer: input.answer } : {}),
      receivedAt: input.receivedAt,
      ...(input.answeredAt ? { answeredAt: input.answeredAt } : {}),
      blockReasons: [],
    }
    this.questions.set(created.id, created)
    return { created: true }
  }

  async getConnection(tenantId: string): Promise<MlConnectionRow | null> {
    return this.connections.get(tenantId) ?? null
  }

  async findActiveConnectionByMlUserId(mlUserId: string): Promise<MlConnectionRow | null> {
    for (const conn of this.connections.values()) {
      if (conn.ml_user_id === mlUserId && conn.access_token_enc !== null) {
        return conn
      }
    }
    return null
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
    this.connections.set(input.tenantId, {
      id: `conn-${input.tenantId}`,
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
    })
  }

  async persistRotatedConnection(input: RotatedConnectionInput): Promise<boolean> {
    const existing = this.connections.get(input.tenantId)
    if (!existing || existing.refresh_token_enc !== input.expectedRefreshTokenEnc) {
      return false
    }
    this.connections.set(input.tenantId, {
      ...existing,
      access_token_enc: input.accessTokenEnc,
      refresh_token_enc: input.refreshTokenEnc,
      expires_at: input.expiresAt,
      scopes: input.scopes,
      updated_at: new Date(this.now()).toISOString(),
    })
    return true
  }

  async clearConnection(tenantId: string): Promise<void> {
    const existing = this.connections.get(tenantId)
    if (!existing) return
    this.connections.set(tenantId, {
      ...existing,
      ml_user_id: null,
      access_token_enc: null,
      refresh_token_enc: null,
      expires_at: null,
      updated_at: new Date(this.now()).toISOString(),
    })
  }

  async setTenantSite(tenantId: string, siteId: CountrySite, currency: Currency): Promise<void> {
    this.tenantSites.set(tenantId, { siteId, currency })
  }

  async saveOAuthState(input: {
    state: string
    tenantId: string
    userId: string
    codeVerifier: string
    redirectUri: string
    expiresAt: string
  }): Promise<void> {
    this.states.set(input.state, {
      state: input.state,
      tenant_id: input.tenantId,
      user_id: input.userId,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      created_at: new Date(this.now()).toISOString(),
      expires_at: input.expiresAt,
      used_at: null,
    })
  }

  async consumeOAuthState(state: string): Promise<OAuthStateRow | null> {
    const row = this.states.get(state)
    if (!row || row.used_at) return null
    row.used_at = new Date(this.now()).toISOString()
    return row
  }

  async markSynced(tenantId: string, syncedAt: string): Promise<void> {
    const existing = this.connections.get(tenantId)
    if (existing) {
      this.connections.set(tenantId, { ...existing, last_sync_at: syncedAt })
    }
  }

  async emitEvent(tenantId: string, type: string, payload: unknown): Promise<void> {
    this.events.push({
      id: this.nextEventId++,
      tenant_id: tenantId,
      type,
      payload,
      created_at: new Date(this.now()).toISOString(),
    })
  }

  async listEvents(tenantId: string, afterId: number, limit = 50): Promise<CloudEventRow[]> {
    return this.events
      .filter((e) => e.tenant_id === tenantId && e.id > afterId)
      .slice(0, limit)
  }
}

export class FakeMlOAuth implements MlOAuthPort {
  disconnectedTenants: string[] = []
  configured = true
  accessToken = 'ML_ACCESS_TOKEN'
  status: MlConnectionStatus = {
    connected: true,
    siteId: 'MLA',
    nickname: 'SOLVA.TEST',
    scopes: ['offline_access', 'read', 'write'],
    tokenHealth: 'ok',
  }

  isConfigured(): boolean {
    return this.configured
  }

  assertConfigured(): void {
    if (!this.configured) {
      throw new CloudHttpError(503, 'ml_not_configured', 'ML no configurado')
    }
  }

  async buildAuthorizationUrl(
    _ctx: AuthContext,
  ): Promise<{ url: string; state: string; expiresAt: string }> {
    return {
      url: 'https://auth.mercadolibre.com.ar/authorization?state=test-state',
      state: 'test-state',
      expiresAt: '2026-12-11T12:10:00.000Z',
    }
  }

  async handleCallback(_code: string, _state: string): Promise<OAuthCallbackResult> {
    return {
      ok: true,
      siteId: 'MLA',
      nickname: 'SOLVA.TEST',
      expiresAt: '2026-12-11T18:00:00.000Z',
    }
  }

  async getStatus(_tenantId: string): Promise<MlConnectionStatus> {
    return this.status
  }

  async getValidAccessToken(_tenantId: string): Promise<string> {
    return this.accessToken
  }

  async refreshAccessToken(_tenantId: string): Promise<string> {
    return this.accessToken
  }

  async disconnect(tenantId: string): Promise<void> {
    this.disconnectedTenants.push(tenantId)
  }
}
