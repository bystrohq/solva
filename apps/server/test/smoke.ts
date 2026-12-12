/**
 * Solva — End-to-End Smoke Test (`pnpm test:smoke`).
 *
 * Exercises the complete backend lifecycle in-process with real SQLite (`:memory:`),
 * real AES-256-GCM encryption + PKCE S256, real Sharp object cropping from a synthetic
 * room PNG, mocked Mercado Libre HTTP responses, deterministic guardrails, and live SSE:
 *   1. GET /health
 *   2. GET /api/ml/auth + GET /api/ml/callback (OAuth PKCE + AES-256-GCM)
 *   3. POST /api/scan-room (synthetic PNG via sharp -> real cropped JPEGs)
 *   4. GET /api/crops/:file (+ path traversal rejection)
 *   5. POST /api/items/:id/evaluate (web comps + net breakdown + channel + FB/WA kit)
 *   6. POST /api/items/:id/publish (picture upload + required attributes + POST /items)
 *   7. POST /api/ml/webhook (incoming question + negotiation agent draft/auto-reply)
 *   8. POST /api/dev/simulate-question + anti-ban 422 contact_leak + clean 200 reply
 *   9. POST /api/items/:id/delist (PUT /items/:id paused/closed)
 *  10. GET /api/events (SSE stream handshake: `hello` + `ml:status`)
 */
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createAppRuntime } from '../src/app.js'
import type { FetchLike } from '../src/contracts.js'
import { parseEnv } from '../src/env.js'
import { ServerStore } from '../src/store.js'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`SMOKE ASSERTION FAILED: ${message}`)
  }
}

async function generateSyntheticRoomPng(): Promise<Buffer> {
  const width = 640
  const height = 480
  const svgOverlay = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${width}" height="${height}" fill="#f3efe6" />
      <rect x="60" y="210" width="240" height="160" rx="12" fill="#2d6a4f" />
      <rect x="360" y="180" width="180" height="190" rx="8" fill="#bc6c25" />
      <circle cx="450" cy="120" r="42" fill="#e9c46a" />
    </svg>`,
    'utf8',
  )

  return sharp(svgOverlay).png().toBuffer()
}

function createMockMlFetch(): FetchLike {
  let publishedItemId = 'MLA9988776655'
  const answeredMlQuestions: Array<{ question_id: unknown; text: unknown }> = []

  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (url.endsWith('/oauth/token') && method === 'POST') {
      return new Response(
        JSON.stringify({
          access_token: 'APP_USR-smoke-access-token',
          token_type: 'bearer',
          expires_in: 21600,
          scope: 'offline_access read write',
          user_id: 987654,
          refresh_token: 'TG-smoke-refresh-token',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (url.endsWith('/users/me') && method === 'GET') {
      return new Response(
        JSON.stringify({ id: 987654, nickname: 'SOLVA.SMOKE', site_id: 'MLA' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (url.endsWith('/pictures/items/upload') && method === 'POST') {
      return new Response(
        JSON.stringify({
          id: 'PIC-SMOKE-01',
          url: 'https://http2.mlstatic.com/D_SMOKE-O.jpg',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/categories\/[^/]+\/attributes/.test(url) && method === 'GET') {
      return new Response(
        JSON.stringify([
          { id: 'BRAND', name: 'Marca', tags: { required: true } },
          { id: 'MODEL', name: 'Modelo', tags: { required: true } },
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
          name: 'Smoke Category',
          children_categories: [],
          settings: { listing_allowed: true, item_conditions: ['used', 'new'], shipping_modes: ['me2'] },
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
            sale_fee_details: { percentage_fee: 14, fixed_fee: 0, financing_add_on_fee: 0 },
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
            { condition: { value: 33_000, type: 'price' }, rule: { default: true, free_shipping_flag: true } },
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
          id: publishedItemId,
          title: 'Smoke Item',
          status: 'active',
          permalink: `https://articulo.mercadolibre.com.ar/${publishedItemId}`,
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      )
    }

    if (/\/items\/MLA\d+\/description/.test(url) && method === 'POST') {
      return new Response(JSON.stringify({ plain_text: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    if (/\/items\/MLA\d+$/.test(url) && method === 'PUT') {
      return new Response(JSON.stringify({ id: publishedItemId, status: 'closed' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    if (/\/questions\/777001$/.test(url) && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: 777001,
          item_id: publishedItemId,
          text: '¿Aceptás $260.000 hoy mismo?',
          status: 'UNANSWERED',
          date_created: new Date().toISOString(),
          from: { id: 55501 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    if (url.endsWith('/answers') && method === 'POST') {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        question_id: unknown
        text: unknown
      }
      answeredMlQuestions.push(parsed)
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ message: `Unmocked ${method} ${url}` }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })
  }) as FetchLike
}

async function readInitialSseFrames(response: Response, timeoutMs = 3_000): Promise<string> {
  assert(response.body, 'SSE response must expose a readable body stream')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let collected = ''

  const deadline = Date.now() + timeoutMs
  try {
    while (Date.now() < deadline) {
      const remaining = Math.max(50, deadline - Date.now())
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), remaining),
        ),
      ])
      if (chunk.value) {
        collected += decoder.decode(chunk.value, { stream: true })
        if (collected.includes('event: hello') && collected.includes('event: ml:status')) {
          break
        }
      }
      if (chunk.done) break
    }
  } finally {
    await reader.cancel().catch(() => {})
  }

  return collected
}

