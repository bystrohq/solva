import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ItemReviewsResponse,
  PostSaleMessage,
  PostSaleThread,
  SseEvent,
} from '@solva/shared'
import { createAppRuntime } from '../src/app.js'
import type { AppRuntime } from '../src/app.js'
import type { FetchLike } from '../src/contracts.js'
import { parseEnv } from '../src/env.js'
import { subscribe } from '../src/lib/bus.js'
import { encryptToken } from '../src/lib/crypto.js'
import {
  createMlService,
  ingestMlOrder,
  normalizeMlMessage,
  parsePackResource,
} from '../src/ml/index.js'
import { ServerStore } from '../src/store.js'

const TEST_ENCRYPTION_KEY = randomBytes(32).toString('base64')

function makeTestEnv() {
  return parseEnv({
    NODE_ENV: 'test',
    ML_CLIENT_ID: 'ml-client-test',
    ML_CLIENT_SECRET: 'ml-secret-test',
    ML_SITE_ID: 'MLA',
    ML_REDIRECT_URI: 'http://localhost:3456/api/ml/callback',
    ML_POLL_INTERVAL_MS: 8000,
    ML_ORDERS_POLL_INTERVAL_MS: 30_000,
    ML_MESSAGES_POLL_INTERVAL_MS: 15_000,
    ML_REVIEWS_CACHE_TTL_MS: 300_000,
    TOKEN_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
  })
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function seedMlConnection(
  store: ServerStore,
  options: {
    userId?: string
    nickname?: string
    accessToken?: string
    refreshToken?: string
    expiresAt?: string
  } = {},
) {
  const nowIso = new Date().toISOString()
  store.saveMlConnection({
    siteId: 'MLA',
    userId: options.userId ?? '998877',
    nickname: options.nickname ?? 'SELLER.TEST',
    accessTokenEnc: encryptToken(options.accessToken ?? 'APP_USR-valid-token', TEST_ENCRYPTION_KEY),
    refreshTokenEnc: encryptToken(options.refreshToken ?? 'TG-valid-refresh', TEST_ENCRYPTION_KEY),
    expiresAt: options.expiresAt ?? new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
    scopes: ['offline_access', 'read', 'write'],
    updatedAt: nowIso,
  })
}

describe('Issue #15: Orders/Packs, Post-Sale Messaging, Read-Only Reviews & Broker Hardening', () => {
  let store: ServerStore
  let events: SseEvent[]
  let unsubscribe: () => void
  let activeRuntime: AppRuntime | null = null

  beforeEach(() => {
    store = new ServerStore(undefined, { seedDemo: true })
    events = []
    unsubscribe = subscribe((event) => {
      events.push(event)
    })
  })

  afterEach(() => {
    activeRuntime?.stop()
    activeRuntime = null
    unsubscribe()
    store.close()
  })

  // -------------------------------------------------------------------------
  // 1. Orders / Packs persistence & 2-min lookback (B8)
  // -------------------------------------------------------------------------

  describe('Orders/Packs persistence & 2-minute overlap lookback (B8)', () => {
    it('persists OrderRecord with pack_id and with pack_id: null fallback to order.id, emitting item:sold only once', () => {
      store.updateItem('itm-sillon', { mlItemId: 'MLA100100100', status: 'published' })
      store.updateItem('itm-lampara', { mlItemId: 'MLA200200200', status: 'published' })
      seedMlConnection(store, { userId: '998877' })

      // Case 1: explicit pack_id
      const sold1 = ingestMlOrder(
        {
          id: 500001,
          pack_id: 700001,
          status: 'paid',
          total_amount: 320_000,
          currency_id: 'ARS',
          date_closed: '2026-12-10T19:00:00.000Z',
          buyer: { id: 334455, nickname: 'COMPRADOR_UNO' },
          seller: { id: 998877, nickname: 'SELLER.TEST' },
          order_items: [{ item: { id: 'MLA100100100' }, unit_price: 320_000 }],
        },
        store,
        'MLA',
      )

      expect(sold1).toHaveLength(1)
      expect(store.findItem('itm-sillon')?.status).toBe('sold')
      const savedOrder1 = store.findOrderByPackId('700001')
      expect(savedOrder1).toMatchObject({
        orderId: '500001',
        packId: '700001',
        itemId: 'itm-sillon',
        mlItemId: 'MLA100100100',
        buyerId: '334455',
        buyerNickname: 'COMPRADOR_UNO',
        sellerId: '998877',
        status: 'paid',
        totalAmount: 320_000,
        currency: 'ARS',
      })

      // Repeat sync of same order MUST NOT emit a duplicate item:sold, but keeps OrderRecord persisted
      const soldAgain = ingestMlOrder(
        {
          id: 500001,
          pack_id: 700001,
          status: 'paid',
          total_amount: 320_000,
          currency_id: 'ARS',
          date_closed: '2026-12-10T19:00:00.000Z',
          buyer: { id: 334455, nickname: 'COMPRADOR_UNO' },
          seller: { id: 998877, nickname: 'SELLER.TEST' },
          order_items: [{ item: { id: 'MLA100100100' }, unit_price: 320_000 }],
        },
        store,
        'MLA',
      )
      expect(soldAgain).toHaveLength(0)
      expect(events.filter((e) => e.type === 'item:sold')).toHaveLength(1)

      // Case 2: pack_id: null falls back to order.id even if item is already marked sold locally
      store.updateItem('itm-lampara', { status: 'sold' })
      const sold2 = ingestMlOrder(
        {
          id: 500002,
          pack_id: null,
          status: 'paid',
          total_amount: 45_000,
          currency_id: 'ARS',
          date_created: '2026-12-10T19:05:00.000Z',
          buyer: { id: 667788, nickname: 'COMPRADOR_DOS' },
          order_items: [{ item: { id: 'MLA200200200' }, unit_price: 45_000 }],
        },
        store,
        'MLA',
      )

      expect(sold2).toHaveLength(0)
      const savedOrder2 = store.findOrderByPackId('500002')
      expect(savedOrder2).toMatchObject({
        orderId: '500002',
        packId: '500002',
        itemId: 'itm-lampara',
        mlItemId: 'MLA200200200',
        buyerId: '667788',
        buyerNickname: 'COMPRADOR_DOS',
        sellerId: '998877',
      })
      expect(events.filter((e) => e.type === 'item:sold')).toHaveLength(1)
    })

    it('pollOrdersOnce applies a 2-minute overlap lookback window on subsequent polls', async () => {
      const baseMs = Date.parse('2026-12-10T20:00:00.000Z')
      let fakeNow = baseMs
      seedMlConnection(store, {
        userId: '998877',
        expiresAt: new Date(baseMs + 5 * 60 * 60 * 1000).toISOString(),
      })

      const requestedFromParams: string[] = []
      const fetchFn: FetchLike = async (input) => {
        const url = new URL(String(input))
        if (url.pathname === '/orders/search') {
          requestedFromParams.push(url.searchParams.get('order.date_created.from') ?? '')
          return jsonResponse({ results: [] })
        }
        throw new Error(`Unexpected fetch: ${url.href}`)
      }

      const ml = createMlService({
        store,
        config: makeTestEnv(),
        fetchFn,
        now: () => fakeNow,
      })

      await ml.pollOrdersOnce()
      // First poll looks back 24h
      expect(requestedFromParams[0]).toBe(new Date(baseMs - 24 * 60 * 60 * 1000).toISOString())

      // Advance clock by 30 seconds and poll again -> must overlap by 2 minutes from previous poll time
      fakeNow += 30_000
      await ml.pollOrdersOnce()
      expect(requestedFromParams[1]).toBe(new Date(baseMs - 120_000).toISOString())
    })
  })

  // -------------------------------------------------------------------------
  // 2. Post-Sale Messaging (Poller, Webhook, REST API, Guardrails)
  // -------------------------------------------------------------------------

  describe('Post-sale messaging (poller, webhooks, REST endpoints, 350-char & anti-ban)', () => {
    it('parses pack resource formats and normalizes raw ML messages cleanly', () => {
      expect(parsePackResource('/packs/20001/sellers/998877')).toEqual({
        packId: '20001',
        sellerId: '998877',
      })
      expect(parsePackResource('/messages/packs/20002/sellers/998877?tag=post_sale')).toEqual({
        packId: '20002',
        sellerId: '998877',
      })
      expect(parsePackResource('/messages/999999')).toBeNull()

      const inbound = normalizeMlMessage(
        {
          id: 'ml-msg-1',
          from: { user_id: 334455 },
          to: [{ user_id: 998877 }],
          text: { plain: 'Hola, ¿cuándo despachan?' },
          message_date: { received: '2026-12-10T18:30:00.000-03:00' },
        },
        { packId: '20001', sellerId: '998877' },
      )
      expect(inbound).toMatchObject({
        id: 'msg-ml-msg-1',
        packId: '20001',
        mlMessageId: 'ml-msg-1',
        fromUserId: '334455',
        toUserId: '998877',
        direction: 'inbound',
        status: 'received',
        text: 'Hola, ¿cuándo despachan?',
        createdAt: '2026-12-10T21:30:00.000Z',
      })
    })

    it('pollMessagesOnce reads /messages/unread and /messages/packs/...?mark_as_read=false, deduplicates, and backs off on 429', async () => {
      seedMlConnection(store, { userId: '998877' })
      store.upsertOrder({
        orderId: 'ord-10',
        packId: 'pack-10',
        itemId: 'itm-sillon',
        mlItemId: 'MLA100100100',
        buyerId: '334455',
        buyerNickname: 'MARIA_BUYER',
        sellerId: '998877',
        status: 'paid',
        totalAmount: 320_000,
        currency: 'ARS',
        soldAt: '2026-12-10T18:00:00.000Z',
        updatedAt: '2026-12-10T18:00:00.000Z',
      })

      let mode: 'ok' | 'rate_limited' = 'ok'
      const visitedUrls: string[] = []

      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        visitedUrls.push(url)
        if (url === 'https://api.mercadolibre.com/messages/unread?role=seller&tag=post_sale') {
          if (mode === 'rate_limited') {
            return jsonResponse({ message: 'too many requests' }, 429, { 'retry-after': '25' })
          }
          return jsonResponse({
            user_id: 998877,
            results: [{ resource: '/packs/pack-10/sellers/998877', count: 1 }],
          })
        }
        if (
          url ===
          'https://api.mercadolibre.com/messages/packs/pack-10/sellers/998877?tag=post_sale&mark_as_read=false'
        ) {
          return jsonResponse({
            messages: [
              {
                id: 'm-101',
                from: { user_id: 334455 },
                to: { user_id: 998877 },
                text: '¿Se puede retirar hoy a la tarde?',
                message_date: { received: '2026-12-10T19:10:00.000Z' },
              },
              {
                id: 'm-102',
                from: { user_id: 998877 },
                to: { user_id: 334455 },
                text: 'Sí, a partir de las 17 hs sin problema.',
                message_date: { created: '2026-12-10T19:12:00.000Z' },
              },
            ],
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeTestEnv(),
        fetchFn,
        baseRetryDelayMs: 0,
      })

      const count1 = await ml.pollMessagesOnce()
      expect(count1).toBe(2)
      expect(visitedUrls).toContain(
        'https://api.mercadolibre.com/messages/packs/pack-10/sellers/998877?tag=post_sale&mark_as_read=false',
      )

      const receivedEvents = events.filter((e) => e.type === 'message:received')
      expect(receivedEvents).toHaveLength(1)
      if (receivedEvents[0]?.type === 'message:received') {
        expect(receivedEvents[0].data.message.mlMessageId).toBe('m-101')
        expect(receivedEvents[0].data.message.itemId).toBe('itm-sillon')
      }

      // Second poll deduplicates both messages
      const count2 = await ml.pollMessagesOnce()
      expect(count2).toBe(0)
      expect(events.filter((e) => e.type === 'message:received')).toHaveLength(1)

      // 429 triggers backoff honoring Retry-After
      mode = 'rate_limited'
      const count3 = await ml.pollMessagesOnce()
      expect(count3).toBe(0)
      expect(ml.poller.getMessagesDelayMs()).toBeGreaterThanOrEqual(25_000)
    })

    it('handles webhook topic=messages for both /packs/... and /messages/{id} resources', async () => {
      seedMlConnection(store, { userId: '998877' })

      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (
          url ===
          'https://api.mercadolibre.com/messages/packs/pack-wh-1/sellers/998877?tag=post_sale&mark_as_read=false'
        ) {
          return jsonResponse({
            messages: [
              {
                id: 'wh-msg-1',
                from: { user_id: 112233 },
                to: { user_id: 998877 },
                text: 'Mensaje por pack resource',
                message_date: { received: '2026-12-10T20:00:00.000Z' },
              },
            ],
          })
        }
        if (url === 'https://api.mercadolibre.com/messages/wh-msg-2?tag=post_sale') {
          return jsonResponse({
            id: 'wh-msg-2',
            from: { user_id: 445566 },
            to: { user_id: 998877 },
            text: { plain: 'Mensaje por ID directo' },
            message_date: { received: '2026-12-10T20:05:00.000Z' },
            message_resources: [{ id: 'pack-wh-2', name: 'packs' }],
          })
        }
        if (
          url ===
          'https://api.mercadolibre.com/messages/packs/pack-wh-2/sellers/998877?tag=post_sale&mark_as_read=false'
        ) {
          return jsonResponse({
            messages: [
              {
                id: 'wh-msg-2',
                from: { user_id: 445566 },
                to: { user_id: 998877 },
                text: { plain: 'Mensaje por ID directo' },
                message_date: { received: '2026-12-10T20:05:00.000Z' },
              },
            ],
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({ store, config: makeTestEnv(), fetchFn })

      const res1 = await ml.handleWebhook({
        _id: 'evt-msg-pack',
        resource: '/packs/pack-wh-1/sellers/998877',
        user_id: 998877,
        topic: 'messages',
      })
      expect(res1).toEqual({ accepted: true, duplicate: false })
      expect(store.findPostSaleMessageByMlId('wh-msg-1')?.text).toBe('Mensaje por pack resource')

      const res2 = await ml.handleWebhook({
        _id: 'evt-msg-id',
        resource: '/messages/wh-msg-2',
        user_id: 998877,
        topic: 'messages',
      })
      expect(res2).toEqual({ accepted: true, duplicate: false })
      expect(store.findPostSaleMessageByMlId('wh-msg-2')?.packId).toBe('pack-wh-2')
      expect(store.findPostSaleMessageByMlId('wh-msg-2')?.text).toBe('Mensaje por ID directo')
    })

    it('wires GET /api/messages, GET /api/messages/:packId, and POST /api/messages/:packId/reply with 350-char + anti-ban guardrails', async () => {
      seedMlConnection(store, { userId: '998877' })
      store.upsertOrder({
        orderId: 'ord-rest-1',
        packId: 'pack-rest-1',
        itemId: 'itm-sillon',
        mlItemId: 'MLA100100100',
        buyerId: '334455',
        buyerNickname: 'LUCAS_AR',
        sellerId: '998877',
        status: 'paid',
        totalAmount: 320_000,
        currency: 'ARS',
        soldAt: '2026-12-10T18:00:00.000Z',
        updatedAt: '2026-12-10T18:00:00.000Z',
      })

      const postedToMl: Array<{ url: string; body: Record<string, unknown> }> = []
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = (init?.method ?? 'GET').toUpperCase()

        if (
          method === 'GET' &&
          url ===
            'https://api.mercadolibre.com/messages/packs/pack-rest-1/sellers/998877?tag=post_sale&mark_as_read=false'
        ) {
          return jsonResponse({
            messages: [
              {
                id: 'ml-in-1',
                from: { user_id: 334455 },
                to: { user_id: 998877 },
                text: '¡Hola! ¿Tienen factura?',
                message_date: { received: '2026-12-10T19:30:00.000Z' },
              },
            ],
          })
        }

        if (
          method === 'POST' &&
          url ===
            'https://api.mercadolibre.com/messages/packs/pack-rest-1/sellers/998877?tag=post_sale'
        ) {
          const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          postedToMl.push({ url, body: parsedBody })
          return jsonResponse({
            id: 'ml-out-1',
            from: { user_id: 998877 },
            to: { user_id: 334455 },
            text: parsedBody.text,
            message_date: { created: '2026-12-10T19:35:00.000Z' },
          })
        }

        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      activeRuntime = createAppRuntime({ store, config: makeTestEnv(), fetchFn })

      // GET /api/messages/:packId syncs from ML
      const packRes = await activeRuntime.app.request('/api/messages/pack-rest-1')
      expect(packRes.status).toBe(200)
      expect(packRes.headers.get('cache-control')).toBe('no-store')
      const thread = (await packRes.json()) as PostSaleThread
      expect(thread.packId).toBe('pack-rest-1')
      expect(thread.buyerNickname).toBe('LUCAS_AR')
      expect(thread.messages).toHaveLength(1)
      expect(thread.messages[0]?.text).toBe('¡Hola! ¿Tienen factura?')

      // GET /api/messages returns threads + messages with cache-control: no-store
      const listRes = await activeRuntime.app.request('/api/messages?itemId=itm-sillon')
      expect(listRes.status).toBe(200)
      expect(listRes.headers.get('cache-control')).toBe('no-store')
      const listed = (await listRes.json()) as {
        threads: PostSaleThread[]
        messages: PostSaleMessage[]
      }
      expect(listed.threads).toHaveLength(1)
      expect(listed.messages).toHaveLength(1)

      // Anti-ban blocks obfuscated WhatsApp + phone BEFORE calling ML -> 422 contact_leak
      const leakRes = await activeRuntime.app.request('/api/messages/pack-rest-1/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: 'Escribime por w h a t s a p p al uno uno cinco cinco cinco cinco uno dos tres cuatro',
        }),
      })
      expect(leakRes.status).toBe(422)
      const leakBody = (await leakRes.json()) as {
        error: { code: string; details?: { reasons: string[] } }
      }
      expect(leakBody.error.code).toBe('contact_leak')
      expect(leakBody.error.details?.reasons).toEqual(expect.arrayContaining(['whatsapp', 'phone']))
      expect(postedToMl).toHaveLength(0)

      // Blocked message persisted & emitted via SSE message:sent
      const blockedSentEvent = events.find(
        (e) => e.type === 'message:sent' && e.data.message.status === 'blocked',
      )
      expect(blockedSentEvent).toBeDefined()

      // > 350 chars -> 400 message_too_long (NEVER calls ML)
      const longText = 'Hola, gracias por tu compra. '.repeat(15)
      expect(longText.length).toBeGreaterThan(350)
      const longRes = await activeRuntime.app.request('/api/messages/pack-rest-1/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: longText }),
      })
      expect(longRes.status).toBe(400)
      const longBody = (await longRes.json()) as { error: { code: string } }
      expect(longBody.error.code).toBe('message_too_long')
      expect(postedToMl).toHaveLength(0)

      // Missing buyer on unknown pack -> 409 missing_buyer
      const missingBuyerRes = await activeRuntime.app.request('/api/messages/pack-unknown/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Hola, te avisamos cuando despachemos.' }),
      })
      expect(missingBuyerRes.status).toBe(409)
      expect(((await missingBuyerRes.json()) as { error: { code: string } }).error.code).toBe(
        'missing_buyer',
      )

      // Clean reply <= 350 chars -> 200 sent, calls ML POST /messages/packs/... and emits message:sent
      const okRes = await activeRuntime.app.request('/api/messages/pack-rest-1/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Hola Lucas, emitimos factura C y despachamos hoy.' }),
      })
      expect(okRes.status).toBe(200)
      const sentMsg = (await okRes.json()) as PostSaleMessage
      expect(sentMsg.status).toBe('sent')
      expect(sentMsg.direction).toBe('outbound')
      expect(sentMsg.mlMessageId).toBe('ml-out-1')
      expect(postedToMl).toHaveLength(1)
      expect(postedToMl[0]?.body).toEqual({
        from: { user_id: '998877' },
        to: { user_id: '334455' },
        text: 'Hola Lucas, emitimos factura C y despachamos hoy.',
      })

      const sentEvent = events.find(
        (e) => e.type === 'message:sent' && e.data.message.mlMessageId === 'ml-out-1',
      )
      expect(sentEvent).toBeDefined()
    })
  })

  // -------------------------------------------------------------------------
  // 3. Strictly Read-Only Product Reviews
  // -------------------------------------------------------------------------

  describe('Read-only product reviews (GET /api/items/:id/reviews)', () => {
    it('fetches from ML with readOnly: true, caches in SQLite, refreshes on ?refresh=true, and handles 404/409/disconnected', async () => {
      store.updateItem('itm-sillon', { mlItemId: 'MLA888777666', status: 'published' })

      let mlReviewsCalls = 0
      let reviewsMode: 'ok' | '404' = 'ok'

      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/reviews/item/MLA888777666') {
          mlReviewsCalls += 1
          if (reviewsMode === '404') {
            return jsonResponse({ message: 'not found' }, 404)
          }
          return jsonResponse({
            paging: { total: 2, limit: 10, offset: 0 },
            rating_average: 4.5,
            rating_levels: {
              one_star: 0,
              two_star: 0,
              three_star: 0,
              four_star: 1,
              five_star: 1,
            },
            reviews: [
              {
                id: 901,
                rate: 5,
                title: 'Impecable',
                content: 'Tal cual las fotos, muy cómodo.',
                date_created: '2026-12-09T14:00:00.000-03:00',
                likes: 3,
                dislikes: 0,
                status: 'published',
              },
              {
                id: 902,
                rate: 4,
                title: 'Muy bueno',
                content: 'Llegó bien embalado.',
                date_created: '2026-12-10T10:00:00.000Z',
                likes: 1,
                dislikes: 0,
              },
            ],
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      activeRuntime = createAppRuntime({ store, config: makeTestEnv(), fetchFn })

      // 404 when item does not exist
      const notFoundRes = await activeRuntime.app.request('/api/items/itm-missing/reviews')
      expect(notFoundRes.status).toBe(404)

      // 409 when item has no mlItemId
      store.upsertItem({
        id: 'itm-unpublished-draft',
        roomId: 'room-living',
        name: 'Mesa ratona de madera',
        condition: 'used',
        quantity: 1,
        status: 'draft',
        createdAt: '2026-12-10T12:00:00.000Z',
        updatedAt: '2026-12-10T12:00:00.000Z',
      })
      const unpublishedRes = await activeRuntime.app.request('/api/items/itm-unpublished-draft/reviews')
      expect(unpublishedRes.status).toBe(409)
      expect(((await unpublishedRes.json()) as { error: { code: string } }).error.code).toBe(
        'not_published',
      )

      // Disconnected without cache -> returns clean empty readOnly response with source: 'disconnected'
      const disconnRes = await activeRuntime.app.request('/api/items/itm-sillon/reviews')
      expect(disconnRes.status).toBe(200)
      const disconnBody = (await disconnRes.json()) as ItemReviewsResponse
      expect(disconnBody.readOnly).toBe(true)
      expect(disconnBody.source).toBe('disconnected')
      expect(disconnBody.reviews).toEqual([])
      expect(mlReviewsCalls).toBe(0)

      // Connect ML -> fetches from ML and persists cache
      seedMlConnection(store)
      const firstRes = await activeRuntime.app.request('/api/items/itm-sillon/reviews')
      expect(firstRes.status).toBe(200)
      const firstBody = (await firstRes.json()) as ItemReviewsResponse
      expect(firstBody.readOnly).toBe(true)
      expect(firstBody.source).toBe('ml')
      expect(firstBody.ratingAverage).toBe(4.5)
      expect(firstBody.total).toBe(2)
      expect(firstBody.ratingLevels).toEqual({
        oneStar: 0,
        twoStar: 0,
        threeStar: 0,
        fourStar: 1,
        fiveStar: 1,
      })
      expect(firstBody.reviews).toHaveLength(2)
      expect(firstBody.reviews[0]?.dateCreated).toBe('2026-12-09T17:00:00.000Z')
      expect(mlReviewsCalls).toBe(1)

      // Second call hits SQLite cache (no ML call)
      const cachedRes = await activeRuntime.app.request('/api/items/itm-sillon/reviews')
      expect(cachedRes.status).toBe(200)
      const cachedBody = (await cachedRes.json()) as ItemReviewsResponse
      expect(cachedBody.source).toBe('cache')
      expect(cachedBody.readOnly).toBe(true)
      expect(mlReviewsCalls).toBe(1)

      // ?refresh=true bypasses cache and handles ML 404 cleanly as empty readOnly response
      reviewsMode = '404'
      const refreshRes = await activeRuntime.app.request('/api/items/itm-sillon/reviews?refresh=true')
      expect(refreshRes.status).toBe(200)
      const refreshBody = (await refreshRes.json()) as ItemReviewsResponse
      expect(refreshBody.readOnly).toBe(true)
      expect(refreshBody.source).toBe('ml')
      expect(refreshBody.reviews).toEqual([])
      expect(refreshBody.total).toBe(0)
      expect(mlReviewsCalls).toBe(2)

      // When disconnected after caching, serves cached data with source: 'cache'
      store.clearMlConnection()
      const staleRes = await activeRuntime.app.request('/api/items/itm-sillon/reviews?refresh=true')
      expect(staleRes.status).toBe(200)
      const staleBody = (await staleRes.json()) as ItemReviewsResponse
      expect(staleBody.readOnly).toBe(true)
      expect(staleBody.source).toBe('cache')
      expect(mlReviewsCalls).toBe(2)
    })
  })

  // -------------------------------------------------------------------------
  // 4. Broker Hardening (B4, B5, B6, B7)
  // -------------------------------------------------------------------------

  describe('Broker hardening (B4, B5, B6, B7)', () => {
    it('B4: duplicate reply returns 409 already_answered without calling ML twice', async () => {
      seedMlConnection(store)
      store.upsertQuestion({
        id: 'q-dup-1',
        itemId: 'itm-sillon',
        mlQuestionId: '777001',
        text: '¿Está disponible?',
        status: 'pending',
        receivedAt: new Date().toISOString(),
        blockReasons: [],
      })

      let postAnswerCalls = 0
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/answers' && init?.method === 'POST') {
          postAnswerCalls += 1
          return jsonResponse({ ok: true })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      activeRuntime = createAppRuntime({ store, config: makeTestEnv(), fetchFn })

      const first = await activeRuntime.app.request('/api/questions/q-dup-1/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: 'Sí, está disponible para entrega inmediata.' }),
      })
      expect(first.status).toBe(200)
      expect(postAnswerCalls).toBe(1)

      const second = await activeRuntime.app.request('/api/questions/q-dup-1/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: 'Respuesta duplicada' }),
      })
      expect(second.status).toBe(409)
      expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
        'already_answered',
      )
      expect(postAnswerCalls).toBe(1)
    })

    it('B5: expired 6h access token with valid refresh token still calls ML and auto-refreshes', async () => {
      // Access token expired 10 minutes ago, but refresh token is valid
      seedMlConnection(store, {
        accessToken: 'APP_USR-expired-6h',
        refreshToken: 'TG-still-valid-refresh',
        expiresAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      })

      store.upsertQuestion({
        id: 'q-b5-1',
        itemId: 'itm-sillon',
        mlQuestionId: '888001',
        text: '¿Hacés envío a Rosario?',
        status: 'pending',
        receivedAt: new Date().toISOString(),
        blockReasons: [],
      })

      let refreshCalls = 0
      let capturedAnswerAuth = ''

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/oauth/token') {
          refreshCalls += 1
          return jsonResponse({
            access_token: 'APP_USR-refreshed-b5',
            token_type: 'bearer',
            expires_in: 21600,
            refresh_token: 'TG-rotated-b5',
          })
        }
        if (url === 'https://api.mercadolibre.com/answers') {
          capturedAnswerAuth = new Headers(init?.headers).get('authorization') ?? ''
          return jsonResponse({ ok: true })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      activeRuntime = createAppRuntime({ store, config: makeTestEnv(), fetchFn })

      // Even though getMlConnectionStatus().connected is false (expired access token),
      // mlService.isConnected() is true so reply refreshes token and reaches ML!
      const res = await activeRuntime.app.request('/api/questions/q-b5-1/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: 'Sí, enviamos a Rosario por Mercado Envíos.' }),
      })
      expect(res.status).toBe(200)
      expect(refreshCalls).toBe(1)
      expect(capturedAnswerAuth).toBe('Bearer APP_USR-refreshed-b5')
    })

    it('B6: ML failure during autoReply falls back to status=drafted with safe draft instead of crashing', async () => {
      seedMlConnection(store)
      store.updateItem('itm-sillon', { mlItemId: 'MLA333222111', status: 'published' })
      store.savePolicy({
        itemId: 'itm-sillon',
        floorPrice: 240_000,
        targetPrice: 320_000,
        maxAutoDiscountPct: 15,
        minMarginPct: 20,
        autoReply: true,
        tone: 'friendly',
        blockedTerms: [],
        updatedAt: new Date().toISOString(),
      })

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/questions/991122') {
          return jsonResponse({
            id: 991122,
            item_id: 'MLA333222111',
            text: '¿Aceptás $280.000?',
            status: 'UNANSWERED',
            date_created: '2026-12-10T20:00:00.000Z',
            from: { id: 5050, nickname: 'JUAN_ML' },
          })
        }
        if (url === 'https://api.mercadolibre.com/answers' && init?.method === 'POST') {
          return jsonResponse({ message: 'upstream ML error' }, 502)
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      activeRuntime = createAppRuntime({ store, config: makeTestEnv(), fetchFn })

      // Webhook MUST succeed cleanly (200) and persist question as drafted rather than throwing
      const res = await activeRuntime.app.request('/api/ml/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          _id: 'wh-b6-1',
          resource: '/questions/991122',
          user_id: 998877,
          topic: 'questions',
        }),
      })
      expect(res.status).toBe(200)
      await activeRuntime.flushWebhooks()

      const saved = store.findQuestionByMlId('991122')
      expect(saved).toBeDefined()
      expect(saved?.status).toBe('drafted')
      expect(saved?.draft).toBeTruthy()
      expect(saved?.answer).toBeUndefined()

      const draftedEvent = events.find(
        (e) =>
          e.type === 'question:received' &&
          e.data.question.mlQuestionId === '991122' &&
          e.data.question.status === 'drafted',
      )
      expect(draftedEvent).toBeDefined()
    })

    it('B7: late ANSWERED and CLOSED_UNANSWERED webhooks store terminal status and skip onNewQuestion', async () => {
      seedMlConnection(store)
      store.updateItem('itm-sillon', { mlItemId: 'MLA777888999', status: 'published' })

      const onNewQuestion = vi.fn()
      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/questions/400001') {
          return jsonResponse({
            id: 400001,
            item_id: 'MLA777888999',
            text: '¿Viene con almohadones?',
            status: 'ANSWERED',
            date_created: '2026-12-10T17:00:00.000Z',
            answer: {
              text: 'Sí, incluye 3 almohadones.',
              date_created: '2026-12-10T17:05:00.000Z',
            },
            from: { id: 1010 },
          })
        }
        if (url === 'https://api.mercadolibre.com/questions/400002') {
          return jsonResponse({
            id: 400002,
            item_id: 'MLA777888999',
            text: 'Pregunta cerrada sin responder',
            status: 'CLOSED_UNANSWERED',
            date_created: '2026-12-10T16:00:00.000Z',
            from: { id: 2020 },
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeTestEnv(),
        fetchFn,
        onNewQuestion,
      })

      await ml.handleWebhook({
        _id: 'wh-b7-ans',
        resource: '/questions/400001',
        user_id: 998877,
        topic: 'questions',
      })
      await ml.handleWebhook({
        _id: 'wh-b7-closed',
        resource: '/questions/400002',
        user_id: 998877,
        topic: 'questions',
      })

      expect(onNewQuestion).not.toHaveBeenCalled()

      const answeredQ = store.findQuestionByMlId('400001')
      expect(answeredQ).toMatchObject({
        status: 'answered',
        answer: 'Sí, incluye 3 almohadones.',
        answeredAt: '2026-12-10T17:05:00.000Z',
      })

      const closedQ = store.findQuestionByMlId('400002')
      expect(closedQ?.status).toBe('expired')

      // Neither terminal status should have emitted question:received
      expect(events.filter((e) => e.type === 'question:received')).toHaveLength(0)
      expect(events.filter((e) => e.type === 'question:answered')).toHaveLength(1)
    })
  })
})
