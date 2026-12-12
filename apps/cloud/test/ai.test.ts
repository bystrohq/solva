import { describe, expect, it } from 'vitest'
import { createCloudApp } from '../src/create-app.js'
import { createCloudAi, type CloudAi } from '../src/ai.js'
import type { PriceComp, RoomItem } from '@solva/shared'
import { makeTestConfig, makeItem } from './helpers/fakes.js'

const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

function makeComp(price: number, title: string): PriceComp {
  return {
    title,
    price,
    currency: 'ARS',
    source: 'web',
    condition: 'used',
    retrievedAt: '2026-12-12T10:00:00.000Z',
  }
}

function makeApp(options: {
  ai?: CloudAi
  overrides?: Record<string, string>
} = {}) {
  const config = makeTestConfig(options.overrides)
  return createCloudApp({
    config,
    authResolver: async () => null,
    ...(options.ai ? { ai: options.ai } : {}),
  })
}

async function readError(res: Response): Promise<{ code: string; message: string }> {
  const body = (await res.json()) as { error: { code: string; message: string } }
  return body.error
}

function evaluateBody(overrides: {
  price?: number
  itemOverrides?: Partial<RoomItem>
} = {}) {
  return {
    item: makeItem(overrides.itemOverrides),
    site: 'MLA',
    size: 'medium',
    ...(overrides.price !== undefined ? { price: overrides.price } : {}),
  }
}

describe('IA cloud pública', () => {
  it('devuelve 503 sin LLM configurado para no inventar muebles demo', async () => {
    const app = makeApp()
    const res = await app.request('/api/ai/scan-room', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageBase64: PNG_1PX, roomId: 'room-test' }),
    })
    expect(res.status).toBe(503)
    expect((await readError(res)).code).toBe('ai_not_configured')
  })

  it('escanea con el detector inyectado y devuelve ítems con bbox normalizado', async () => {
    const ai = createCloudAi(makeTestConfig(), {
      detectObjects: async ({ roomName }) => ({
        objects: [
          {
            name: 'Bolso matero negro',
            description: 'Bolso de cuero ecológico acolchado.',
            condition: 'used',
            bbox: { x: 100, y: 200, w: 400, h: 300 },
          },
        ],
        warnings: roomName === 'Living' ? ['Aviso de prueba'] : [],
      }),
      now: () => new Date('2026-12-12T12:00:00.000Z'),
    })

    const res = await makeApp({ ai }).request('/api/ai/scan-room', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        imageBase64: PNG_1PX,
        roomId: 'room-demo',
        roomName: 'Living',
        imageWidth: 1000,
        imageHeight: 1000,
      }),
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      roomId: string
      capturedAt: string
      items: Array<{ id: string; name: string; bbox: { x: number; w: number } }>
      warnings: string[]
    }
    expect(body.roomId).toBe('room-demo')
    expect(body.capturedAt).toBe('2026-12-12T12:00:00.000Z')
    expect(body.warnings).toEqual(['Aviso de prueba'])
    expect(body.items).toHaveLength(1)
    expect(body.items[0]?.id).toMatch(/^itm-/)
    expect(body.items[0]?.name).toBe('Bolso matero negro')
    expect(body.items[0]?.bbox.x).toBeCloseTo(0.1)
    expect(body.items[0]?.bbox.w).toBeCloseTo(0.4)
  })

  it('tasa con comparables reales usando la mediana como sugerido', async () => {
    const ai = createCloudAi(makeTestConfig(), {
      searchComps: async () => [
        makeComp(120_000, 'Bolso matero usado'),
        makeComp(150_000, 'Bolso matero de cuero usado'),
        makeComp(180_000, 'Bolso matero impecable usado'),
      ],
      now: () => new Date('2026-12-12T12:00:00.000Z'),
    })

    const res = await makeApp({ ai }).request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evaluateBody()),
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestedPrice: number
      source: string
      comparableCount: number
      comps: PriceComp[]
      currency: string
      net: { netPerUnit: number }
    }
    expect(body.source).toBe('web-search')
    expect(body.comparableCount).toBe(3)
    expect(body.suggestedPrice).toBe(150_000)
    expect(body.currency).toBe('ARS')
    expect(body.comps).toHaveLength(3)
    expect(body.net.netPerUnit).toBeGreaterThan(0)
  })

  it('respeta el precio manual como precio de lista sin tocar el sugerido', async () => {
    const ai = createCloudAi(makeTestConfig(), {
      searchComps: async () => [
        makeComp(120_000, 'Bolso matero usado'),
        makeComp(150_000, 'Bolso matero de cuero usado'),
        makeComp(180_000, 'Bolso matero impecable usado'),
      ],
    })

    const res = await makeApp({ ai }).request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evaluateBody({ price: 200_000 })),
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestedPrice: number
      net: { listPrice: number }
    }
    expect(body.suggestedPrice).toBe(150_000)
    expect(body.net.listPrice).toBe(200_000)
  })

  it('degrada a tasación manual cuando no hay comparables y hay precio', async () => {
    const ai = createCloudAi(makeTestConfig(), { searchComps: async () => [] })
    const res = await makeApp({ ai }).request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evaluateBody({ price: 90_000 })),
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as { source: string; suggestedPrice: number }
    expect(body.source).toBe('manual')
    expect(body.suggestedPrice).toBe(90_000)
  })

  it('responde 409 no_comparables sin precio manual y 502 si el buscador falla', async () => {
    const app = makeApp({
      ai: createCloudAi(makeTestConfig(), { searchComps: async () => [] }),
    })
    const empty = await app.request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evaluateBody()),
    })
    expect(empty.status).toBe(409)
    expect((await readError(empty)).code).toBe('no_comparables')

    const failing = makeApp({
      ai: createCloudAi(makeTestConfig(), {
        searchComps: async () => {
          throw new Error('tavily down')
        },
      }),
    })
    const failed = await failing.request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(evaluateBody()),
    })
    expect(failed.status).toBe(502)
    expect((await readError(failed)).code).toBe('search_provider_error')
  })

  it('limita por IP los endpoints que gastan LLM y búsqueda', async () => {
    const ai = createCloudAi(makeTestConfig(), {
      searchComps: async () => [makeComp(100_000, 'Bolso matero usado')],
    })
    const app = makeApp({ ai, overrides: { CLOUD_AI_EVALUATE_LIMIT: '1' } })

    const first = await app.request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' },
      body: JSON.stringify(evaluateBody({ price: 50_000 })),
    })
    expect(first.status).toBe(200)

    const second = await app.request('/api/ai/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' },
      body: JSON.stringify(evaluateBody({ price: 50_000 })),
    })
    expect(second.status).toBe(429)
    expect((await readError(second)).code).toBe('rate_limited')
  })
})
