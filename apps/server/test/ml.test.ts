import { createHash, randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BuyerQuestion, RoomItem, SseEvent } from '@vendetodo/shared'
import type { FetchLike } from '../src/contracts.js'
import { subscribe } from '../src/lib/bus.js'
import { decryptToken, encryptToken } from '../src/lib/crypto.js'
import { createMlService, resolveUsedCategoryId, sanitizeMlTitle } from '../src/ml/index.js'
import type { MlHttpError, MlServiceDeps } from '../src/ml/index.js'
import { ServerStore } from '../src/store.js'

const TEST_ENCRYPTION_KEY = randomBytes(32).toString('base64')

function makeConfig(
  overrides: Partial<NonNullable<MlServiceDeps['config']>> = {},
): NonNullable<MlServiceDeps['config']> {
  return {
    ML_CLIENT_ID: 'client-123',
    ML_CLIENT_SECRET: 'secret-456',
    ML_SITE_ID: 'MLA',
    ML_REDIRECT_URI: 'http://localhost:3456/api/ml/callback',
    ML_POLL_INTERVAL_MS: 8000,
    ML_ORDERS_POLL_INTERVAL_MS: 30_000,
    TOKEN_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    ...overrides,
  }
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function seedConnectedMl(
  store: ServerStore,
  options: {
    accessToken?: string
    refreshToken?: string
    expiresAt?: string
    userId?: string
    nickname?: string
  } = {},
) {
  const nowIso = new Date().toISOString()
  store.saveMlConnection({
    siteId: 'MLA',
    userId: options.userId ?? '998877',
    nickname: options.nickname ?? 'VENDEDOR.TEST',
    accessTokenEnc: encryptToken(options.accessToken ?? 'APP_USR-valid-token', TEST_ENCRYPTION_KEY),
    refreshTokenEnc: encryptToken(options.refreshToken ?? 'TG-refresh-1', TEST_ENCRYPTION_KEY),
    expiresAt: options.expiresAt ?? new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
    scopes: ['offline_access', 'read', 'write'],
    updatedAt: nowIso,
  })
}

async function createTinyTestPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r: 40, g: 140, b: 90 },
    },
  })
    .png()
    .toBuffer()
}

