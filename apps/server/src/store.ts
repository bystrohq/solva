/**
 * SQLite-backed persistence store for Solva server.
 *
 * Serves as the single source of truth for rooms, items, evaluations,
 * buyer questions, negotiation policies, ML OAuth connections, PKCE states,
 * and webhook deduplication.
 */
import { createDemoSnapshot, DEMO_ROOM_ID } from '@solva/shared'
import type {
  BlockReason,
  BoundingBox,
  BuyerQuestion,
  CountrySite,
  EvaluationResult,
  ItemCondition,
  ItemReviewsResponse,
  ItemStatus,
  MlConnectionStatus,
  NegotiationPolicy,
  NegotiationTone,
  OrderRecord,
  OrderStatus,
  PanelEvaluationView,
  PanelSnapshot,
  PostSaleMessage,
  PostSaleMessageDirection,
  PostSaleMessageStatus,
  PostSaleThread,
  RoomItem,
} from '@solva/shared'
import { createDatabase } from './db.js'
import type { SqliteDatabase } from './db.js'

export interface MlConnectionRow {
  id: string
  siteId: CountrySite
  userId?: string
  nickname?: string
  accessTokenEnc?: string
  refreshTokenEnc?: string
  expiresAt?: string
  scopes: string[]
  lastSyncAt?: string
  updatedAt: string
}

export interface MlOAuthStateRow {
  state: string
  codeVerifier: string
  createdAt: string
  used: boolean
}

export interface RoomRecord {
  id: string
  name: string
  imageUrl?: string
  createdAt: string
  updatedAt: string
}

const DEFAULT_ML_CONNECTION_ID = 'primary'
const GLOBAL_POLICY_ID = 'global'
const EXPIRING_SOON_MS = 30 * 60 * 1000

export class ServerStore {
  readonly db: SqliteDatabase
  private activeRoomId: string = DEMO_ROOM_ID
  private activeItemId: string | null = null

  constructor(db?: SqliteDatabase, options?: { seedDemo?: boolean }) {
    this.db = db ?? createDatabase(':memory:')
    if (options?.seedDemo) {
      this.seedDemoIfEmpty()
    }
  }

  close(): void {
    this.db.close()
  }

  seedDemoIfEmpty(now: number = Date.now()): void {
    const countRow = this.db.prepare('SELECT COUNT(*) as count FROM rooms').get() as { count: number }
    if (countRow.count > 0) return

    const demo = createDemoSnapshot(now)
    this.upsertRoom({
      id: demo.roomId,
      name: demo.roomName,
      createdAt: demo.updatedAt,
      updatedAt: demo.updatedAt,
    })

    for (const item of demo.items) {
      this.upsertItem(item)
    }

    for (const question of demo.questions) {
      this.upsertQuestion(question)
    }

    if (demo.evaluation) {
      const evalResult: EvaluationResult = {
        itemId: demo.evaluation.itemId,
        currency: demo.evaluation.currency,
        suggestedPrice: demo.evaluation.suggestedPrice,
        priceRange: demo.evaluation.priceRange ?? {
          low: Math.round(demo.evaluation.suggestedPrice * 0.9),
          high: Math.round(demo.evaluation.suggestedPrice * 1.1),
        },
        comparableCount: demo.evaluation.comparableCount ?? 0,
        comps: [],
        net: {
          channel: 'ml',
          currency: demo.evaluation.currency,
          listPrice: demo.evaluation.listPrice,
          fees: demo.evaluation.fees,
          totalFees: demo.evaluation.totalFees,
          netPerUnit: demo.evaluation.netPerUnit,
          breakEvenPrice: demo.evaluation.totalFees,
          recommendedPrice: demo.evaluation.suggestedPrice,
        },
        confidence: demo.evaluation.confidence,
        rationale: demo.evaluation.rationale,
        source: 'manual',
        createdAt: demo.evaluation.updatedAt,
      }
      this.saveEvaluation(evalResult)
    }

    if (demo.policy) {
      this.savePolicy(demo.policy)
    }

    this.activeRoomId = demo.roomId
    this.activeItemId = demo.activeItemId
  }

  // ---------------------------------------------------------------------------
  // Rooms
  // ---------------------------------------------------------------------------

  upsertRoom(room: RoomRecord): RoomRecord {
    this.db
      .prepare(
        `INSERT INTO rooms (id, name, image_url, created_at, updated_at)
         VALUES (@id, @name, @imageUrl, @createdAt, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           image_url = COALESCE(excluded.image_url, rooms.image_url),
           updated_at = excluded.updated_at`,
      )
      .run({
        id: room.id,
        name: room.name,
        imageUrl: room.imageUrl ?? null,
        createdAt: room.createdAt,
        updatedAt: room.updatedAt,
      })
    this.activeRoomId = room.id
    return room
  }

