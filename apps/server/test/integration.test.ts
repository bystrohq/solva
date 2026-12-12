/**
 * Full REST + SSE integration tests with mocked Mercado Libre HTTP API,
 * real SQLite (`:memory:`), real Sharp cropping, and deterministic guardrails.
 */
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAppRuntime } from '../src/app.js'
import type { AppRuntime } from '../src/app.js'
import type { FetchLike } from '../src/contracts.js'
import { parseEnv } from '../src/env.js'
import { subscribe } from '../src/lib/bus.js'
import { ServerStore } from '../src/store.js'

let cropsDir: string
let runtime: AppRuntime
let answeredMlPayloads: Array<{ question_id: unknown; text: unknown }>
let mlUpdatePayloads: Array<Record<string, unknown>>

async function makeSyntheticPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 320,
      height: 240,
      channels: 3,
      background: { r: 190, g: 180, b: 165 },
    },
  })
    .png()
    .toBuffer()
}

function buildMockMlFetch(): FetchLike {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (url.endsWith('/oauth/token') && method === 'POST') {
      return new Response(
        JSON.stringify({
          access_token: 'APP_USR-int-access',
          token_type: 'bearer',
          expires_in: 21600,
          scope: 'offline_access read write',
          user_id: 112233,
          refresh_token: 'TG-int-refresh',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (url.endsWith('/users/me')) {
      return new Response(
        JSON.stringify({ id: 112233, nickname: 'SOLVA.INT', site_id: 'MLA' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (url.endsWith('/pictures/items/upload')) {
      return new Response(
        JSON.stringify({ id: 'PIC-INT-1', url: 'https://http2.mlstatic.com/D_INT-O.jpg' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/categories\/[^/]+\/attributes/.test(url)) {
      return new Response(
        JSON.stringify([
          { id: 'BRAND', name: 'Marca', tags: { required: true } },
          { id: 'ITEM_CONDITION', name: 'Condición', tags: { required: true } },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/categories\/MLA\d+$/.test(url) && method === 'GET') {
      const catId = url.split('/').pop() ?? 'MLA3530'
      return new Response(
        JSON.stringify({
          id: catId,
          name: 'Categoría Mock',
          children_categories: [],
          settings: {
            listing_allowed: true,
            item_conditions: ['used', 'new'],
            shipping_modes: ['me2', 'not_specified'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/sites\/MLA\/listing_prices/.test(url) && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            listing_type_id: 'gold_special',
            listing_type_name: 'Clásica',
            sale_fee_amount: 39_200,
            listing_fee_amount: 0,
            requires_picture: true,
            currency_id: 'ARS',
            sale_fee_details: {
              percentage_fee: 14,
              fixed_fee: 0,
              financing_add_on_fee: 0,
            },
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/users\/\d+\/shipping_preferences/.test(url) && method === 'GET') {
      return new Response(
        JSON.stringify({
          modes: ['me2'],
          local_pick_up: true,
          free_configurations: [
            {
              condition: { value: 33_000, type: 'price' },
              rule: { default: true, free_mode: 'country', free_shipping_flag: true },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/users\/\d+\/items\/search/.test(url) && method === 'GET') {
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    if (url.endsWith('/items') && method === 'POST') {
      return new Response(
        JSON.stringify({
          id: 'MLA555444333',
          status: 'active',
          permalink: 'https://articulo.mercadolibre.com.ar/MLA-555444333-item',
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/items\/MLA\d+$/.test(url) && method === 'PUT') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      mlUpdatePayloads.push(body)
      return new Response(JSON.stringify({ id: 'MLA555444333', ...body }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    if (/\/items\/MLA\d+$/.test(url) && method === 'GET') {
      return new Response(JSON.stringify({ id: 'MLA555444333', status: 'active' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    if (/\/questions\/888111$/.test(url)) {
      return new Response(
        JSON.stringify({
          id: 888111,
          item_id: 'MLA555444333',
          text: '¿Me lo dejás a $260.000?',
          status: 'UNANSWERED',
          date_created: new Date().toISOString(),
          from: { id: 9001 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/orders\/444999$/.test(url)) {
      return new Response(
        JSON.stringify({
          id: 444999,
          status: 'paid',
          total_amount: 280_000,
          currency_id: 'ARS',
          date_closed: new Date().toISOString(),
          order_items: [{ item: { id: 'MLA555444333' }, unit_price: 280_000 }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (url.endsWith('/answers') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { question_id: unknown; text: unknown }
      answeredMlPayloads.push(body)
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ message: `Unmocked ${method} ${url}` }), { status: 404 })
  }) as FetchLike
}

beforeEach(() => {
  cropsDir = mkdtempSync(join(tmpdir(), 'solva-int-crops-'))
  answeredMlPayloads = []
  mlUpdatePayloads = []

  const config = parseEnv({
    NODE_ENV: 'test',
    ML_CLIENT_ID: 'int-client-id',
    ML_CLIENT_SECRET: 'int-client-secret',
    ML_SITE_ID: 'MLA',
    ML_REDIRECT_URI: 'http://localhost:3456/api/ml/callback',
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    CROPS_DIR: cropsDir,
    CORS_ORIGIN: 'http://localhost:5173',
  })

  const store = new ServerStore(undefined, { seedDemo: true })
  runtime = createAppRuntime({
    store,
    config,
    fetchFn: buildMockMlFetch(),
    searchFn: async ({ name }) => {
      if (name.toLowerCase().includes('lámpara') || name.toLowerCase().includes('lampara')) {
        return [
          { title: 'Lámpara chica 1', price: 9000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
          { title: 'Lámpara chica 2', price: 10000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
          { title: 'Lámpara chica 3', price: 11000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
        ]
      }
      return [
        { title: 'Comp 1', price: 270_000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
        { title: 'Comp 2', price: 280_000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
        { title: 'Comp 3', price: 290_000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
      ]
    },
  })
})

afterEach(() => {
  runtime.stop()
  runtime.store.close()
  rmSync(cropsDir, { recursive: true, force: true })
})

async function connectMockOAuth() {
  const authRes = await runtime.app.request('/api/ml/auth')
  expect(authRes.status).toBe(302)
  const redirectUrl = new URL(authRes.headers.get('location') ?? '')
  const state = redirectUrl.searchParams.get('state') ?? ''
  const cbRes = await runtime.app.request(
    `/api/ml/callback?code=test-code&state=${encodeURIComponent(state)}`,
  )
  expect(cbRes.status).toBe(200)
}

describe('REST + SSE integration with mocked ML API', () => {
  it('enforces local/Deska CORS policy and rejects remote origins', async () => {
    const localRes = await runtime.app.request('/health', {
      headers: { Origin: 'http://localhost:5173' },
    })
    expect(localRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')

    const deskaNullRes = await runtime.app.request('/health', {
      headers: { Origin: 'null' },
    })
    expect(deskaNullRes.headers.get('access-control-allow-origin')).toBe('null')

    const vercelRes = await runtime.app.request('/health', {
      headers: { Origin: 'https://app-solva.vercel.app' },
    })
    expect(vercelRes.headers.get('access-control-allow-origin')).toBe(
      'https://app-solva.vercel.app',
    )

    const evilRes = await runtime.app.request('/health', {
      headers: { Origin: 'https://evil.example.com' },
    })
    expect(evilRes.headers.get('access-control-allow-origin')).toBeFalsy()
  })

  it('acknowledges the Private Network Access preflight used by the Vercel callback', async () => {
    const res = await runtime.app.request('/api/ml/callback', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://app-solva.vercel.app',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Private-Network': 'true',
      },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe(
      'https://app-solva.vercel.app',
    )
    expect(res.headers.get('access-control-allow-private-network')).toBe('true')
  })

  it('renders a friendly HTML callback page for browsers and keeps JSON for clients', async () => {
    const authRes = await runtime.app.request('/api/ml/auth')
    const redirectUrl = new URL(authRes.headers.get('location') ?? '')
    const state = redirectUrl.searchParams.get('state') ?? ''

    const htmlRes = await runtime.app.request(
      `/api/ml/callback?code=test-code&state=${encodeURIComponent(state)}`,
      { headers: { accept: 'text/html,application/xhtml+xml' } },
    )
    expect(htmlRes.status).toBe(200)
    expect(htmlRes.headers.get('content-type')).toContain('text/html')
    expect(htmlRes.headers.get('cache-control')).toBe('no-store')
    const html = await htmlRes.text()
    expect(html).toContain('¡Mercado Libre conectado!')
    expect(html).toContain('Volver a Solva')
    expect(html).toContain('SOLVA.INT')
  })

  it('renders a clear HTML error when ML denies access or the state is invalid', async () => {
    const denied = await runtime.app.request(
      '/api/ml/callback?error=access_denied&error_description=The+user+denied+the+request',
      { headers: { accept: 'text/html' } },
    )
    expect(denied.status).toBe(400)
    expect(denied.headers.get('content-type')).toContain('text/html')
    expect(await denied.text()).toContain('Cancelaste la autorización')

    const invalid = await runtime.app.request('/api/ml/callback?code=x&state=wrong', {
      headers: { accept: 'text/html' },
    })
    expect(invalid.status).toBe(400)
    expect(await invalid.text()).toContain('No se pudo conectar Mercado Libre')

    const json = await runtime.app.request('/api/ml/callback?code=x&state=wrong', {
      headers: { accept: 'application/json' },
    })
    expect(json.status).toBe(400)
    expect(json.headers.get('content-type')).toContain('application/json')
    const body = (await json.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_state')
  })

  it('runs OAuth PKCE -> scan-room -> crop -> evaluate -> publish -> webhook auto-reply -> orders_v2', async () => {
    const emittedEvents: string[] = []
    const unsub = subscribe((event) => emittedEvents.push(event.type))

    try {
      await connectMockOAuth()

      const healthRes = await runtime.app.request('/health')
      const health = (await healthRes.json()) as { ml: { connected: boolean; nickname?: string } }
      expect(health.ml.connected).toBe(true)
      expect(health.ml.nickname).toBe('SOLVA.INT')

      // Scan room with real sharp PNG
      const png = await makeSyntheticPng()
      const scanRes = await runtime.app.request('/api/scan-room', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          roomId: 'room-int',
          roomName: 'Escritorio',
          imageBase64: png.toString('base64'),
          mimeType: 'image/png',
        }),
      })
      expect(scanRes.status).toBe(201)
      const scanData = (await scanRes.json()) as { items: Array<{ id: string; imageUrl?: string }> }
      expect(scanData.items.length).toBeGreaterThanOrEqual(2)

      const item = scanData.items[0]!
      const cropPath = item.imageUrl!.slice(item.imageUrl!.indexOf('/api/crops/'))
      const cropRes = await runtime.app.request(cropPath)
      expect(cropRes.status).toBe(200)
      expect(cropRes.headers.get('content-type')).toBe('image/jpeg')

      // Evaluate with web comps -> recommends mercadolibre + generates FB/WA kit
      const evalRes = await runtime.app.request(`/api/items/${item.id}/evaluate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: 'medium' }),
      })
      expect(evalRes.status).toBe(200)
      const evalData = (await evalRes.json()) as {
        suggestedPrice: number
        recommendedChannel: string
        fbWaKit: { title: string; body: string }
      }
      expect(evalData.suggestedPrice).toBe(280_000)
      expect(evalData.recommendedChannel).toBe('mercadolibre')
      expect(evalData.fbWaKit.body.length).toBeGreaterThan(10)

      // Set policy to autoReply: true with floor 240k
      const policyRes = await runtime.app.request('/api/policy', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          itemId: item.id,
          floorPrice: 240_000,
          targetPrice: 280_000,
          autoReply: true,
          tone: 'friendly',
        }),
      })
      expect(policyRes.status).toBe(200)

      // Publish to ML
      const pubRes = await runtime.app.request(`/api/items/${item.id}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ price: 280_000 }),
      })
      expect(pubRes.status).toBe(200)
      const pubItem = (await pubRes.json()) as {
        status: string
        mlItemId?: string
        mlPermalink?: string
      }
      expect(pubItem.status).toBe('published')
      expect(pubItem.mlItemId).toBe('MLA555444333')
      expect(pubItem.mlPermalink).toBe('https://articulo.mercadolibre.com.ar/MLA-555444333-item')

      // Verify live ML listing_prices fee confirmation persisted in evaluation
      const storedEval = runtime.store.getLatestEvaluation(item.id)
      expect(storedEval?.net.notes).toContain('listing_prices')

      // Incoming ML question webhook -> responds immediately, auto-negotiates and calls POST /answers
      const qWebhookRes = await runtime.app.request('/api/ml/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          _id: 'wh-int-q1',
          resource: '/questions/888111',
          user_id: 112233,
          topic: 'questions',
        }),
      })
      expect(qWebhookRes.status).toBe(200)
      await runtime.flushWebhooks()
      expect(answeredMlPayloads.length).toBe(1)
      expect(answeredMlPayloads[0]?.question_id).toBe(888111)

      // Duplicate webhook event is safely ignored
      const dupRes = await runtime.app.request('/api/ml/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          _id: 'wh-int-q1',
          resource: '/questions/888111',
          user_id: 112233,
          topic: 'questions',
        }),
      })
      expect(dupRes.status).toBe(200)
      const dupData = (await dupRes.json()) as { duplicate: boolean }
      expect(dupData.duplicate).toBe(true)
      await runtime.flushWebhooks()
      expect(answeredMlPayloads.length).toBe(1)

      // Incoming orders_v2 webhook -> marks item sold and emits item:sold
      const orderWebhookRes = await runtime.app.request('/api/ml/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          _id: 'wh-int-order-1',
          resource: '/orders/444999',
          user_id: 112233,
          topic: 'orders_v2',
        }),
      })
      expect(orderWebhookRes.status).toBe(200)
      await runtime.flushWebhooks()
      expect(runtime.store.findItem(item.id)?.status).toBe('sold')

      expect(emittedEvents).toContain('ml:status')
      expect(emittedEvents).toContain('item:updated')
      expect(emittedEvents).toContain('question:received')
      expect(emittedEvents).toContain('question:answered')
      expect(emittedEvents).toContain('item:sold')
    } finally {
      unsub()
    }
  })

  it('recommends fb_whatsapp for cheap items where ML fees eat margin', async () => {
    const evalRes = await runtime.app.request('/api/items/itm-lampara/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ size: 'medium' }),
    })
    expect(evalRes.status).toBe(200)
    const evalData = (await evalRes.json()) as {
      suggestedPrice: number
      recommendedChannel: string
      net: { netPerUnit: number }
      directNet: { netPerUnit: number }
    }
    expect(evalData.suggestedPrice).toBe(10_000)
    expect(evalData.recommendedChannel).toBe('fb_whatsapp')
    expect(evalData.directNet.netPerUnit).toBe(10_000)
    expect(evalData.net.netPerUnit).toBeLessThan(evalData.directNet.netPerUnit * 0.5)
  })

  it('supports link-ml fallback and delist with ML status update', async () => {
    await connectMockOAuth()

    const linkRes = await runtime.app.request('/api/items/itm-auriculares/link-ml', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mlItemId: 'MLA555444333' }),
    })
    expect(linkRes.status).toBe(200)
    const linked = (await linkRes.json()) as { status: string; mlItemId: string }
    expect(linked.status).toBe('published')
    expect(linked.mlItemId).toBe('MLA555444333')

    const delistRes = await runtime.app.request('/api/items/itm-auriculares/delist', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'pause' }),
    })
    expect(delistRes.status).toBe(200)
    const paused = (await delistRes.json()) as { status: string }
    expect(paused.status).toBe('paused')
    expect(mlUpdatePayloads).toContainEqual({ status: 'paused' })
  })

  it('streams SSE hello + ml:status + live events', async () => {
    const controller = new AbortController()
    const res = await runtime.app.request('/api/events', { signal: controller.signal })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let output = ''

    // Trigger a live event right after subscribing
    setTimeout(() => {
      void runtime.app.request('/api/dev/simulate-question', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId: 'itm-sillon', text: '¿Está disponible?' }),
      })
    }, 30)

    const deadline = Date.now() + 2000
    while (Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), 500),
        ),
      ])
      if (chunk.value) {
        output += decoder.decode(chunk.value, { stream: true })
        if (output.includes('event: question:received')) break
      }
      if (chunk.done) break
    }

    controller.abort()
    await reader.cancel().catch(() => {})

    expect(output).toContain('event: hello')
    expect(output).toContain('event: ml:status')
    expect(output).toContain('event: question:received')
  })

  it('responds 200 immediately on POST /api/ml/webhook while slow ML fetch finishes in background', async () => {
    let releaseSlowFetch!: () => void
    const slowGate = new Promise<void>((resolve) => {
      releaseSlowFetch = resolve
    })

    const slowStore = new ServerStore(undefined, { seedDemo: true })
    slowStore.updateItem('itm-sillon', { mlItemId: 'MLA777888111', status: 'published' })

    const slowConfig = parseEnv({
      NODE_ENV: 'test',
      ML_CLIENT_ID: 'int-client-id',
      ML_CLIENT_SECRET: 'int-client-secret',
      ML_SITE_ID: 'MLA',
      ML_REDIRECT_URI: 'http://localhost:3456/api/ml/callback',
      TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      CROPS_DIR: cropsDir,
    })

    const slowRuntime = createAppRuntime({
      store: slowStore,
      config: slowConfig,
      fetchFn: (async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        if (url.endsWith('/oauth/token')) {
          return new Response(
            JSON.stringify({
              access_token: 'APP_USR-slow-access',
              token_type: 'bearer',
              expires_in: 21600,
              scope: 'offline_access read write',
              user_id: 112233,
              refresh_token: 'TG-slow-refresh',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/users/me')) {
          return new Response(
            JSON.stringify({ id: 112233, nickname: 'SOLVA.SLOW', site_id: 'MLA' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/questions/909090')) {
          await slowGate
          return new Response(
            JSON.stringify({
              id: 909090,
              item_id: 'MLA777888111',
              text: '¿Tiene stock inmediato?',
              status: 'UNANSWERED',
              date_created: new Date().toISOString(),
              from: { id: 4242, nickname: 'SLOW_BUYER' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({ message: `Unmocked ${url}` }), { status: 404 })
      }) as FetchLike,
    })

    try {
      const authRes = await slowRuntime.app.request('/api/ml/auth')
      const state = new URL(authRes.headers.get('location') ?? '').searchParams.get('state') ?? ''
      await slowRuntime.app.request(`/api/ml/callback?code=c&state=${encodeURIComponent(state)}`)

      const started = Date.now()
      const res = await slowRuntime.app.request('/api/ml/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          _id: 'wh-slow-1',
          resource: '/questions/909090',
          user_id: 112233,
          topic: 'questions',
        }),
      })
      const elapsedMs = Date.now() - started

      expect(res.status).toBe(200)
      expect(elapsedMs).toBeLessThan(500)
      const body = (await res.json()) as { ok: boolean; accepted: boolean; duplicate: boolean }
      expect(body).toEqual({ ok: true, accepted: true, duplicate: false })

      // Question is not yet ingested while ML fetch is still blocked
      expect(slowStore.findQuestionByMlId('909090')).toBeUndefined()

      // Concurrent duplicate while still in-flight returns duplicate: true immediately
      const inFlightDup = await slowRuntime.app.request('/api/ml/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          _id: 'wh-slow-1',
          resource: '/questions/909090',
          user_id: 112233,
          topic: 'questions',
        }),
      })
      expect(inFlightDup.status).toBe(200)
      expect((await inFlightDup.json()) as { duplicate: boolean }).toMatchObject({
        ok: true,
        accepted: true,
        duplicate: true,
      })

      releaseSlowFetch()
      await slowRuntime.flushWebhooks()

      const saved = slowStore.findQuestionByMlId('909090')
      expect(saved).toBeDefined()
      expect(saved?.text).toBe('¿Tiene stock inmediato?')
    } finally {
      releaseSlowFetch()
      await slowRuntime.flushWebhooks()
      slowRuntime.stop()
      slowStore.close()
    }
  })
})