describe('Mercado Libre integration', () => {
  let store: ServerStore
  let events: SseEvent[]
  let unsubscribe: () => void

  beforeEach(() => {
    store = new ServerStore(undefined, { seedDemo: true })
    events = []
    unsubscribe = subscribe((ev) => {
      events.push(ev)
    })
  })

  afterEach(() => {
    unsubscribe()
    store.close()
  })

  // -------------------------------------------------------------------------
  // OAuth 2.0 + PKCE + Token Rotation
  // -------------------------------------------------------------------------

  describe('OAuth 2.0 + PKCE & token lifecycle', () => {
    it('generates S256 PKCE authorization URL matching stored verifier and site host', () => {
      const ml = createMlService({ store, config: makeConfig({ ML_SITE_ID: 'MLA' }) })
      const { url, state } = ml.buildAuthorizationUrl()

      const parsed = new URL(url)
      expect(parsed.origin + parsed.pathname).toBe(
        'https://auth.mercadolibre.com.ar/authorization',
      )
      expect(parsed.searchParams.get('response_type')).toBe('code')
      expect(parsed.searchParams.get('client_id')).toBe('client-123')
      expect(parsed.searchParams.get('redirect_uri')).toBe('http://localhost:3456/api/ml/callback')
      expect(parsed.searchParams.get('state')).toBe(state)
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256')
      expect(parsed.searchParams.get('scope')).toBe('offline_access read write')

      const states = store.getUnusedOAuthStates()
      expect(states).toHaveLength(1)
      const verifier = states[0]!.codeVerifier
      const expectedChallenge = createHash('sha256').update(verifier).digest('base64url')
      expect(parsed.searchParams.get('code_challenge')).toBe(expectedChallenge)

      // MLM and MLC hosts
      const mlm = createMlService({ store, config: makeConfig({ ML_SITE_ID: 'MLM' }) })
      expect(new URL(mlm.buildAuthorizationUrl().url).hostname).toBe('auth.mercadolibre.com.mx')

      const mlc = createMlService({ store, config: makeConfig({ ML_SITE_ID: 'MLC' }) })
      expect(new URL(mlc.buildAuthorizationUrl().url).hostname).toBe('auth.mercadolibre.com.cl')
    })

    it('rejects buildAuthorizationUrl with 400 ml_not_configured when credentials missing', () => {
      const ml = createMlService({
        store,
        config: makeConfig({ ML_CLIENT_ID: '', ML_CLIENT_SECRET: '' }),
      })
      expect(() => ml.buildAuthorizationUrl()).toThrowError(ml.MlHttpError)
      try {
        ml.buildAuthorizationUrl()
      } catch (err) {
        const mlErr = err as MlHttpError
        expect(mlErr.status).toBe(400)
        expect(mlErr.code).toBe('ml_not_configured')
      }
    })

    it('exchanges callback code, stores AES-256-GCM encrypted tokens in SQLite, and emits ml:status', async () => {
      let capturedTokenBody = ''
      let capturedMeAuth = ''

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/oauth/token') {
          capturedTokenBody = String(init?.body ?? '')
          return jsonResponse({
            access_token: 'APP_USR-fresh-access-1',
            token_type: 'bearer',
            expires_in: 21600,
            scope: 'offline_access read write',
            user_id: 555001,
            refresh_token: 'TG-fresh-refresh-1',
          })
        }
        if (url === 'https://api.mercadolibre.com/users/me') {
          const headers = new Headers(init?.headers)
          capturedMeAuth = headers.get('authorization') ?? ''
          return jsonResponse({
            id: 555001,
            nickname: 'PALERMO.CONSIGNA',
            site_id: 'MLA',
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({ store, config: makeConfig(), fetchFn })
      const { state } = ml.buildAuthorizationUrl()
      const savedVerifier = store.getUnusedOAuthStates()[0]!.codeVerifier

      const result = await ml.handleOAuthCallback('TG-auth-code-99', state)
      expect(result.ok).toBe(true)
      expect(result.siteId).toBe('MLA')
      expect(result.nickname).toBe('PALERMO.CONSIGNA')

      const params = new URLSearchParams(capturedTokenBody)
      expect(params.get('grant_type')).toBe('authorization_code')
      expect(params.get('code')).toBe('TG-auth-code-99')
      expect(params.get('code_verifier')).toBe(savedVerifier)
      expect(params.get('redirect_uri')).toBe('http://localhost:3456/api/ml/callback')
      expect(capturedMeAuth).toBe('Bearer APP_USR-fresh-access-1')

      // Tokens persisted encrypted in SQLite (never plaintext)
      const conn = store.getMlConnection()
      expect(conn).toBeDefined()
      expect(conn?.accessTokenEnc).toBeDefined()
      expect(conn?.refreshTokenEnc).toBeDefined()
      expect(conn?.accessTokenEnc).not.toContain('APP_USR-fresh-access-1')
      expect(conn?.refreshTokenEnc).not.toContain('TG-fresh-refresh-1')
      expect(conn?.accessTokenEnc?.startsWith('v1.')).toBe(true)
      expect(decryptToken(conn!.accessTokenEnc!, TEST_ENCRYPTION_KEY)).toBe(
        'APP_USR-fresh-access-1',
      )
      expect(decryptToken(conn!.refreshTokenEnc!, TEST_ENCRYPTION_KEY)).toBe('TG-fresh-refresh-1')

      // SSE ml:status emitted
      const statusEvent = events.find((e) => e.type === 'ml:status')
      expect(statusEvent).toBeDefined()
      if (statusEvent?.type === 'ml:status') {
        expect(statusEvent.data.status.connected).toBe(true)
        expect(statusEvent.data.status.nickname).toBe('PALERMO.CONSIGNA')
        expect(statusEvent.data.status.tokenHealth).toBe('ok')
      }

      // Single-use state: replaying same state MUST fail with 400 invalid_state
      await expect(ml.handleOAuthCallback('TG-another-code', state)).rejects.toMatchObject({
        status: 400,
        code: 'invalid_state',
      })
    })

    it('rejects mismatched and expired (>10 min) OAuth states', async () => {
      let fakeNow = Date.parse('2026-12-10T18:00:00.000Z')
      const ml = createMlService({
        store,
        config: makeConfig(),
        now: () => fakeNow,
      })

      const { state } = ml.buildAuthorizationUrl()

      // Mismatched state
      await expect(ml.handleOAuthCallback('code-1', 'wrong-state-value')).rejects.toMatchObject({
        status: 400,
        code: 'invalid_state',
      })

      // Advance clock past 10 minutes
      fakeNow += 10 * 60 * 1000 + 1000
      await expect(ml.handleOAuthCallback('code-1', state)).rejects.toMatchObject({
        status: 400,
        code: 'invalid_state',
      })
    })

    it('rotates tokens under a single-flight lock, refreshes proactively <30m, and retries 401 once', async () => {
      const baseNow = Date.parse('2026-12-10T18:00:00.000Z')
      let fakeNow = baseNow

      // Expiring in 15 minutes (< 30 min threshold)
      seedConnectedMl(store, {
        accessToken: 'APP_USR-old',
        refreshToken: 'TG-refresh-old',
        expiresAt: new Date(baseNow + 15 * 60 * 1000).toISOString(),
      })

      let refreshCalls = 0
      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/oauth/token') {
          refreshCalls += 1
          await new Promise((r) => setTimeout(r, 15))
          return jsonResponse({
            access_token: `APP_USR-rotated-${refreshCalls}`,
            expires_in: 21600,
            refresh_token: `TG-refresh-rotated-${refreshCalls}`,
          })
        }
        throw new Error(`Unexpected: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        now: () => fakeNow,
        baseRetryDelayMs: 0,
      })

      // 3 concurrent calls must trigger ONLY ONE refresh (single-flight lock)
      const [t1, t2, t3] = await Promise.all([
        ml.oauth.getValidAccessToken(),
        ml.oauth.getValidAccessToken(),
        ml.oauth.getValidAccessToken(),
      ])
      expect(refreshCalls).toBe(1)
      expect(t1).toBe('APP_USR-rotated-1')
      expect(t2).toBe('APP_USR-rotated-1')
      expect(t3).toBe('APP_USR-rotated-1')

      // Rotated tokens persisted encrypted
      const conn = store.getMlConnection()
      expect(decryptToken(conn!.refreshTokenEnc!, TEST_ENCRYPTION_KEY)).toBe('TG-refresh-rotated-1')

      // Now test 401 on API call -> refreshes ONCE and retries ONCE
      let itemCalls = 0
      const fetchWith401: FetchLike = async (input, init) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/oauth/token') {
          refreshCalls += 1
          return jsonResponse({
            access_token: 'APP_USR-after-401',
            expires_in: 21600,
            refresh_token: 'TG-refresh-after-401',
          })
        }
        if (url === 'https://api.mercadolibre.com/items/MLA1234567890') {
          itemCalls += 1
          const auth = new Headers(init?.headers).get('authorization')
          if (itemCalls === 1) {
            expect(auth).toBe('Bearer APP_USR-rotated-1')
            return jsonResponse({ message: 'invalid token' }, 401)
          }
          expect(auth).toBe('Bearer APP_USR-after-401')
          return jsonResponse({ id: 'MLA1234567890', price: 320000, status: 'active' })
        }
        throw new Error(`Unexpected: ${url}`)
      }

      const ml2 = createMlService({
        store,
        config: makeConfig(),
        fetchFn: fetchWith401,
        now: () => fakeNow,
        baseRetryDelayMs: 0,
      })
      const item = await ml2.client.getItem('MLA1234567890')
      expect(item.id).toBe('MLA1234567890')
      expect(itemCalls).toBe(2)
      expect(refreshCalls).toBe(2)
    })

    it('clears tokens and emits ml:status expired on 400 invalid_grant without retrying', async () => {
      seedConnectedMl(store, {
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      })

      let tokenCalls = 0
      const fetchFn: FetchLike = async () => {
        tokenCalls += 1
        return jsonResponse({ error: 'invalid_grant', message: 'Invalid refresh token' }, 400)
      }

      const ml = createMlService({ store, config: makeConfig(), fetchFn })

      await expect(ml.oauth.getValidAccessToken()).rejects.toMatchObject({
        status: 401,
        code: 'ml_token_expired',
      })

      expect(tokenCalls).toBe(1)
      expect(store.getMlConnection()).toBeUndefined()

      const expiredEvent = [...events].reverse().find((e) => e.type === 'ml:status')
      expect(expiredEvent).toBeDefined()
      if (expiredEvent?.type === 'ml:status') {
        expect(expiredEvent.data.status.connected).toBe(false)
        expect(expiredEvent.data.status.tokenHealth).toBe('expired')
      }
    })
  })

  // -------------------------------------------------------------------------
  // Client resilience & anti-ban safeguard
  // -------------------------------------------------------------------------

  describe('MlApiClient retries, 429 & anti-ban', () => {
    it('retries 503 up to 3 times and succeeds, parses 429 Retry-After, and enforces anti-ban on postAnswer', async () => {
      seedConnectedMl(store)

      let flakyCalls = 0
      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (url.endsWith('/items/MLA5555555')) {
          flakyCalls += 1
          if (flakyCalls < 3) {
            return jsonResponse({ message: 'unavailable' }, 503)
          }
          return jsonResponse({ id: 'MLA5555555', status: 'active' })
        }
        if (url.endsWith('/items/MLA9999999')) {
          return jsonResponse({ message: 'too many requests' }, 429, { 'retry-after': '12' })
        }
        throw new Error(`Unexpected: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        baseRetryDelayMs: 0,
      })

      const recovered = await ml.client.getItem('MLA5555555')
      expect(recovered.id).toBe('MLA5555555')
      expect(flakyCalls).toBe(3)

      await expect(ml.client.getItem('MLA9999999')).rejects.toMatchObject({
        status: 429,
        code: 'ml_rate_limited',
        retryAfterSec: 12,
      })

      // Anti-ban prevents contact leaks from ever reaching ML POST /answers
      await expect(
        ml.answerMlQuestion('777888', 'Escribime por whatsapp al 11 5555 1234'),
      ).rejects.toMatchObject({
        status: 422,
        code: 'contact_leak',
      })
    })
  })

  // -------------------------------------------------------------------------
  // Publisher, Linker & Delister
  // -------------------------------------------------------------------------

  describe('Publisher, link-ml & delist', () => {
    it('optimizes image with sharp, caches picture IDs, fills required attributes, and publishes item', async () => {
      seedConnectedMl(store)
      const tinyPng = await createTinyTestPng()

      const item = store.findItem('itm-sillon')!
      store.updateItem(item.id, {
        imageUrl: '/crops/itm-sillon.png',
        description: 'Sillón en muy buen estado, sin manchas.',
      })

      let uploadCalls = 0
      let capturedCreatePayload: Record<string, unknown> | null = null
      let capturedDescription = ''

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url === 'https://api.mercadolibre.com/pictures/items/upload') {
          uploadCalls += 1
          expect(init?.body).toBeInstanceOf(FormData)
          const form = init?.body as FormData
          const file = form.get('file') as File
          expect(file).toBeTruthy()
          expect(file.type).toBe('image/jpeg')
          const bytes = Buffer.from(await file.arrayBuffer())
          // Verify JPEG SOI magic bytes produced by sharp
          expect(bytes[0]).toBe(0xff)
          expect(bytes[1]).toBe(0xd8)
          return jsonResponse({
            id: 'PIC-9001',
            variations: [{ secure_url: 'https://http2.mlstatic.com/D_PIC-9001-O.jpg' }],
          })
        }

        if (method === 'GET' && url === 'https://api.mercadolibre.com/categories/MLA436380/attributes') {
          return jsonResponse([
            { id: 'BRAND', tags: { required: true } },
            { id: 'MODEL', tags: { catalog_required: true } },
            { id: 'ITEM_CONDITION', tags: { required: true } },
            {
              id: 'COLOR',
              tags: { required: true },
              values: [{ id: '1', name: 'Verde' }],
            },
          ])
        }

        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          capturedCreatePayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          return jsonResponse({ id: 'MLA1999888777', status: 'active' })
        }

        if (
          method === 'POST' &&
          url === 'https://api.mercadolibre.com/items/MLA1999888777/description'
        ) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { plain_text: string }
          capturedDescription = parsed.plain_text
          return jsonResponse({ plain_text: parsed.plain_text })
        }

        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        resolveLocalImage: async (imgUrl) => (imgUrl === '/crops/itm-sillon.png' ? tinyPng : null),
      })

      const published = await ml.publishItem('itm-sillon', { price: 320000 })
      expect(published.status).toBe('published')
      expect(published.mlItemId).toBe('MLA1999888777')
      expect(published.price).toBe(320000)
      expect(uploadCalls).toBe(1)
      expect(store.getItemMlPictureIds('itm-sillon')).toEqual(['PIC-9001'])

      expect(capturedCreatePayload).toMatchObject({
        category_id: 'MLA436380',
        price: 320000,
        currency_id: 'ARS',
        buying_mode: 'buy_it_now',
        condition: 'used',
        listing_type_id: 'gold_special',
        pictures: [{ id: 'PIC-9001' }],
      })

      const attrs = capturedCreatePayload?.attributes as Array<{ id: string; value_name: string }>
      expect(attrs).toEqual(
        expect.arrayContaining([
          { id: 'BRAND', value_name: 'Renzo' },
          { id: 'ITEM_CONDITION', value_name: 'Usado' },
          { id: 'COLOR', value_name: 'Verde' },
        ]),
      )
      expect(attrs.some((a) => a.id === 'MODEL')).toBe(true)
      expect(capturedDescription).toContain('Sillón en muy buen estado')

      // Reject re-publishing an already-published item with 409 invalid_status (without corrupting status)
      await expect(ml.publishItem('itm-sillon', { price: 320000 })).rejects.toMatchObject({
        status: 409,
        code: 'invalid_status',
      })
      expect(store.findItem('itm-sillon')?.status).toBe('published')

      // Pause then republish -> must reuse cached picture ID without uploading again
      store.updateItem('itm-sillon', { status: 'paused' })
      await ml.publishItem('itm-sillon', { price: 310000 })
      expect(uploadCalls).toBe(1)

      // Helper assertions
      expect(resolveUsedCategoryId({ name: 'Monitor Dell 27' }, 'MLA')).toBe('MLA14407')
      expect(resolveUsedCategoryId({ name: 'Bicicleta MTB' }, 'MLM')).toBe('MLM6143')
      expect(sanitizeMlTitle('Monitor Dell $250.000 envío gratis oferta')).toBe('Monitor Dell')
    })

    it('links an existing ML item and delists (pause + sold emitting item:sold)', async () => {
      seedConnectedMl(store)

      const updatedStatuses: string[] = []
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA777666555') {
          return jsonResponse({ id: 'MLA777666555', price: 295000, status: 'active' })
        }
        if (method === 'PUT' && url === 'https://api.mercadolibre.com/items/MLA777666555') {
          const patch = JSON.parse(String(init?.body ?? '{}')) as { status: string }
          updatedStatuses.push(patch.status)
          return jsonResponse({ id: 'MLA777666555', status: patch.status })
        }
        throw new Error(`Unexpected: ${method} ${url}`)
      }

      const ml = createMlService({ store, config: makeConfig(), fetchFn })

      // Invalid mlItemId fails with 400
      await expect(ml.linkMlItem('itm-sillon', { mlItemId: 'bad-id' })).rejects.toMatchObject({
        status: 400,
        code: 'invalid_ml_item_id',
      })

      const linked = await ml.linkMlItem('itm-sillon', { mlItemId: 'MLA777666555' })
      expect(linked.mlItemId).toBe('MLA777666555')
      expect(linked.status).toBe('published')

      const paused = await ml.delistItem('itm-sillon', { reason: 'pause' })
      expect(paused.status).toBe('paused')
      expect(updatedStatuses).toEqual(['paused'])

      const sold = await ml.delistItem('itm-sillon', { reason: 'sold' })
      expect(sold.status).toBe('sold')
      expect(updatedStatuses).toEqual(['paused', 'closed'])

      const soldEvent = events.find((e) => e.type === 'item:sold')
      expect(soldEvent).toBeDefined()
      if (soldEvent?.type === 'item:sold') {
        expect(soldEvent.data.itemId).toBe('itm-sillon')
        expect(soldEvent.data.mlItemId).toBe('MLA777666555')
        expect(soldEvent.data.currency).toBe('ARS')
      }
    })
  })

  // -------------------------------------------------------------------------
  // Webhooks & 8s Backup Poller
  // -------------------------------------------------------------------------

  describe('Webhooks & 8s poller', () => {
    it('deduplicates webhooks by _id and processes questions and orders_v2 with SSE events', async () => {
      seedConnectedMl(store)
      store.updateItem('itm-sillon', { mlItemId: 'MLA111222333', status: 'published' })

      const receivedHookCalls: Array<{ item: RoomItem; question: BuyerQuestion }> = []
      let questionFetches = 0

      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/questions/987654') {
          questionFetches += 1
          return jsonResponse({
            id: 987654,
            item_id: 'MLA111222333',
            text: '¿Tiene algún detalle en el tapizado?',
            status: 'UNANSWERED',
            date_created: '2026-12-10T18:10:00.000-03:00',
            from: { id: 4242, nickname: 'MARIA_BA' },
          })
        }
        if (url === 'https://api.mercadolibre.com/orders/200000999') {
          return jsonResponse({
            id: 200000999,
            status: 'paid',
            total_amount: 320000,
            currency_id: 'ARS',
            date_closed: '2026-12-10T19:00:00.000Z',
            order_items: [
              {
                item: { id: 'MLA111222333', title: 'Sillón 3 cuerpos' },
                quantity: 1,
                unit_price: 320000,
              },
            ],
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        onNewQuestion: (item, question) => {
          receivedHookCalls.push({ item, question })
        },
      })

      const qPayload = {
        _id: 'evt-q-1',
        resource: '/questions/987654',
        user_id: 998877,
        topic: 'questions',
      }

      const first = await ml.handleWebhook(qPayload)
      expect(first).toEqual({ accepted: true, duplicate: false })
      expect(questionFetches).toBe(1)
      expect(receivedHookCalls).toHaveLength(1)
      expect(receivedHookCalls[0]?.question.mlQuestionId).toBe('987654')
      expect(receivedHookCalls[0]?.question.asker).toBe('MARIA_BA')
      expect(store.findQuestionByMlId('987654')).toBeDefined()

      // Duplicate webhook must short-circuit without calling ML again
      const dup = await ml.handleWebhook(qPayload)
      expect(dup).toEqual({ accepted: true, duplicate: true })
      expect(questionFetches).toBe(1)

      const qEvent = events.find((e) => e.type === 'question:received')
      expect(qEvent).toBeDefined()

      // orders_v2 marks item sold and emits item:updated + item:sold
      const orderRes = await ml.handleWebhook({
        _id: 'evt-ord-1',
        resource: '/orders/200000999',
        user_id: 998877,
        topic: 'orders_v2',
      })
      expect(orderRes).toEqual({ accepted: true, duplicate: false })
      expect(store.findItem('itm-sillon')?.status).toBe('sold')

      const soldEv = events.find((e) => e.type === 'item:sold')
      expect(soldEv).toBeDefined()
      if (soldEv?.type === 'item:sold') {
        expect(soldEv.data.itemId).toBe('itm-sillon')
        expect(soldEv.data.price).toBe(320000)
        expect(soldEv.data.currency).toBe('ARS')
      }
    })

    it('8s poller pollQuestionsOnce discovers unanswered questions, emits question:received, and backs off on 429', async () => {
      seedConnectedMl(store)
      store.updateItem('itm-sillon', { mlItemId: 'MLA444555666', status: 'published' })

      const onNewQuestion = vi.fn()
      let mode: 'ok' | 'rate_limited' = 'ok'

      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (
          url ===
          'https://api.mercadolibre.com/questions/search?item_id=MLA444555666&status=UNANSWERED'
        ) {
          if (mode === 'rate_limited') {
            return jsonResponse({ message: 'rate limit' }, 429, { 'retry-after': '20' })
          }
          return jsonResponse({
            questions: [
              {
                id: 555111,
                item_id: 'MLA444555666',
                text: '¿Aceptás permuta por un escritorio?',
                status: 'UNANSWERED',
                date_created: '2026-12-10T18:20:00.000Z',
                from: { id: 8811 },
              },
            ],
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig({ ML_POLL_INTERVAL_MS: 8000 }),
        fetchFn,
        onNewQuestion,
        baseRetryDelayMs: 0,
      })

      const count1 = await ml.pollQuestionsOnce()
      expect(count1).toBe(1)
      expect(onNewQuestion).toHaveBeenCalledTimes(1)

      const saved = store.findQuestionByMlId('555111')
      expect(saved).toBeDefined()
      expect(saved?.text).toBe('¿Aceptás permuta por un escritorio?')

      const qEvent = events.find(
        (e) => e.type === 'question:received' && e.data.question.mlQuestionId === '555111',
      )
      expect(qEvent).toBeDefined()

      // Second poll deduplicates already-ingested question
      const count2 = await ml.pollQuestionsOnce()
      expect(count2).toBe(0)
      expect(onNewQuestion).toHaveBeenCalledTimes(1)

      // 429 triggers exponential backoff honoring Retry-After
      mode = 'rate_limited'
      const count3 = await ml.pollQuestionsOnce()
      expect(count3).toBe(0)
      expect(ml.poller.getQuestionsDelayMs()).toBeGreaterThanOrEqual(20_000)
    })
  })
})