  getRoom(id: string): RoomRecord | undefined {
    const row = this.db
      .prepare('SELECT id, name, image_url, created_at, updated_at FROM rooms WHERE id = ?')
      .get(id) as
      | { id: string; name: string; image_url: string | null; created_at: string; updated_at: string }
      | undefined
    if (!row) return undefined
    return {
      id: row.id,
      name: row.name,
      ...(row.image_url ? { imageUrl: row.image_url } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at || row.created_at,
    }
  }

  getActiveRoom(): RoomRecord {
    const current = this.getRoom(this.activeRoomId)
    if (current) return current
    const latest = this.db
      .prepare('SELECT id, name, image_url, created_at, updated_at FROM rooms ORDER BY updated_at DESC LIMIT 1')
      .get() as
      | { id: string; name: string; image_url: string | null; created_at: string; updated_at: string }
      | undefined
    if (latest) {
      this.activeRoomId = latest.id
      return {
        id: latest.id,
        name: latest.name,
        ...(latest.image_url ? { imageUrl: latest.image_url } : {}),
        createdAt: latest.created_at,
        updatedAt: latest.updated_at || latest.created_at,
      }
    }
    const now = new Date().toISOString()
    return {
      id: DEMO_ROOM_ID,
      name: 'Habitación principal',
      createdAt: now,
      updatedAt: now,
    }
  }

  // ---------------------------------------------------------------------------
  // Items
  // ---------------------------------------------------------------------------

  upsertItem(item: RoomItem): RoomItem {
    this.db
      .prepare(
        `INSERT INTO items (
           id, room_id, name, description, brand, model, condition, quantity,
           status, price, ml_item_id, ml_permalink, image_url, bbox_json, notes, created_at, updated_at
         ) VALUES (
           @id, @roomId, @name, @description, @brand, @model, @condition, @quantity,
           @status, @price, @mlItemId, @mlPermalink, @imageUrl, @bboxJson, @notes, @createdAt, @updatedAt
         )
         ON CONFLICT(id) DO UPDATE SET
           room_id = excluded.room_id,
           name = excluded.name,
           description = excluded.description,
           brand = excluded.brand,
           model = excluded.model,
           condition = excluded.condition,
           quantity = excluded.quantity,
           status = excluded.status,
           price = excluded.price,
           ml_item_id = excluded.ml_item_id,
           ml_permalink = excluded.ml_permalink,
           image_url = excluded.image_url,
           bbox_json = excluded.bbox_json,
           notes = excluded.notes,
           updated_at = excluded.updated_at`,
      )
      .run({
        id: item.id,
        roomId: item.roomId,
        name: item.name,
        description: item.description ?? null,
        brand: item.brand ?? null,
        model: item.model ?? null,
        condition: item.condition,
        quantity: item.quantity,
        status: item.status,
        price: item.price ?? null,
        mlItemId: item.mlItemId ?? null,
        mlPermalink: item.mlPermalink ?? null,
        imageUrl: item.imageUrl ?? null,
        bboxJson: item.bbox ? JSON.stringify(item.bbox) : null,
        notes: item.notes ?? null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })
    return item
  }

  findItem(id: string): RoomItem | undefined {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as
      | RawItemRow
      | undefined
    return row ? mapItemRow(row) : undefined
  }

  findItemByMlId(mlItemId: string): RoomItem | undefined {
    const row = this.db.prepare('SELECT * FROM items WHERE ml_item_id = ?').get(mlItemId) as
      | RawItemRow
      | undefined
    return row ? mapItemRow(row) : undefined
  }

  listItems(roomId?: string): RoomItem[] {
    const rows = (
      roomId
        ? this.db
            .prepare('SELECT * FROM items WHERE room_id = ? ORDER BY created_at ASC')
            .all(roomId)
        : this.db.prepare('SELECT * FROM items ORDER BY created_at ASC').all()
    ) as RawItemRow[]
    return rows.map(mapItemRow)
  }

  listPublishedMlItems(): RoomItem[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM items WHERE ml_item_id IS NOT NULL AND status IN ('published', 'paused') ORDER BY updated_at DESC",
      )
      .all() as RawItemRow[]
    return rows.map(mapItemRow)
  }

  updateItem(id: string, patch: Partial<RoomItem>): RoomItem | undefined {
    const current = this.findItem(id)
    if (!current) return undefined
    const next: RoomItem = {
      ...current,
      ...patch,
      id: current.id,
      updatedAt: new Date().toISOString(),
    }
    return this.upsertItem(next)
  }

  /**
   * Un escaneo define el cuarto: los borradores y tasados de una foto anterior
   * dejan de existir, si no sus `bbox` quedan dibujados sobre la foto nueva.
   * Lo publicado o vendido se conserva: es una publicación real, no un recorte.
   */
  deleteStaleScanItems(roomId: string): string[] {
    const rows = this.db
      .prepare(
        "SELECT id FROM items WHERE room_id = ? AND ml_item_id IS NULL AND status IN ('draft', 'evaluated')",
      )
      .all(roomId) as Array<{ id: string }>
    const ids = rows.map((row) => row.id)
    if (ids.length === 0) return ids
    const placeholders = ids.map(() => '?').join(', ')
    this.db.prepare(`DELETE FROM evaluations WHERE item_id IN (${placeholders})`).run(...ids)
    this.db.prepare(`DELETE FROM questions WHERE item_id IN (${placeholders})`).run(...ids)
    this.db.prepare(`DELETE FROM policies WHERE item_id IN (${placeholders})`).run(...ids)
    this.db.prepare(`DELETE FROM items WHERE id IN (${placeholders})`).run(...ids)
    return ids
  }

