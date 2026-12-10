/**
 * VendeTodo — End-to-End Smoke Test (`pnpm --filter @vendetodo/server test:smoke`).
 *
 * Generates a real synthetic PNG room photo via `sharp` and exercises the full
 * server lifecycle via HTTP requests against `createApp()`:
 *   1. GET /health
 *   2. POST /api/scan-room (synthetic PNG room photo)
 *   3. GET /api/crops/:file (+ path-traversal rejection check)
 *   4. POST /api/items/:id/evaluate
 *   5. POST /api/items/:id/publish
 *   6. POST /api/dev/simulate-question
 *   7. POST /api/questions/:id/reply (anti-ban 422 contact_leak)
 *   8. POST /api/questions/:id/reply (clean 200 answered)
 *   9. POST /api/items/:id/delist
 *  10. GET /api/events (SSE stream handshake: `hello` + `ml:status`)
 */
import sharp from 'sharp'
import { createApp } from '../src/app.js'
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
  const store = new ServerStore(undefined, { seedDemo: true })
  const app = createApp()

  try {
    console.log('[smoke] 1/10 GET /health')
    const healthRes = await app.request('/health')
    assert(healthRes.status === 200, `GET /health expected 200, got ${healthRes.status}`)
    const health = (await healthRes.json()) as {
      ok: boolean
      service: string
      contract: string
    }
    assert(health.ok === true, 'health.ok must be true')
    assert(health.service === 'vendetodo-server', `unexpected service: ${health.service}`)

    console.log('[smoke] 2/10 POST /api/scan-room (synthetic PNG via sharp)')
    const pngBuffer = await generateSyntheticRoomPng()
    assert(pngBuffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'valid PNG magic bytes')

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
    assert(
      scanRes.status === 201 || scanRes.status === 200,
      `POST /api/scan-room expected 201, got ${scanRes.status}`,
    )
    const scanBody = (await scanRes.json()) as {
      roomId: string
      items: Array<{ id: string; imageUrl?: string }>
    }
    assert(Array.isArray(scanBody.items) && scanBody.items.length > 0, 'scan-room must return >= 1 item')
    const targetItem = scanBody.items[0]
    assert(targetItem, 'first scanned item must exist')

    console.log('[smoke] 3/10 GET /api/crops/:file + path traversal check')
    if (targetItem.imageUrl && targetItem.imageUrl.includes('/api/crops/')) {
      const cropPath = targetItem.imageUrl.slice(targetItem.imageUrl.indexOf('/api/crops/'))
      const cropRes = await app.request(cropPath)
      assert(cropRes.status === 200, `GET ${cropPath} expected 200, got ${cropRes.status}`)
      const contentType = cropRes.headers.get('content-type') ?? ''
      assert(contentType.startsWith('image/'), `crop content-type must be image/*, got ${contentType}`)
    }
    const traversalRes = await app.request('/api/crops/..%2F..%2Fpackage.json')
    assert(
      traversalRes.status === 400 || traversalRes.status === 404,
      `path traversal must be rejected (400/404), got ${traversalRes.status}`,
    )

    console.log(`[smoke] 4/10 POST /api/items/${targetItem.id}/evaluate`)
    const evalRes = await app.request(`/api/items/${encodeURIComponent(targetItem.id)}/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        price: 280_000,
        size: 'medium',
        channel: 'ml',
        condition: 'used',
      }),
    })
    assert(evalRes.status === 200, `POST /evaluate expected 200, got ${evalRes.status}`)
    const evalBody = (await evalRes.json()) as {
      suggestedPrice: number
      net: { netPerUnit: number; totalFees: number }
    }
    assert(typeof evalBody.suggestedPrice === 'number' && evalBody.suggestedPrice > 0, 'valid suggestedPrice')
    assert(typeof evalBody.net?.netPerUnit === 'number', 'valid netPerUnit')

    console.log(`[smoke] 5/10 POST /api/items/${targetItem.id}/publish`)
    const publishRes = await app.request(`/api/items/${encodeURIComponent(targetItem.id)}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        price: evalBody.suggestedPrice,
      }),
    })
    assert(publishRes.status === 200, `POST /publish expected 200, got ${publishRes.status}`)
    const published = (await publishRes.json()) as { status: string; mlItemId?: string }
    assert(published.status === 'published', `expected status published, got ${published.status}`)

    console.log('[smoke] 6/10 POST /api/dev/simulate-question')
    const simRes = await app.request('/api/dev/simulate-question', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        itemId: targetItem.id,
        text: '¿Hola! ¿Aceptás $240.000 y hacés envío a Córdoba?',
        asker: 'Comprador Smoke',
      }),
    })
    assert(simRes.status === 201, `POST /simulate-question expected 201, got ${simRes.status}`)
    const simulated = (await simRes.json()) as { id: string; status: string }
    assert(Boolean(simulated.id), 'simulated question must have an id')

    console.log(`[smoke] 7/10 POST /api/questions/${simulated.id}/reply (anti-ban 422)`)
    const blockedRes = await app.request(`/api/questions/${encodeURIComponent(simulated.id)}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        answer: 'Escribime por wh4tsapp al +5 4 9 1 1 5 5 5 5 1 2 3 4 y lo cerramos por afuera',
      }),
    })
    assert(blockedRes.status === 422, `anti-ban reply expected 422, got ${blockedRes.status}`)
    const blockedBody = (await blockedRes.json()) as { error: { code: string } }
    assert(
      blockedBody.error?.code === 'contact_leak',
      `expected error.code contact_leak, got ${blockedBody.error?.code}`,
    )

    console.log(`[smoke] 8/10 POST /api/questions/${simulated.id}/reply (clean 200)`)
    const cleanRes = await app.request(`/api/questions/${encodeURIComponent(simulated.id)}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        answer: '¡Hola! Sí, hacemos envío a Córdoba por Mercado Envíos y llega en 3 días hábiles.',
      }),
    })
    assert(cleanRes.status === 200, `clean reply expected 200, got ${cleanRes.status}`)
    const answered = (await cleanRes.json()) as { status: string }
    assert(answered.status === 'answered', `expected status answered, got ${answered.status}`)

    console.log(`[smoke] 9/10 POST /api/items/${targetItem.id}/delist`)
    const delistRes = await app.request(`/api/items/${encodeURIComponent(targetItem.id)}/delist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'sold_elsewhere' }),
    })
    assert(delistRes.status === 200, `POST /delist expected 200, got ${delistRes.status}`)
    const delisted = (await delistRes.json()) as { status: string }
    assert(
      delisted.status === 'paused' || delisted.status === 'delisted',
      `expected paused/delisted, got ${delisted.status}`,
    )

    console.log('[smoke] 10/10 GET /api/events (SSE stream handshake)')
    const abortController = new AbortController()
    const sseRes = await app.request('/api/events', { signal: abortController.signal })
    assert(sseRes.status === 200, `GET /api/events expected 200, got ${sseRes.status}`)
    const sseContentType = sseRes.headers.get('content-type') ?? ''
    assert(
      sseContentType.includes('text/event-stream'),
      `expected text/event-stream, got ${sseContentType}`,
    )
    const frames = await readInitialSseFrames(sseRes)
    abortController.abort()
    assert(frames.includes('event: hello'), 'SSE stream must emit hello event')
    assert(frames.includes('event: ml:status'), 'SSE stream must emit ml:status event')

    // Ensure SQLite store sanity check works cleanly too
    assert(store.listItems().length > 0, 'in-memory ServerStore seeded demo items')

    console.log('[smoke] ALL 10 E2E CHECKS PASSED')
  } finally {
    store.close()
  }
}

runSmoke().catch((error: unknown) => {
  console.error('[smoke] FAILED:', error)
  process.exitCode = 1
})
