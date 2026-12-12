import { createHash, randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BuyerQuestion, EvaluationResult, RoomItem, SseEvent } from '@solva/shared'
import type { FetchLike, MlCategoryResolverFn, MlFeeQuoteProvider } from '../src/contracts.js'
import { subscribe } from '../src/lib/bus.js'
import { decryptToken, encryptToken } from '../src/lib/crypto.js'
import { buildItemAttributes } from '../src/ml/attributes.js'
import { createMlService, resolveUsedCategoryId, sanitizeMlTitle } from '../src/ml/index.js'
import type { MlCategoryAttribute, MlHttpError, MlServiceDeps } from '../src/ml/index.js'
import {
  MAX_ML_PICTURE_BYTES,
  MAX_ML_PICTURE_DIMENSION,
  MlPublisher,
  isPublicHttpUrl,
  optimizeImageForMl,
} from '../src/ml/publisher.js'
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
      let createCalls = 0
      let reactivateCalls = 0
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
          createCalls += 1
          capturedCreatePayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          return jsonResponse({
            id: 'MLA1999888777',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-1999888777-sillon-pana',
          })
        }

        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA1999888777') {
          return jsonResponse({
            id: 'MLA1999888777',
            status: 'paused',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-1999888777-sillon-pana',
          })
        }

        if (method === 'PUT' && url === 'https://api.mercadolibre.com/items/MLA1999888777') {
          reactivateCalls += 1
          const patch = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          expect(patch).toMatchObject({ status: 'active', price: 310000, available_quantity: 1 })
          return jsonResponse({
            id: 'MLA1999888777',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-1999888777-sillon-pana',
          })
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
        baseRetryDelayMs: 0,
        resolveLocalImage: async (imgUrl) => (imgUrl === '/crops/itm-sillon.png' ? tinyPng : null),
      })

      const published = await ml.publishItem('itm-sillon', { price: 320000 })
      expect(published.status).toBe('published')
      expect(published.mlItemId).toBe('MLA1999888777')
      expect(published.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-1999888777-sillon-pana',
      )
      expect(published.price).toBe(320000)
      expect(uploadCalls).toBe(1)
      expect(createCalls).toBe(1)
      expect(store.getItemMlPictureIds('itm-sillon')).toEqual(['PIC-9001'])
      expect(store.findItem('itm-sillon')?.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-1999888777-sillon-pana',
      )

      expect(capturedCreatePayload).toMatchObject({
        category_id: 'MLA436380',
        price: 320000,
        currency_id: 'ARS',
        buying_mode: 'buy_it_now',
        condition: 'used',
        listing_type_id: 'gold_special',
        seller_custom_field: 'itm-sillon',
        family_name: 'Sillón 3 cuerpos de pana verde',
        pictures: [{ id: 'PIC-9001' }],
      })

      const attrs = capturedCreatePayload?.attributes as Array<{
        id: string
        value_id?: string
        value_name?: string
      }>
      expect(attrs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'BRAND', value_name: 'Renzo' }),
          expect.objectContaining({ id: 'ITEM_CONDITION', value_id: '2230581', value_name: 'Usado' }),
          expect.objectContaining({ id: 'COLOR', value_id: '1', value_name: 'Verde' }),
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

      // Pause then republish -> reactivates via PUT without duplicating POST /items or re-uploading picture
      store.updateItem('itm-sillon', { status: 'paused' })
      const reactivated = await ml.publishItem('itm-sillon', { price: 310000 })
      expect(reactivated.status).toBe('published')
      expect(reactivated.price).toBe(310000)
      expect(uploadCalls).toBe(1)
      expect(createCalls).toBe(1)
      expect(reactivateCalls).toBe(1)

      // Helper assertions (MLA has verified leaf IDs; MLM/MLC never copy MLA numeric IDs)
      expect(resolveUsedCategoryId({ name: 'Monitor Dell 27' }, 'MLA')).toBe('MLA14407')
      expect(resolveUsedCategoryId({ name: 'Bicicleta MTB' }, 'MLM')).toBe('MLM1953')
      expect(sanitizeMlTitle('Monitor Dell $250.000 envío gratis oferta')).toBe('Monitor Dell')
      expect(sanitizeMlTitle('Título muy largo para probar recorte personalizado', 20)).toBe(
        'Título muy largo par',
      )
    })

    it('retries POST /items without title when ML enforces family_name (User Products)', async () => {
      seedConnectedMl(store)
      const item = store.findItem('itm-sillon')!
      store.updateItem(item.id, { imageUrl: 'https://files.catbox.moe/test-sillon.jpg' })

      const payloads: Array<Record<string, unknown>> = []

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'GET' && url.endsWith('/categories/MLA436380/attributes')) {
          return jsonResponse([
            { id: 'BRAND', tags: { required: true } },
            { id: 'ITEM_CONDITION', tags: { required: true } },
          ])
        }

        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          const payload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          payloads.push(payload)
          if (payloads.length === 1) {
            return jsonResponse(
              {
                status: 400,
                error: 'The fields [title] are invalid for requested call.',
                message: 'body.invalid_fields',
                cause: [],
              },
              400,
            )
          }
          return jsonResponse({
            id: 'MLA4306707472',
            status: 'active',
            permalink:
              'https://articulo.mercadolibre.com.ar/MLA-4306707472-silla-eames-_JM',
          })
        }

        if (
          method === 'POST' &&
          url === 'https://api.mercadolibre.com/items/MLA4306707472/description'
        ) {
          return jsonResponse({ plain_text: 'ok' })
        }

        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        baseRetryDelayMs: 0,
      })

      const published = await ml.publishItem('itm-sillon', { price: 320000 })
      expect(published.status).toBe('published')
      expect(published.mlItemId).toBe('MLA4306707472')

      expect(payloads).toHaveLength(2)
      expect(payloads[0]).toHaveProperty('title')
      expect(payloads[0]).toHaveProperty('family_name')
      expect(payloads[1]).not.toHaveProperty('title')
      expect(payloads[1]).toMatchObject({
        family_name: 'Sillón 3 cuerpos de pana verde',
        pictures: [{ source: 'https://files.catbox.moe/test-sillon.jpg' }],
      })
    })

    it('falls back to the public crop URL when ML blocks the picture upload endpoint', async () => {
      seedConnectedMl(store)
      const publicCrop = 'https://demo.trycloudflare.com/api/crops/itm-sillon.jpg'
      store.updateItem('itm-sillon', { imageUrl: publicCrop })
      const tinyPng = await createTinyTestPng()

      let createPayload: Record<string, unknown> | null = null
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.endsWith('/pictures/items/upload')) {
          return jsonResponse(
            {
              status: 403,
              code: 'PA_UNAUTHORIZED_RESULT_FROM_POLICIES',
              blocked_by: 'PolicyAgent',
              message: 'At least one policy returned UNAUTHORIZED.',
            },
            403,
          )
        }

        if (method === 'GET' && url.endsWith('/categories/MLA436380/attributes')) {
          return jsonResponse([{ id: 'ITEM_CONDITION', tags: { required: true } }])
        }

        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          createPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          return jsonResponse({
            id: 'MLA4306707473',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-4306707473-sillon-_JM',
          })
        }

        if (method === 'POST' && url.endsWith('/items/MLA4306707473/description')) {
          return jsonResponse({ plain_text: 'ok' })
        }

        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        baseRetryDelayMs: 0,
        resolveLocalImage: async () => tinyPng,
      })

      const published = await ml.publishItem('itm-sillon', { price: 320000 })
      expect(published.mlItemId).toBe('MLA4306707473')
      expect(createPayload).toMatchObject({ pictures: [{ source: publicCrop }] })
      expect(store.getItemMlPictureIds('itm-sillon')).toEqual([])
    })

    it('uses the demo public-image fallback when upload is blocked and the crop is local', async () => {
      seedConnectedMl(store)
      store.updateItem('itm-sillon', {
        imageUrl: 'http://127.0.0.1:3456/api/crops/itm-sillon.jpg',
      })
      const tinyPng = await createTinyTestPng()

      let createPayload: Record<string, unknown> | null = null
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.endsWith('/pictures/items/upload')) {
          return jsonResponse(
            {
              status: 403,
              code: 'PA_UNAUTHORIZED_RESULT_FROM_POLICIES',
              blocked_by: 'PolicyAgent',
              message: 'At least one policy returned UNAUTHORIZED.',
            },
            403,
          )
        }

        if (method === 'GET' && url.endsWith('/categories/MLA436380/attributes')) {
          return jsonResponse([{ id: 'ITEM_CONDITION', tags: { required: true } }])
        }

        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          createPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          return jsonResponse({
            id: 'MLA4306707474',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-4306707474-sillon-_JM',
          })
        }

        if (method === 'POST' && url.endsWith('/items/MLA4306707474/description')) {
          return jsonResponse({ plain_text: 'ok' })
        }

        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        baseRetryDelayMs: 0,
        resolveLocalImage: async () => tinyPng,
        uploadPublicImage: async () => 'https://files.catbox.moe/demo-crop.jpg',
      })

      const published = await ml.publishItem('itm-sillon', { price: 320000 })
      expect(published.mlItemId).toBe('MLA4306707474')
      expect(createPayload).toMatchObject({
        pictures: [{ source: 'https://files.catbox.moe/demo-crop.jpg' }],
      })
    })

    it('links an existing ML item and delists (pause + sold emitting item:sold)', async () => {
      seedConnectedMl(store)

      const updatedStatuses: string[] = []
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA777666555') {
          return jsonResponse({
            id: 'MLA777666555',
            price: 295000,
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-777666555-sillon',
          })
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
      expect(linked.mlPermalink).toBe('https://articulo.mercadolibre.com.ar/MLA-777666555-sillon')
      expect(store.findItem('itm-sillon')?.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-777666555-sillon',
      )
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

    it('optimizeImageForMl enforces <= 1200px and <= 1MB even on a noisy high-entropy large PNG', async () => {
      const width = 1800
      const height = 1600
      const noisyRaw = randomBytes(width * height * 3)
      const largeNoisyPng = await sharp(noisyRaw, {
        raw: { width, height, channels: 3 },
      })
        .png({ compressionLevel: 0 })
        .toBuffer()

      expect(largeNoisyPng.byteLength).toBeGreaterThan(MAX_ML_PICTURE_BYTES)

      const optimized = await optimizeImageForMl(largeNoisyPng)
      expect(optimized.byteLength).toBeLessThanOrEqual(MAX_ML_PICTURE_BYTES)
      expect(optimized[0]).toBe(0xff)
      expect(optimized[1]).toBe(0xd8)

      const meta = await sharp(optimized).metadata()
      expect(meta.format).toBe('jpeg')
      expect(meta.width ?? 0).toBeLessThanOrEqual(MAX_ML_PICTURE_DIMENSION)
      expect(meta.height ?? 0).toBeLessThanOrEqual(MAX_ML_PICTURE_DIMENSION)
    })

    it('rejects localhost and private crop URLs with 422 ml_picture_unresolvable and never sends them as { source }', async () => {
      seedConnectedMl(store)
      store.updateItem('itm-sillon', {
        imageUrl: 'http://127.0.0.1:3456/api/crops/missing.jpg',
      })

      // Direct unit checks for isPublicHttpUrl
      expect(isPublicHttpUrl('https://http2.mlstatic.com/D_12345-O.jpg')).toBe(true)
      expect(isPublicHttpUrl('http://cdn.example.com/photo.jpg')).toBe(true)
      expect(isPublicHttpUrl('http://127.0.0.1:3456/api/crops/missing.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://localhost:3456/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://[::1]:3456/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://0.0.0.0:3456/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://10.0.0.1/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://192.168.1.50/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://172.16.0.5/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://172.31.255.1/img.jpg')).toBe(false)
      expect(isPublicHttpUrl('http://169.254.169.254/latest/meta-data')).toBe(false)
      expect(isPublicHttpUrl('http://printer.local/photo.jpg')).toBe(false)
      expect(isPublicHttpUrl('https://example.com/api/crops/itm-1.jpg')).toBe(false)

      let createCalled = false
      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          createCalled = true
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        baseRetryDelayMs: 0,
        resolveLocalImage: async () => null,
      })

      await expect(ml.publishItem('itm-sillon', { price: 320000 })).rejects.toMatchObject({
        status: 422,
        code: 'ml_picture_unresolvable',
      })
      expect(createCalled).toBe(false)
      expect(store.findItem('itm-sillon')?.status).toBe('error')
    })

    it('builds dynamic ML attributes covering ITEM_CONDITION, EMPTY_GTIN_REASON, list, boolean, number, number_unit and read_only/hidden', () => {
      const categoryAttributes: MlCategoryAttribute[] = [
        {
          id: 'ITEM_CONDITION',
          value_type: 'list',
          tags: { required: true },
          values: [
            { id: '2230284', name: 'Nuevo' },
            { id: '2230581', name: 'Usado' },
          ],
        },
        {
          id: 'GTIN',
          value_type: 'string',
          tags: { catalog_required: true },
        },
        {
          id: 'EMPTY_GTIN_REASON',
          value_type: 'list',
          values: [
            { id: '17055160', name: 'El producto no tiene código registrado' },
            { id: '17055161', name: 'Otro motivo' },
          ],
        },
        {
          id: 'BRAND',
          value_type: 'string',
          tags: { required: true },
        },
        {
          id: 'MODEL',
          value_type: 'string',
          value_max_length: 25,
          tags: { required: true },
        },
        {
          id: 'COLOR',
          value_type: 'list',
          tags: { required: true },
          values: [
            { id: '10', name: 'Blanco' },
            { id: '20', name: 'Negro' },
            { id: '30', name: 'Otro' },
          ],
        },
        {
          id: 'MATERIAL',
          value_type: 'list',
          tags: { required: true },
          values: [
            { id: '100', name: 'Cuero' },
            { id: '200', name: 'Otro' },
          ],
        },
        {
          id: 'IS_GAMER',
          value_type: 'boolean',
          tags: { required: true },
          values: [
            { id: '242085', name: 'Sí' },
            { id: '242084', name: 'No' },
          ],
        },
        {
          id: 'HDMI_PORTS',
          value_type: 'number',
          tags: { required: true },
        },
        {
          id: 'SCREEN_SIZE',
          value_type: 'number_unit',
          tags: { required: true },
          default_unit: 'cm',
          allowed_units: [
            { id: '"', name: '"' },
            { id: 'cm', name: 'cm' },
          ],
        },
        {
          id: 'WIDTH',
          value_type: 'number_unit',
          tags: { required: true },
          default_unit: 'cm',
          allowed_units: [{ id: 'cm', name: 'cm' }],
        },
        {
          id: 'RESOLUTION_TYPE',
          value_type: 'string',
          tags: { required: true, catalog_required: true },
          values: [
            { id: '2685890', name: '4K' },
            { id: '2685889', name: 'Full HD' },
          ],
        },
        {
          id: 'SHORT_NOTE',
          value_type: 'string',
          value_max_length: 5,
          tags: { required: true },
        },
        {
          id: 'READ_ONLY_FIELD',
          value_type: 'string',
          tags: { required: true, read_only: true },
        },
        {
          id: 'HIDDEN_FIELD',
          value_type: 'string',
          tags: { required: true, hidden: true },
        },
      ]

      const attrs = buildItemAttributes(
        {
          name: 'Monitor Dell 27" Negro IPS',
          description: 'Panel IPS de 27" en excelente estado',
          brand: 'Dell',
          model: 'UltraSharp U2720Q 4K USB-C Professional',
          condition: 'used',
        },
        categoryAttributes,
        // Even if caller mistakenly sends "No aplica" for GTIN, it must be stripped in favor of EMPTY_GTIN_REASON
        [{ id: 'GTIN', value_name: 'No aplica' }],
      )

      const byId = new Map(attrs.map((a) => [a.id, a]))

      expect(byId.get('ITEM_CONDITION')).toEqual({
        id: 'ITEM_CONDITION',
        value_id: '2230581',
        value_name: 'Usado',
      })
      expect(byId.has('GTIN')).toBe(false)
      expect(byId.get('EMPTY_GTIN_REASON')).toEqual({
        id: 'EMPTY_GTIN_REASON',
        value_id: '17055160',
        value_name: 'El producto no tiene código registrado',
      })
      expect(byId.get('BRAND')).toEqual({ id: 'BRAND', value_name: 'Dell' })
      expect(byId.get('MODEL')?.value_name?.length).toBeLessThanOrEqual(25)
      expect(byId.get('COLOR')).toEqual({ id: 'COLOR', value_id: '20', value_name: 'Negro' })
      expect(byId.get('MATERIAL')).toEqual({ id: 'MATERIAL', value_id: '200', value_name: 'Otro' })
      expect(byId.get('IS_GAMER')).toEqual({ id: 'IS_GAMER', value_id: '242084', value_name: 'No' })
      expect(byId.get('HDMI_PORTS')).toEqual({ id: 'HDMI_PORTS', value_name: '1' })
      expect(byId.get('SCREEN_SIZE')).toEqual({ id: 'SCREEN_SIZE', value_name: '27 "' })
      expect(byId.get('WIDTH')).toEqual({ id: 'WIDTH', value_name: '1 cm' })
      expect(byId.get('RESOLUTION_TYPE')).toEqual({
        id: 'RESOLUTION_TYPE',
        value_id: '2685890',
        value_name: '4K',
      })
      expect(byId.get('SHORT_NOTE')).toEqual({ id: 'SHORT_NOTE', value_name: 'No ap' })
      expect(byId.has('READ_ONLY_FIELD')).toBe(false)
      expect(byId.has('HIDDEN_FIELD')).toBe(false)

      // When caller supplies a valid numeric barcode, preserve GTIN and skip EMPTY_GTIN_REASON
      const withBarcode = buildItemAttributes(
        { name: 'Producto nuevo', condition: 'new' },
        categoryAttributes,
        [{ id: 'GTIN', value_name: '7790895000997' }],
      )
      const barcodeMap = new Map(withBarcode.map((a) => [a.id, a]))
      expect(barcodeMap.get('ITEM_CONDITION')).toEqual({
        id: 'ITEM_CONDITION',
        value_id: '2230284',
        value_name: 'Nuevo',
      })
      expect(barcodeMap.get('GTIN')).toEqual({ id: 'GTIN', value_name: '7790895000997' })
      expect(barcodeMap.has('EMPTY_GTIN_REASON')).toBe(false)
    })

    it('recovers existing item by SKU on POST /items timeout/upstream failure without creating duplicates', async () => {
      seedConnectedMl(store, { userId: '998877' })

      let postAttempts = 0
      let skuSearchCalls = 0
      let putReactivateCalls = 0
      let capturedSku = ''

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'GET' && url === 'https://api.mercadolibre.com/categories/MLA436380/attributes') {
          return jsonResponse([{ id: 'ITEM_CONDITION', tags: { required: true } }])
        }
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          postAttempts += 1
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          capturedSku = String(body.seller_custom_field ?? '')
          return jsonResponse({ message: 'gateway timeout' }, 503)
        }
        if (
          method === 'GET' &&
          url === 'https://api.mercadolibre.com/users/998877/items/search?sku=itm-sillon'
        ) {
          skuSearchCalls += 1
          return jsonResponse({ results: ['MLA555444333'] })
        }
        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA555444333') {
          return jsonResponse({
            id: 'MLA555444333',
            status: 'paused',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-555444333-recovered',
          })
        }
        if (method === 'PUT' && url === 'https://api.mercadolibre.com/items/MLA555444333') {
          putReactivateCalls += 1
          return jsonResponse({
            id: 'MLA555444333',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-555444333-recovered',
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        maxRetries: 0,
        baseRetryDelayMs: 0,
      })

      const recovered = await ml.publishItem('itm-sillon', { price: 320000 })
      expect(postAttempts).toBe(1)
      expect(capturedSku).toBe('itm-sillon')
      expect(skuSearchCalls).toBe(1)
      expect(putReactivateCalls).toBe(1)
      expect(recovered.status).toBe('published')
      expect(recovered.mlItemId).toBe('MLA555444333')
      expect(recovered.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-555444333-recovered',
      )
      expect(store.findItem('itm-sillon')?.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-555444333-recovered',
      )
    })

    it('uses injected resolveCategoryId and live feeQuote in MlPublisher to update stored evaluation and shipping', async () => {
      seedConnectedMl(store)

      const existingEval: EvaluationResult = {
        itemId: 'itm-sillon',
        currency: 'ARS',
        suggestedPrice: 320000,
        priceRange: { low: 290000, high: 350000 },
        comparableCount: 4,
        comps: [
          {
            title: 'Sillón pana 3 cuerpos usado',
            price: 330000,
            currency: 'ARS',
            source: 'web',
            retrievedAt: new Date().toISOString(),
          },
        ],
        net: {
          channel: 'ml',
          currency: 'ARS',
          listPrice: 320000,
          fees: [],
          totalFees: 68600,
          netPerUnit: 251400,
          breakEvenPrice: 10000,
          recommendedPrice: 320000,
        },
        fbWaKit: {
          title: 'Sillón 3 cuerpos',
          body: 'En excelente estado',
          price: 300000,
          currency: 'ARS',
        },
        confidence: 0.85,
        rationale: 'Basado en 4 comparables',
        source: 'web-search',
        createdAt: new Date().toISOString(),
      }
      store.saveEvaluation(existingEval)

      let capturedPayload: Record<string, unknown> | null = null

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (method === 'GET' && url === 'https://api.mercadolibre.com/categories/MLA99999/attributes') {
          return jsonResponse([{ id: 'ITEM_CONDITION', tags: { required: true } }])
        }
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          capturedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          return jsonResponse({
            id: 'MLA888777666',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-888777666-sillon',
          })
        }
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items/MLA888777666/description') {
          return jsonResponse({ plain_text: 'ok' })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml = createMlService({ store, config: makeConfig(), fetchFn })

      const resolveCategoryId: MlCategoryResolverFn = async () => ({
        categoryId: 'MLA99999',
        categoryName: 'Sillones de Living',
        source: 'category-tree',
        detail: {
          id: 'MLA99999',
          name: 'Sillones de Living',
          settings: { max_title_length: 45 },
        },
      })

      const getRealFeeQuote: MlFeeQuoteProvider = async () => ({
        source: 'ml-live',
        siteId: 'MLA',
        categoryId: 'MLA99999',
        listingTypeId: 'gold_pro',
        listingTypeName: 'Premium',
        requiresPicture: true,
        shippingMode: 'me2',
        localPickUp: true,
        freeShipping: true,
        sellerPaysShipping: true,
        overrides: {
          commissionRate: 0.16,
          commissionAmount: 51200,
          fixedFee: 1000,
          installmentsRate: 0.08,
          installmentsAmount: 25600,
          shippingCost: 9500,
          commissionLabel: 'Comisión ML Premium (16%)',
          shippingLabel: 'Mercado Envíos gratis (vendedor)',
          notes: 'Cotización real desde listing_prices + shipping_preferences.',
        },
      })

      const publisher = new MlPublisher({
        store,
        oauth: ml.oauth,
        client: ml.client,
        defaultSiteId: 'MLA',
        resolveCategoryId,
        getRealFeeQuote,
      })

      const published = await publisher.publishItem('itm-sillon', { price: 320000 })
      expect(published.status).toBe('published')
      expect(published.mlItemId).toBe('MLA888777666')
      expect(published.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-888777666-sillon',
      )

      expect(capturedPayload).toMatchObject({
        category_id: 'MLA99999',
        listing_type_id: 'gold_pro',
        shipping: {
          mode: 'me2',
          local_pick_up: true,
          free_shipping: true,
        },
      })
      expect(String(capturedPayload?.title ?? '').length).toBeLessThanOrEqual(45)

      // Stored evaluation updated with real ML fees while preserving comps & fbWaKit
      const updatedEval = store.getLatestEvaluation('itm-sillon')
      expect(updatedEval).toBeDefined()
      expect(updatedEval?.net.totalFees).toBe(51200 + 1000 + 25600 + 9500)
      expect(updatedEval?.net.netPerUnit).toBe(320000 - (51200 + 1000 + 25600 + 9500))
      expect(updatedEval?.comps).toHaveLength(1)
      expect(updatedEval?.fbWaKit?.title).toBe('Sillón 3 cuerpos')
    })

    it('handles delistItem idempotently when ML item is already closed/paused and emits item:updated + item:sold', async () => {
      seedConnectedMl(store)
      store.updateItem('itm-sillon', {
        mlItemId: 'MLA333222111',
        status: 'published',
        price: 320000,
      })

      let remoteStatus: 'paused' | 'closed' = 'paused'
      let getItemChecks = 0

      const fetchFn: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'PUT' && url === 'https://api.mercadolibre.com/items/MLA333222111') {
          return jsonResponse(
            {
              error: 'validation_error',
              message: 'Cannot transition item status',
              status: 400,
            },
            400,
          )
        }
        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA333222111') {
          getItemChecks += 1
          return jsonResponse({ id: 'MLA333222111', status: remoteStatus })
        }
        throw new Error(`Unexpected: ${method} ${url}`)
      }

      const ml = createMlService({ store, config: makeConfig(), fetchFn })

      // Already paused remotely -> pause succeeds idempotently and emits item:updated
      const paused = await ml.delistItem('itm-sillon', { reason: 'pause' })
      expect(paused.status).toBe('paused')
      expect(getItemChecks).toBe(1)
      expect(
        events.some((e) => e.type === 'item:updated' && e.data.item.status === 'paused'),
      ).toBe(true)

      // Already closed remotely -> sold succeeds idempotently and emits item:updated + item:sold
      remoteStatus = 'closed'
      const sold = await ml.delistItem('itm-sillon', { reason: 'sold' })
      expect(sold.status).toBe('sold')
      expect(getItemChecks).toBe(2)
      expect(
        events.some((e) => e.type === 'item:updated' && e.data.item.status === 'sold'),
      ).toBe(true)
      expect(
        events.some((e) => e.type === 'item:sold' && e.data.mlItemId === 'MLA333222111'),
      ).toBe(true)
    })

    it('falls through to fresh POST /items (reusing cached pictures) when previous mlItemId is closed, and recovers error retries by SKU', async () => {
      seedConnectedMl(store, { userId: '998877' })

      // Part 1: existing mlItemId is closed remotely -> creates fresh listing & reuses cached picture ID
      store.updateItem('itm-sillon', {
        status: 'delisted',
        mlItemId: 'MLA111000111',
        mlPermalink: 'https://articulo.mercadolibre.com.ar/MLA-111000111-old',
      })
      store.setItemMlPictureIds('itm-sillon', ['PIC-CACHED-1'])

      let createCalls = 0
      let capturedPictures: unknown = null

      const fetchFnClosed: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA111000111') {
          return jsonResponse({ id: 'MLA111000111', status: 'closed' })
        }
        if (method === 'GET' && url === 'https://api.mercadolibre.com/categories/MLA436380/attributes') {
          return jsonResponse([{ id: 'ITEM_CONDITION', tags: { required: true } }])
        }
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          createCalls += 1
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          capturedPictures = body.pictures
          return jsonResponse({
            id: 'MLA222000222',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-222000222-fresh',
          })
        }
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items/MLA222000222/description') {
          return jsonResponse({ plain_text: 'ok' })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml1 = createMlService({
        store,
        config: makeConfig(),
        fetchFn: fetchFnClosed,
        baseRetryDelayMs: 0,
      })
      const republished = await ml1.publishItem('itm-sillon', { price: 300000 })
      expect(createCalls).toBe(1)
      expect(capturedPictures).toEqual([{ id: 'PIC-CACHED-1' }])
      expect(republished.mlItemId).toBe('MLA222000222')
      expect(republished.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-222000222-fresh',
      )

      // Part 2: retrying from 'error' without mlItemId adopts active remote SKU item with zero POST /items
      store.updateItem('itm-sillon', {
        status: 'error',
        mlItemId: undefined,
        mlPermalink: undefined,
      })

      let postCalledOnRetry = false
      const fetchFnRetry: FetchLike = async (input, init) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (
          method === 'GET' &&
          url === 'https://api.mercadolibre.com/users/998877/items/search?sku=itm-sillon'
        ) {
          return jsonResponse({ results: ['MLA222000222'] })
        }
        if (method === 'GET' && url === 'https://api.mercadolibre.com/items/MLA222000222') {
          return jsonResponse({
            id: 'MLA222000222',
            status: 'active',
            permalink: 'https://articulo.mercadolibre.com.ar/MLA-222000222-fresh',
          })
        }
        if (method === 'POST' && url === 'https://api.mercadolibre.com/items') {
          postCalledOnRetry = true
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      }

      const ml2 = createMlService({ store, config: makeConfig(), fetchFn: fetchFnRetry })
      const adopted = await ml2.publishItem('itm-sillon', { price: 300000 })
      expect(postCalledOnRetry).toBe(false)
      expect(adopted.status).toBe('published')
      expect(adopted.mlItemId).toBe('MLA222000222')
      expect(adopted.mlPermalink).toBe(
        'https://articulo.mercadolibre.com.ar/MLA-222000222-fresh',
      )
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

    it('does not persist dedupe when webhook processing fails, allowing retry to succeed and third attempt to deduplicate', async () => {
      seedConnectedMl(store)
      store.updateItem('itm-sillon', { mlItemId: 'MLA111222333', status: 'published' })

      let attempts = 0
      const fetchFn: FetchLike = async (input) => {
        const url = String(input)
        if (url === 'https://api.mercadolibre.com/questions/777444') {
          attempts += 1
          if (attempts === 1) {
            return jsonResponse({ message: 'temporary ml failure' }, 502)
          }
          return jsonResponse({
            id: 777444,
            item_id: 'MLA111222333',
            text: '¿Se puede retirar hoy?',
            status: 'UNANSWERED',
            date_created: '2026-12-10T18:15:00.000Z',
            from: { id: 5151, nickname: 'RETRY_BUYER' },
          })
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }

      const ml = createMlService({
        store,
        config: makeConfig(),
        fetchFn,
        maxRetries: 0,
        baseRetryDelayMs: 0,
      })

      const payload = {
        _id: 'evt-retry-1',
        resource: '/questions/777444',
        user_id: 998877,
        topic: 'questions',
      }

      // 1st attempt fails -> must NOT mark event as deduplicated
      await expect(ml.handleWebhook(payload)).rejects.toMatchObject({ status: 502 })
      expect(store.hasWebhookEvent('evt-retry-1')).toBe(false)
      expect(ml.isWebhookDuplicate?.('evt-retry-1')).toBe(false)
      expect(store.findQuestionByMlId('777444')).toBeUndefined()

      // 2nd attempt succeeds -> ingests question and records dedupe
      const second = await ml.handleWebhook(payload)
      expect(second).toEqual({ accepted: true, duplicate: false })
      expect(attempts).toBe(2)
      expect(store.hasWebhookEvent('evt-retry-1')).toBe(true)
      expect(store.findQuestionByMlId('777444')?.text).toBe('¿Se puede retirar hoy?')

      // 3rd attempt deduplicates without calling ML
      const third = await ml.handleWebhook(payload)
      expect(third).toEqual({ accepted: true, duplicate: true })
      expect(attempts).toBe(2)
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