  getItemMlPictureIds(itemId: string): string[] {
    const row = this.db
      .prepare('SELECT ml_picture_ids_json FROM items WHERE id = ?')
      .get(itemId) as { ml_picture_ids_json: string | null } | undefined
    if (!row?.ml_picture_ids_json) return []
    try {
      const parsed = JSON.parse(row.ml_picture_ids_json) as unknown
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  }

  setItemMlPictureIds(itemId: string, pictureIds: string[]): void {
    this.db
      .prepare('UPDATE items SET ml_picture_ids_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(pictureIds), new Date().toISOString(), itemId)
  }

  // ---------------------------------------------------------------------------
  // Evaluations
  // ---------------------------------------------------------------------------

  saveEvaluation(evaluation: EvaluationResult): EvaluationResult {
    const id = `eval-${evaluation.itemId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    this.db
      .prepare(
        `INSERT INTO evaluations (id, item_id, suggested_price, currency, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        evaluation.itemId,
        evaluation.suggestedPrice,
        evaluation.currency,
        JSON.stringify(evaluation),
        evaluation.createdAt,
      )
    this.activeItemId = evaluation.itemId
    return evaluation
  }

  getLatestEvaluation(itemId: string): EvaluationResult | undefined {
    const row = this.db
      .prepare(
        'SELECT payload_json FROM evaluations WHERE item_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
      )
      .get(itemId) as { payload_json: string } | undefined
    if (!row) return undefined
    try {
      return JSON.parse(row.payload_json) as EvaluationResult
    } catch {
      return undefined
    }
  }

  // ---------------------------------------------------------------------------
  // Questions
  // ---------------------------------------------------------------------------

  upsertQuestion(question: BuyerQuestion): BuyerQuestion {
    this.db
      .prepare(
        `INSERT INTO questions (
           id, item_id, ml_question_id, text, asker, status, draft, answer,
           block_reasons, received_at, answered_at
         ) VALUES (
           @id, @itemId, @mlQuestionId, @text, @asker, @status, @draft, @answer,
           @blockReasons, @receivedAt, @answeredAt
         )
         ON CONFLICT(id) DO UPDATE SET
           ml_question_id = COALESCE(excluded.ml_question_id, questions.ml_question_id),
           text = excluded.text,
           asker = COALESCE(excluded.asker, questions.asker),
           status = excluded.status,
           draft = excluded.draft,
           answer = excluded.answer,
           block_reasons = excluded.block_reasons,
           answered_at = excluded.answered_at`,
      )
      .run({
        id: question.id,
        itemId: question.itemId,
        mlQuestionId: question.mlQuestionId ?? null,
        text: question.text,
        asker: question.asker ?? null,
        status: question.status,
        draft: question.draft ?? null,
        answer: question.answer ?? null,
        blockReasons: JSON.stringify(question.blockReasons ?? []),
        receivedAt: question.receivedAt,
        answeredAt: question.answeredAt ?? null,
      })
    this.activeItemId = question.itemId
    return question
  }

  findQuestion(id: string): BuyerQuestion | undefined {
    const row = this.db.prepare('SELECT * FROM questions WHERE id = ?').get(id) as
      | RawQuestionRow
      | undefined
    return row ? mapQuestionRow(row) : undefined
  }

  findQuestionByMlId(mlQuestionId: string): BuyerQuestion | undefined {
    const row = this.db
      .prepare('SELECT * FROM questions WHERE ml_question_id = ?')
      .get(mlQuestionId) as RawQuestionRow | undefined
    return row ? mapQuestionRow(row) : undefined
  }

  listQuestions(limit = 200): BuyerQuestion[] {
    const rows = this.db
      .prepare('SELECT * FROM questions ORDER BY received_at DESC, rowid DESC LIMIT ?')
      .all(limit) as RawQuestionRow[]
    return rows.map(mapQuestionRow)
  }

  updateQuestion(id: string, patch: Partial<BuyerQuestion>): BuyerQuestion | undefined {
    const current = this.findQuestion(id)
    if (!current) return undefined
    const next: BuyerQuestion = { ...current, ...patch, id: current.id }
    return this.upsertQuestion(next)
  }

  // ---------------------------------------------------------------------------
  // Negotiation Policies
  // ---------------------------------------------------------------------------

  savePolicy(policy: NegotiationPolicy): NegotiationPolicy {
    const id = policy.itemId ? `item:${policy.itemId}` : GLOBAL_POLICY_ID
    this.db
      .prepare(
        `INSERT INTO policies (
           id, item_id, floor_price, target_price, max_auto_discount_pct,
           min_margin_pct, auto_reply, tone, blocked_terms_json, updated_at
         ) VALUES (
           @id, @itemId, @floorPrice, @targetPrice, @maxAutoDiscountPct,
           @minMarginPct, @autoReply, @tone, @blockedTermsJson, @updatedAt
         )
         ON CONFLICT(id) DO UPDATE SET
           floor_price = excluded.floor_price,
           target_price = excluded.target_price,
           max_auto_discount_pct = excluded.max_auto_discount_pct,
           min_margin_pct = excluded.min_margin_pct,
           auto_reply = excluded.auto_reply,
           tone = excluded.tone,
           blocked_terms_json = excluded.blocked_terms_json,
           updated_at = excluded.updated_at`,
      )
      .run({
        id,
        itemId: policy.itemId,
        floorPrice: policy.floorPrice,
        targetPrice: policy.targetPrice,
        maxAutoDiscountPct: policy.maxAutoDiscountPct,
        minMarginPct: policy.minMarginPct,
        autoReply: policy.autoReply ? 1 : 0,
        tone: policy.tone,
        blockedTermsJson: JSON.stringify(policy.blockedTerms ?? []),
        updatedAt: policy.updatedAt,
      })
    return policy
  }

  getPolicyForItem(itemId?: string | null): NegotiationPolicy | null {
    if (itemId) {
      const specific = this.db
        .prepare('SELECT * FROM policies WHERE item_id = ?')
        .get(itemId) as RawPolicyRow | undefined
      if (specific) return mapPolicyRow(specific)
    }
    const global = this.db
      .prepare('SELECT * FROM policies WHERE id = ?')
      .get(GLOBAL_POLICY_ID) as RawPolicyRow | undefined
    return global ? mapPolicyRow(global) : null
  }

  // ---------------------------------------------------------------------------
  // ML OAuth connections & PKCE states
  // ---------------------------------------------------------------------------

  saveMlConnection(conn: Omit<MlConnectionRow, 'id'> & { id?: string }): MlConnectionRow {
    const row: MlConnectionRow = {
      id: conn.id ?? DEFAULT_ML_CONNECTION_ID,
      siteId: conn.siteId,
      ...(conn.userId ? { userId: conn.userId } : {}),
      ...(conn.nickname ? { nickname: conn.nickname } : {}),
      ...(conn.accessTokenEnc ? { accessTokenEnc: conn.accessTokenEnc } : {}),
      ...(conn.refreshTokenEnc ? { refreshTokenEnc: conn.refreshTokenEnc } : {}),
      ...(conn.expiresAt ? { expiresAt: conn.expiresAt } : {}),
      scopes: conn.scopes,
      ...(conn.lastSyncAt ? { lastSyncAt: conn.lastSyncAt } : {}),
      updatedAt: conn.updatedAt,
    }
    this.db
      .prepare(
        `INSERT INTO ml_connections (
           id, site_id, user_id, nickname, access_token_enc, refresh_token_enc,
           expires_at, scopes, last_sync_at, updated_at
         ) VALUES (
           @id, @siteId, @userId, @nickname, @accessTokenEnc, @refreshTokenEnc,
           @expiresAt, @scopes, @lastSyncAt, @updatedAt
         )
         ON CONFLICT(id) DO UPDATE SET
           site_id = excluded.site_id,
           user_id = COALESCE(excluded.user_id, ml_connections.user_id),
           nickname = COALESCE(excluded.nickname, ml_connections.nickname),
           access_token_enc = excluded.access_token_enc,
           refresh_token_enc = excluded.refresh_token_enc,
           expires_at = excluded.expires_at,
           scopes = excluded.scopes,
           last_sync_at = COALESCE(excluded.last_sync_at, ml_connections.last_sync_at),
           updated_at = excluded.updated_at`,
      )
      .run({
        id: row.id,
        siteId: row.siteId,
        userId: row.userId ?? null,
        nickname: row.nickname ?? null,
        accessTokenEnc: row.accessTokenEnc ?? null,
        refreshTokenEnc: row.refreshTokenEnc ?? null,
        expiresAt: row.expiresAt ?? null,
        scopes: JSON.stringify(row.scopes),
        lastSyncAt: row.lastSyncAt ?? null,
        updatedAt: row.updatedAt,
      })
    return row
  }

  getMlConnection(id: string = DEFAULT_ML_CONNECTION_ID): MlConnectionRow | undefined {
    const row = this.db.prepare('SELECT * FROM ml_connections WHERE id = ?').get(id) as
      | RawMlConnectionRow
      | undefined
    if (!row) return undefined
    let scopes: string[] = []
    try {
      const parsed = JSON.parse(row.scopes) as unknown
      if (Array.isArray(parsed)) scopes = parsed.filter((x): x is string => typeof x === 'string')
    } catch {
      scopes = []
    }
    return {
      id: row.id,
      siteId: row.site_id as CountrySite,
      ...(row.user_id ? { userId: row.user_id } : {}),
      ...(row.nickname ? { nickname: row.nickname } : {}),
      ...(row.access_token_enc ? { accessTokenEnc: row.access_token_enc } : {}),
      ...(row.refresh_token_enc ? { refreshTokenEnc: row.refresh_token_enc } : {}),
      ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
      scopes,
      ...(row.last_sync_at ? { lastSyncAt: row.last_sync_at } : {}),
      updatedAt: row.updated_at,
    }
  }

  clearMlConnection(id: string = DEFAULT_ML_CONNECTION_ID): void {
    this.db.prepare('DELETE FROM ml_connections WHERE id = ?').run(id)
  }

  getMlConnectionStatus(options: {
    siteId: CountrySite
    isConfigured: boolean
    now?: number
  }): MlConnectionStatus {
    const conn = this.getMlConnection()
    const now = options.now ?? Date.now()

    if (!conn || !conn.accessTokenEnc) {
      return {
        connected: false,
        siteId: options.siteId,
        scopes: [],
        tokenHealth: options.isConfigured ? 'expired' : 'missing',
      }
    }

    const expiresMs = conn.expiresAt ? Date.parse(conn.expiresAt) : 0
    const remainingMs = expiresMs - now
    const tokenHealth: MlConnectionStatus['tokenHealth'] =
      remainingMs <= 0 ? 'expired' : remainingMs < EXPIRING_SOON_MS ? 'expiring' : 'ok'

    return {
      connected: tokenHealth !== 'expired',
      siteId: conn.siteId,
      ...(conn.nickname ? { nickname: conn.nickname } : {}),
      ...(conn.expiresAt ? { expiresAt: conn.expiresAt } : {}),
      scopes: conn.scopes,
      tokenHealth,
      ...(conn.lastSyncAt ? { lastSyncAt: conn.lastSyncAt } : {}),
    }
  }

  saveOAuthState(state: string, codeVerifier: string, createdAt = new Date().toISOString()): void {
    this.db
      .prepare(
        'INSERT INTO ml_oauth_states (state, code_verifier, created_at, used) VALUES (?, ?, ?, 0)',
      )
      .run(state, codeVerifier, createdAt)
  }

  getUnusedOAuthStates(): MlOAuthStateRow[] {
    const rows = this.db
      .prepare('SELECT state, code_verifier, created_at, used FROM ml_oauth_states WHERE used = 0')
      .all() as Array<{ state: string; code_verifier: string; created_at: string; used: number }>
    return rows.map((row) => ({
      state: row.state,
      codeVerifier: row.code_verifier,
      createdAt: row.created_at,
      used: Boolean(row.used),
    }))
  }

  markOAuthStateUsed(state: string): void {
    this.db.prepare('UPDATE ml_oauth_states SET used = 1 WHERE state = ?').run(state)
  }

  pruneExpiredOAuthStates(maxAgeMs: number, now = Date.now()): void {
    const cutoff = new Date(now - maxAgeMs).toISOString()
    this.db.prepare('DELETE FROM ml_oauth_states WHERE created_at < ? OR used = 1').run(cutoff)
  }

  // ---------------------------------------------------------------------------
  // Webhook deduplication
  // ---------------------------------------------------------------------------

  hasWebhookEvent(eventId: string): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM webhook_events WHERE event_id = ?')
      .get(eventId)
    return row !== undefined
  }

  recordWebhookEventIfNew(eventId: string, topic: string, resource: string): boolean {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO webhook_events (event_id, topic, resource, received_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(eventId, topic, resource, new Date().toISOString())
    return res.changes > 0
  }

  // ---------------------------------------------------------------------------
  // Orders & Packs (post-sale context)
  // ---------------------------------------------------------------------------

  upsertOrder(order: OrderRecord): OrderRecord {
    this.db
      .prepare(
        `INSERT INTO orders (
           order_id, pack_id, item_id, ml_item_id, buyer_id, buyer_nickname,
           seller_id, status, total_amount, currency, sold_at, updated_at
         ) VALUES (
           @orderId, @packId, @itemId, @mlItemId, @buyerId, @buyerNickname,
           @sellerId, @status, @totalAmount, @currency, @soldAt, @updatedAt
         )
         ON CONFLICT(order_id) DO UPDATE SET
           pack_id = excluded.pack_id,
           item_id = COALESCE(excluded.item_id, orders.item_id),
           ml_item_id = COALESCE(excluded.ml_item_id, orders.ml_item_id),
           buyer_id = COALESCE(excluded.buyer_id, orders.buyer_id),
           buyer_nickname = COALESCE(excluded.buyer_nickname, orders.buyer_nickname),
           seller_id = COALESCE(excluded.seller_id, orders.seller_id),
           status = excluded.status,
           total_amount = excluded.total_amount,
           currency = excluded.currency,
           updated_at = excluded.updated_at`,
      )
      .run({
        orderId: order.orderId,
        packId: order.packId,
        itemId: order.itemId ?? null,
        mlItemId: order.mlItemId ?? null,
        buyerId: order.buyerId ?? null,
        buyerNickname: order.buyerNickname ?? null,
        sellerId: order.sellerId ?? null,
        status: order.status,
        totalAmount: order.totalAmount,
        currency: order.currency,
        soldAt: order.soldAt,
        updatedAt: order.updatedAt,
      })
    return order
  }

  findOrderById(orderId: string): OrderRecord | undefined {
    const row = this.db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId) as
      | RawOrderRow
      | undefined
    return row ? mapOrderRow(row) : undefined
  }

  findOrderByPackId(packId: string): OrderRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM orders WHERE pack_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(packId) as RawOrderRow | undefined
    return row ? mapOrderRow(row) : undefined
  }