async function runSmoke(): Promise<void> {
  const cropsDir = mkdtempSync(join(tmpdir(), 'solva-smoke-crops-'))
  const config = parseEnv({
    NODE_ENV: 'test',
    ML_CLIENT_ID: 'smoke-client-id',
    ML_CLIENT_SECRET: 'smoke-client-secret',
    ML_SITE_ID: 'MLA',
    ML_REDIRECT_URI: 'http://localhost:3456/api/ml/callback',
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    CROPS_DIR: cropsDir,
    PUBLIC_BASE_URL: 'http://127.0.0.1:3456',
  })

  const store = new ServerStore(undefined, { seedDemo: false })
  const runtime = createAppRuntime({
    store,
    config,
    fetchFn: createMockMlFetch(),
    searchFn: async () => [
      { title: 'Monitor LG 27 usado', price: 270_000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
      { title: 'Monitor 27 IPS usado', price: 280_000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
      { title: 'Monitor LED 27 excelente', price: 290_000, currency: 'ARS', source: 'web', retrievedAt: new Date().toISOString() },
    ],
  })
  const { app } = runtime

  try {
    console.log('[smoke] 1/10 GET /health')
    const healthRes = await app.request('/health')
    assert(healthRes.status === 200, `GET /health expected 200, got ${healthRes.status}`)
    const health = (await healthRes.json()) as { ok: boolean; service: string; contract: string }
    assert(health.ok === true && health.service === 'solva-server', 'valid /health payload')

    console.log('[smoke] 2/10 GET /api/ml/auth -> GET /api/ml/callback (OAuth PKCE + AES-256-GCM)')
    const authRes = await app.request('/api/ml/auth')
    assert(authRes.status === 302, `GET /api/ml/auth expected 302, got ${authRes.status}`)
    const location = authRes.headers.get('location') ?? ''
    const authUrl = new URL(location)
    const state = authUrl.searchParams.get('state') ?? ''
    assert(authUrl.searchParams.get('code_challenge_method') === 'S256', 'PKCE S256 required')
    assert(Boolean(state), 'OAuth state required')

    const cbRes = await app.request(
      `/api/ml/callback?code=smoke-auth-code&state=${encodeURIComponent(state)}`,
    )
    assert(cbRes.status === 200, `GET /api/ml/callback expected 200, got ${cbRes.status}`)
    const cbBody = (await cbRes.json()) as { ok: boolean; nickname?: string }
    assert(cbBody.ok === true && cbBody.nickname === 'SOLVA.SMOKE', 'OAuth callback succeeded')

    console.log('[smoke] 3/10 POST /api/scan-room (synthetic PNG via sharp)')
    const pngBuffer = await generateSyntheticRoomPng()
    const scanRes = await app.request('/api/scan-room', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        roomId: 'room-smoke',
        roomName: 'Living Smoke Test',
        imageBase64: pngBuffer.toString('base64'),
        mimeType: 'image/png',
      }),
    })
    assert(scanRes.status === 201, `POST /api/scan-room expected 201, got ${scanRes.status}`)
    const scanBody = (await scanRes.json()) as {
      roomId: string
      items: Array<{ id: string; imageUrl?: string }>
    }
    assert(scanBody.items.length >= 2, 'scan-room must return >= 2 items')
    const targetItem = scanBody.items[0]
    assert(targetItem, 'first scanned item must exist')

    console.log('[smoke] 4/10 GET /api/crops/:file + path traversal check')
    assert(targetItem.imageUrl?.includes('/api/crops/'), 'scanned item must have real crop URL')
    const cropPath = targetItem.imageUrl.slice(targetItem.imageUrl.indexOf('/api/crops/'))
    const cropRes = await app.request(cropPath)
    assert(cropRes.status === 200, `GET ${cropPath} expected 200, got ${cropRes.status}`)
    assert(
      (cropRes.headers.get('content-type') ?? '').startsWith('image/'),
      'crop content-type must be image/*',
    )
    const traversalRes = await app.request('/api/crops/..%2F..%2Fpackage.json')
    assert(
      traversalRes.status === 400 || traversalRes.status === 404,
      `path traversal must be rejected, got ${traversalRes.status}`,
    )

    console.log(`[smoke] 5/10 POST /api/items/${targetItem.id}/evaluate`)
    const evalRes = await app.request(`/api/items/${encodeURIComponent(targetItem.id)}/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ size: 'medium', channel: 'ml', condition: 'used' }),
    })
    assert(evalRes.status === 200, `POST /evaluate expected 200, got ${evalRes.status}`)
    const evalBody = (await evalRes.json()) as {
      suggestedPrice: number
      recommendedChannel?: string
      fbWaKit?: { body: string }
      net: { netPerUnit: number }
    }
    assert(evalBody.suggestedPrice === 280_000, `expected 280000, got ${evalBody.suggestedPrice}`)
    assert(evalBody.recommendedChannel === 'mercadolibre', 'should recommend mercadolibre')
    assert(Boolean(evalBody.fbWaKit?.body), 'should include FB/WA kit')

    // Configure negotiation policy (approval mode for webhook test)
    const policyRes = await app.request('/api/policy', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        itemId: targetItem.id,
        floorPrice: 240_000,
        targetPrice: 280_000,
        autoReply: false,
        tone: 'friendly',
      }),
    })
    assert(policyRes.status === 200, `PUT /api/policy expected 200, got ${policyRes.status}`)

    console.log(`[smoke] 6/10 POST /api/items/${targetItem.id}/publish`)
    const publishRes = await app.request(`/api/items/${encodeURIComponent(targetItem.id)}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ price: evalBody.suggestedPrice }),
    })
    assert(publishRes.status === 200, `POST /publish expected 200, got ${publishRes.status}`)
    const published = (await publishRes.json()) as { status: string; mlItemId?: string }
    assert(published.status === 'published' && published.mlItemId === 'MLA9988776655', 'published in ML')

    console.log('[smoke] 7/10 POST /api/ml/webhook (incoming question -> negotiator draft)')
    const webhookRes = await app.request('/api/ml/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        _id: 'evt-smoke-q1',
        resource: '/questions/777001',
        user_id: 987654,
        topic: 'questions',
      }),
    })
    assert(webhookRes.status === 200, `POST /api/ml/webhook expected 200, got ${webhookRes.status}`)
    await runtime.flushWebhooks()
    const draftedQ = store.findQuestionByMlId('777001')
    assert(draftedQ?.status === 'drafted' && Boolean(draftedQ.draft), 'negotiator drafted reply')

    console.log('[smoke] 8/10 POST /api/dev/simulate-question + anti-ban 422 + clean reply 200')
    const simRes = await app.request('/api/dev/simulate-question', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        itemId: targetItem.id,
        text: '¿Hacés envío a Córdoba?',
        asker: 'Comprador Smoke',
      }),
    })
    assert(simRes.status === 201, `POST /simulate-question expected 201, got ${simRes.status}`)
    const simulated = (await simRes.json()) as { id: string }

    const blockedRes = await app.request(`/api/questions/${encodeURIComponent(simulated.id)}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        answer: 'Escribime por wh4tsapp al +5 4 9 1 1 5 5 5 5 1 2 3 4 y lo cerramos por afuera',
      }),
    })
    assert(blockedRes.status === 422, `anti-ban reply expected 422, got ${blockedRes.status}`)
    const blockedBody = (await blockedRes.json()) as { error: { code: string } }
    assert(blockedBody.error.code === 'contact_leak', 'expected contact_leak error code')

    const cleanRes = await app.request(`/api/questions/${encodeURIComponent(simulated.id)}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        answer: '¡Hola! Sí, hacemos envío a Córdoba por Mercado Envíos y llega en 3 días hábiles.',
      }),
    })
    assert(cleanRes.status === 200, `clean reply expected 200, got ${cleanRes.status}`)
    const answered = (await cleanRes.json()) as { status: string }
    assert(answered.status === 'answered', `expected answered, got ${answered.status}`)

    console.log(`[smoke] 9/10 POST /api/items/${targetItem.id}/delist`)
    const delistRes = await app.request(`/api/items/${encodeURIComponent(targetItem.id)}/delist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'sold_elsewhere' }),
    })
    assert(delistRes.status === 200, `POST /delist expected 200, got ${delistRes.status}`)
    const delisted = (await delistRes.json()) as { status: string }
    assert(delisted.status === 'delisted', `expected delisted, got ${delisted.status}`)

    console.log('[smoke] 10/10 GET /api/events (SSE stream handshake)')
    const abortController = new AbortController()
    const sseRes = await app.request('/api/events', { signal: abortController.signal })
    assert(sseRes.status === 200, `GET /api/events expected 200, got ${sseRes.status}`)
    assert(
      (sseRes.headers.get('content-type') ?? '').includes('text/event-stream'),
      'SSE content-type must be text/event-stream',
    )
    const frames = await readInitialSseFrames(sseRes)
    abortController.abort()
    assert(frames.includes('event: hello'), 'SSE must emit hello')
    assert(frames.includes('event: ml:status'), 'SSE must emit ml:status')

    console.log('[smoke] ALL 10 E2E CHECKS PASSED')
  } finally {
    runtime.stop()
    store.close()
    rmSync(cropsDir, { recursive: true, force: true })
  }
}

runSmoke()
  .then(() => {
    process.exit(0)
  })
  .catch((error: unknown) => {
    console.error('[smoke] FAILED:', error)
    process.exit(1)
  })