  listOrders(filter?: { itemId?: string; packId?: string }): OrderRecord[] {
    if (filter?.packId && filter?.itemId) {
      const rows = this.db
        .prepare('SELECT * FROM orders WHERE pack_id = ? AND item_id = ? ORDER BY sold_at DESC')
        .all(filter.packId, filter.itemId) as RawOrderRow[]
      return rows.map(mapOrderRow)
    }
    if (filter?.packId) {
      const rows = this.db
        .prepare('SELECT * FROM orders WHERE pack_id = ? ORDER BY sold_at DESC')
        .all(filter.packId) as RawOrderRow[]
      return rows.map(mapOrderRow)
    }
    if (filter?.itemId) {
      const rows = this.db
        .prepare('SELECT * FROM orders WHERE item_id = ? ORDER BY sold_at DESC')
        .all(filter.itemId) as RawOrderRow[]
      return rows.map(mapOrderRow)
    }
    const rows = this.db.prepare('SELECT * FROM orders ORDER BY sold_at DESC').all() as RawOrderRow[]
    return rows.map(mapOrderRow)
  }

  // ---------------------------------------------------------------------------
  // Post-sale messages & threads
  // ---------------------------------------------------------------------------

  upsertPostSaleMessage(message: PostSaleMessage): PostSaleMessage {
    this.db
      .prepare(
        `INSERT INTO post_sale_messages (
           id, pack_id, order_id, item_id, ml_item_id, ml_message_id,
           from_user_id, to_user_id, direction, text, status, block_reasons,
           created_at, read_at
         ) VALUES (
           @id, @packId, @orderId, @itemId, @mlItemId, @mlMessageId,
           @fromUserId, @toUserId, @direction, @text, @status, @blockReasons,
           @createdAt, @readAt
         )
         ON CONFLICT(id) DO UPDATE SET
           order_id = COALESCE(excluded.order_id, post_sale_messages.order_id),
           item_id = COALESCE(excluded.item_id, post_sale_messages.item_id),
           ml_item_id = COALESCE(excluded.ml_item_id, post_sale_messages.ml_item_id),
           ml_message_id = COALESCE(excluded.ml_message_id, post_sale_messages.ml_message_id),
           text = excluded.text,
           status = excluded.status,
           block_reasons = excluded.block_reasons,
           read_at = COALESCE(excluded.read_at, post_sale_messages.read_at)`,
      )
      .run({
        id: message.id,
        packId: message.packId,
        orderId: message.orderId ?? null,
        itemId: message.itemId ?? null,
        mlItemId: message.mlItemId ?? null,
        mlMessageId: message.mlMessageId ?? null,
        fromUserId: message.fromUserId,
        toUserId: message.toUserId,
        direction: message.direction,
        text: message.text,
        status: message.status,
        blockReasons: JSON.stringify(message.blockReasons ?? []),
        createdAt: message.createdAt,
        readAt: message.readAt ?? null,
      })
    return message
  }

  findPostSaleMessageByMlId(mlMessageId: string): PostSaleMessage | undefined {
    const row = this.db
      .prepare('SELECT * FROM post_sale_messages WHERE ml_message_id = ?')
      .get(mlMessageId) as RawPostSaleMessageRow | undefined
    return row ? mapPostSaleMessageRow(row) : undefined
  }

  listPostSaleMessages(filter?: {
    packId?: string
    itemId?: string
    limit?: number
  }): PostSaleMessage[] {
    const limit = filter?.limit ?? 200
    if (filter?.packId && filter?.itemId) {
      const rows = this.db
        .prepare(
          'SELECT * FROM post_sale_messages WHERE pack_id = ? AND item_id = ? ORDER BY created_at ASC, rowid ASC LIMIT ?',
        )
        .all(filter.packId, filter.itemId, limit) as RawPostSaleMessageRow[]
      return rows.map(mapPostSaleMessageRow)
    }
    if (filter?.packId) {
      const rows = this.db
        .prepare(
          'SELECT * FROM post_sale_messages WHERE pack_id = ? ORDER BY created_at ASC, rowid ASC LIMIT ?',
        )
        .all(filter.packId, limit) as RawPostSaleMessageRow[]
      return rows.map(mapPostSaleMessageRow)
    }
    if (filter?.itemId) {
      const rows = this.db
        .prepare(
          'SELECT * FROM post_sale_messages WHERE item_id = ? ORDER BY created_at ASC, rowid ASC LIMIT ?',
        )
        .all(filter.itemId, limit) as RawPostSaleMessageRow[]
      return rows.map(mapPostSaleMessageRow)
    }
    const rows = this.db
      .prepare('SELECT * FROM post_sale_messages ORDER BY created_at ASC, rowid ASC LIMIT ?')
      .all(limit) as RawPostSaleMessageRow[]
    return rows.map(mapPostSaleMessageRow)
  }

  listPostSaleThreads(filter?: { packId?: string; itemId?: string }): PostSaleThread[] {
    const messages = this.listPostSaleMessages({
      ...(filter?.packId ? { packId: filter.packId } : {}),
      ...(filter?.itemId ? { itemId: filter.itemId } : {}),
      limit: 500,
    })
    const orders = this.listOrders(filter)

    const packIds = new Set<string>()
    for (const msg of messages) packIds.add(msg.packId)
    for (const order of orders) packIds.add(order.packId)

    const threads: PostSaleThread[] = []
    for (const packId of packIds) {
      const packMsgs = messages.filter((m) => m.packId === packId)
      const order = orders.find((o) => o.packId === packId) ?? this.findOrderByPackId(packId)
      const firstInbound = packMsgs.find((m) => m.direction === 'inbound')
      const firstOutbound = packMsgs.find((m) => m.direction === 'outbound')
      const lastMsg = packMsgs[packMsgs.length - 1]
      const buyerId = order?.buyerId ?? firstInbound?.fromUserId ?? firstOutbound?.toUserId
      const sellerId = order?.sellerId ?? firstOutbound?.fromUserId ?? firstInbound?.toUserId
      const unreadCount = packMsgs.filter((m) => m.direction === 'inbound' && !m.readAt).length

      threads.push({
        packId,
        ...(order?.orderId ?? packMsgs[0]?.orderId
          ? { orderId: order?.orderId ?? packMsgs[0]?.orderId }
          : {}),
        ...(order?.itemId ?? packMsgs[0]?.itemId
          ? { itemId: order?.itemId ?? packMsgs[0]?.itemId }
          : {}),
        ...(order?.mlItemId ?? packMsgs[0]?.mlItemId
          ? { mlItemId: order?.mlItemId ?? packMsgs[0]?.mlItemId }
          : {}),
        ...(buyerId ? { buyerId } : {}),
        ...(order?.buyerNickname ? { buyerNickname: order.buyerNickname } : {}),
        ...(sellerId ? { sellerId } : {}),
        unreadCount,
        ...(lastMsg ? { lastMessageAt: lastMsg.createdAt } : {}),
        messages: packMsgs,
      })
    }

    threads.sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''))
    return threads
  }

  // ---------------------------------------------------------------------------
  // Product reviews cache (read-only)
  // ---------------------------------------------------------------------------

  saveItemReviewsCache(reviews: ItemReviewsResponse): ItemReviewsResponse {
    this.db
      .prepare(
        `INSERT INTO item_reviews_cache (item_id, ml_item_id, payload_json, fetched_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           ml_item_id = excluded.ml_item_id,
           payload_json = excluded.payload_json,
           fetched_at = excluded.fetched_at`,
      )
      .run(reviews.itemId, reviews.mlItemId, JSON.stringify(reviews), reviews.fetchedAt)
    return reviews
  }

  getItemReviewsCache(itemId: string): ItemReviewsResponse | undefined {
    const row = this.db
      .prepare('SELECT payload_json FROM item_reviews_cache WHERE item_id = ?')
      .get(itemId) as { payload_json: string } | undefined
    if (!row) return undefined
    try {
      return JSON.parse(row.payload_json) as ItemReviewsResponse
    } catch {
      return undefined
    }
  }

  // ---------------------------------------------------------------------------
  // Snapshot for panel (`GET /api/state`)
  // ---------------------------------------------------------------------------

  getSnapshot(mlOptions?: { siteId: CountrySite; isConfigured: boolean }): PanelSnapshot {
    const room = this.getActiveRoom()
    const items = this.listItems(room.id)
    const questions = this.listQuestions(200)
    const activeItemId =
      this.activeItemId && items.some((i) => i.id === this.activeItemId)
        ? this.activeItemId
        : (items[0]?.id ?? null)

    const latestEval = activeItemId ? this.getLatestEvaluation(activeItemId) : undefined
    const evaluation: PanelEvaluationView | null = latestEval
      ? toPanelEvaluationView(latestEval)
      : null

    const policy = this.getPolicyForItem(activeItemId)
    const ml = this.getMlConnectionStatus({
      siteId: mlOptions?.siteId ?? 'MLA',
      isConfigured: mlOptions?.isConfigured ?? false,
    })

    return {
      roomId: room.id,
      roomName: room.name,
      items,
      questions,
      activeItemId,
      evaluation,
      policy,
      ml,
      updatedAt: new Date().toISOString(),
    }
  }
}

export function toPanelEvaluationView(evaluation: EvaluationResult): PanelEvaluationView {
  return {
    itemId: evaluation.itemId,
    listPrice: evaluation.net.listPrice,
    suggestedPrice: evaluation.suggestedPrice,
    netPerUnit: evaluation.net.netPerUnit,
    totalFees: evaluation.net.totalFees,
    currency: evaluation.currency,
    confidence: evaluation.confidence,
    rationale: evaluation.rationale,
    comparableCount: evaluation.comparableCount,
    priceRange: evaluation.priceRange,
    fees: evaluation.net.fees,
    ...(evaluation.recommendedChannel ? { recommendedChannel: evaluation.recommendedChannel } : {}),
    ...(evaluation.directNet ? { directNet: evaluation.directNet } : {}),
    ...(evaluation.fbWaKit ? { fbWaKit: evaluation.fbWaKit } : {}),
    updatedAt: evaluation.createdAt,
  }
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

interface RawItemRow {
  id: string
  room_id: string
  name: string
  description: string | null
  brand: string | null
  model: string | null
  condition: string
  quantity: number
  status: string
  price: number | null
  ml_item_id: string | null
  ml_permalink: string | null
  image_url: string | null
  bbox_json: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

function mapItemRow(row: RawItemRow): RoomItem {
  let bbox: BoundingBox | undefined
  if (row.bbox_json) {
    try {
      bbox = JSON.parse(row.bbox_json) as BoundingBox
    } catch {
      bbox = undefined
    }
  }
  return {
    id: row.id,
    roomId: row.room_id,
    name: row.name,
    ...(row.description ? { description: row.description } : {}),
    ...(row.brand ? { brand: row.brand } : {}),
    ...(row.model ? { model: row.model } : {}),
    condition: (row.condition === 'new' ? 'new' : 'used') as ItemCondition,
    quantity: row.quantity,
    status: row.status as ItemStatus,
    ...(row.price !== null ? { price: row.price } : {}),
    ...(row.ml_item_id ? { mlItemId: row.ml_item_id } : {}),
    ...(row.ml_permalink ? { mlPermalink: row.ml_permalink } : {}),
    ...(row.image_url ? { imageUrl: row.image_url } : {}),
    ...(bbox ? { bbox } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

interface RawQuestionRow {
  id: string
  item_id: string
  ml_question_id: string | null
  text: string
  asker: string | null
  status: string
  draft: string | null
  answer: string | null
  block_reasons: string
  received_at: string
  answered_at: string | null
}

function mapQuestionRow(row: RawQuestionRow): BuyerQuestion {
  let blockReasons: BlockReason[] = []
  try {
    const parsed = JSON.parse(row.block_reasons) as unknown
    if (Array.isArray(parsed)) blockReasons = parsed as BlockReason[]
  } catch {
    blockReasons = []
  }
  return {
    id: row.id,
    itemId: row.item_id,
    ...(row.ml_question_id ? { mlQuestionId: row.ml_question_id } : {}),
    text: row.text,
    ...(row.asker ? { asker: row.asker } : {}),
    status: row.status as BuyerQuestion['status'],
    ...(row.draft ? { draft: row.draft } : {}),
    ...(row.answer ? { answer: row.answer } : {}),
    ...(row.answered_at ? { answeredAt: row.answered_at } : {}),
    receivedAt: row.received_at,
    blockReasons,
  }
}

interface RawPolicyRow {
  id: string
  item_id: string | null
  floor_price: number
  target_price: number
  max_auto_discount_pct: number
  min_margin_pct: number
  auto_reply: number
  tone: string
  blocked_terms_json: string
  updated_at: string
}

function mapPolicyRow(row: RawPolicyRow): NegotiationPolicy {
  let blockedTerms: string[] = []
  try {
    const parsed = JSON.parse(row.blocked_terms_json) as unknown
    if (Array.isArray(parsed)) blockedTerms = parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    blockedTerms = []
  }
  return {
    itemId: row.item_id,
    floorPrice: row.floor_price,
    targetPrice: row.target_price,
    maxAutoDiscountPct: row.max_auto_discount_pct,
    minMarginPct: row.min_margin_pct,
    autoReply: Boolean(row.auto_reply),
    tone: row.tone as NegotiationTone,
    blockedTerms,
    updatedAt: row.updated_at,
  }
}

interface RawMlConnectionRow {
  id: string
  site_id: string
  user_id: string | null
  nickname: string | null
  access_token_enc: string | null
  refresh_token_enc: string | null
  expires_at: string | null
  scopes: string
  last_sync_at: string | null
  updated_at: string
}

interface RawOrderRow {
  order_id: string
  pack_id: string
  item_id: string | null
  ml_item_id: string | null
  buyer_id: string | null
  buyer_nickname: string | null
  seller_id: string | null
  status: string
  total_amount: number
  currency: string
  sold_at: string
  updated_at: string
}

function mapOrderRow(row: RawOrderRow): OrderRecord {
  return {
    orderId: row.order_id,
    packId: row.pack_id,
    ...(row.item_id ? { itemId: row.item_id } : {}),
    ...(row.ml_item_id ? { mlItemId: row.ml_item_id } : {}),
    ...(row.buyer_id ? { buyerId: row.buyer_id } : {}),
    ...(row.buyer_nickname ? { buyerNickname: row.buyer_nickname } : {}),
    ...(row.seller_id ? { sellerId: row.seller_id } : {}),
    status: row.status as OrderStatus,
    totalAmount: row.total_amount,
    currency: row.currency as OrderRecord['currency'],
    soldAt: row.sold_at,
    updatedAt: row.updated_at,
  }
}

interface RawPostSaleMessageRow {
  id: string
  pack_id: string
  order_id: string | null
  item_id: string | null
  ml_item_id: string | null
  ml_message_id: string | null
  from_user_id: string
  to_user_id: string
  direction: string
  text: string
  status: string
  block_reasons: string
  created_at: string
  read_at: string | null
}

function mapPostSaleMessageRow(row: RawPostSaleMessageRow): PostSaleMessage {
  let blockReasons: BlockReason[] = []
  try {
    const parsed = JSON.parse(row.block_reasons) as unknown
    if (Array.isArray(parsed)) blockReasons = parsed as BlockReason[]
  } catch {
    blockReasons = []
  }
  return {
    id: row.id,
    packId: row.pack_id,
    ...(row.order_id ? { orderId: row.order_id } : {}),
    ...(row.item_id ? { itemId: row.item_id } : {}),
    ...(row.ml_item_id ? { mlItemId: row.ml_item_id } : {}),
    ...(row.ml_message_id ? { mlMessageId: row.ml_message_id } : {}),
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    direction: row.direction as PostSaleMessageDirection,
    text: row.text,
    status: row.status as PostSaleMessageStatus,
    blockReasons,
    createdAt: row.created_at,
    ...(row.read_at ? { readAt: row.read_at } : {}),
  }
}
