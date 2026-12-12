import { beforeEach, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import { createApp, createAppRuntime } from '../src/app.js'
import { isDevSimulateEnabled, parseEnv, shouldSeedDemo } from '../src/env.js'

let app: Hono

beforeEach(() => {
  app = createApp({ seedDemo: true })
})

describe('GET /health', () => {
  it('responde el contrato v1', async () => {
    const res = await app.request('/health')
    expect(res.status).toBe(200)

    const body = (await res.json()) as {
      ok: boolean
      service: string
      contract: string
      ml: { siteId: string }
    }
    expect(body.ok).toBe(true)
    expect(body.service).toBe('solva-server')
    expect(body.contract).toBe('1.0.0')
    expect(body.ml.siteId).toBe('MLA')
  })
})

describe('GET /api/state', () => {
  it('devuelve el snapshot con ítems y preguntas', async () => {
    const res = await app.request('/api/state')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')

    const state = (await res.json()) as { items: unknown[]; questions: unknown[]; roomId: string }
    expect(state.roomId).toBe('room-living')
    expect(state.items.length).toBeGreaterThan(0)
    expect(state.questions.length).toBeGreaterThan(0)
  })
})

describe('POST /api/questions/:id/reply', () => {
  it('responde 404 si la pregunta no existe', async () => {
    const res = await app.request('/api/questions/nope/reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'Hola' }),
    })
    expect(res.status).toBe(404)
  })

  it('bloquea datos de contacto antes de llamar a ML', async () => {
    const res = await app.request('/api/questions/q-1/reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'Te paso mi número 11 5555 1234 y me escribís' }),
    })
    expect(res.status).toBe(422)

    const body = (await res.json()) as { error: { code: string; details?: { reasons: string[] } } }
    expect(body.error.code).toBe('contact_leak')
    expect(body.error.details?.reasons).toContain('phone')
  })

  it('bloquea ofertas por debajo de floorPrice (prompt injection defense)', async () => {
    const res = await app.request('/api/questions/q-1/reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'Dale, acepto $50.000 por el sillón!' }),
    })
    expect(res.status).toBe(422)

    const body = (await res.json()) as { error: { code: string; details?: { violations: string[] } } }
    expect(body.error.code).toBe('guardrail_blocked')
    expect(body.error.details?.violations).toContain('below_floor_price')
  })

  it('acepta una respuesta limpia y la marca answered', async () => {
    const res = await app.request('/api/questions/q-1/reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'Sí, hacemos envío a Córdoba. Llega en 3 días hábiles.' }),
    })
    expect(res.status).toBe(200)

    const question = (await res.json()) as { status: string; answer: string }
    expect(question.status).toBe('answered')
    expect(question.answer).toContain('Córdoba')
  })

  it('rechaza un body sin answer', async () => {
    const res = await app.request('/api/questions/q-1/reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(res.status).toBe(400)
  })
})

describe('POST /api/dev/simulate-question', () => {
  it('crea una pregunta pendiente', async () => {
    const res = await app.request('/api/dev/simulate-question', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemId: 'itm-sillon', text: '¿Aceptás $250.000?' }),
    })
    expect(res.status).toBe(201)

    const question = (await res.json()) as { text: string; status: string }
    expect(question.status).toBe('pending')
    expect(question.text).toContain('250.000')
  })
})

describe('validación de endpoints implementados', () => {
  it('POST /api/scan-room rechaza body vacío con 400 invalid_image', async () => {
    const res = await app.request('/api/scan-room', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_image')
  })
})

describe('env flags: SEED_DEMO y ALLOW_DEV_SIMULATE', () => {
  it('parsea booleanos explícitos y defaults por NODE_ENV', () => {
    const devDefault = parseEnv({ NODE_ENV: 'development' })
    expect(shouldSeedDemo(devDefault)).toBe(true)
    expect(isDevSimulateEnabled(devDefault)).toBe(true)

    const prodDefault = parseEnv({ NODE_ENV: 'production' })
    expect(shouldSeedDemo(prodDefault)).toBe(false)
    expect(isDevSimulateEnabled(prodDefault)).toBe(false)

    const prodOptIn = parseEnv({
      NODE_ENV: 'production',
      SEED_DEMO: 'true',
      ALLOW_DEV_SIMULATE: '1',
    })
    expect(shouldSeedDemo(prodOptIn)).toBe(true)
    expect(isDevSimulateEnabled(prodOptIn)).toBe(true)

    const devOptOut = parseEnv({
      NODE_ENV: 'development',
      SEED_DEMO: 'false',
      ALLOW_DEV_SIMULATE: '0',
    })
    expect(shouldSeedDemo(devOptOut)).toBe(false)
    expect(isDevSimulateEnabled(devOptOut)).toBe(false)
  })

  it('SEED_DEMO=false arranca vacío sin ítems ni preguntas', async () => {
    const config = parseEnv({ NODE_ENV: 'test', SEED_DEMO: 'false' })
    const runtime = createAppRuntime({ config })
    try {
      const res = await runtime.app.request('/api/state')
      expect(res.status).toBe(200)
      const state = (await res.json()) as { items: unknown[]; questions: unknown[] }
      expect(state.items).toEqual([])
      expect(state.questions).toEqual([])
    } finally {
      runtime.stop()
      runtime.store.close()
    }
  })

  it('NODE_ENV=production bloquea /api/dev/simulate-question (403) por defecto y lo habilita con ALLOW_DEV_SIMULATE=true', async () => {
    const prodBlocked = createAppRuntime({
      config: parseEnv({ NODE_ENV: 'production' }),
      seedDemo: true,
    })
    try {
      const blockedRes = await prodBlocked.app.request('/api/dev/simulate-question', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId: 'itm-sillon', text: '¿Disponible?' }),
      })
      expect(blockedRes.status).toBe(403)
    } finally {
      prodBlocked.stop()
      prodBlocked.store.close()
    }

    const prodEnabled = createAppRuntime({
      config: parseEnv({ NODE_ENV: 'production', ALLOW_DEV_SIMULATE: 'true', SEED_DEMO: 'true' }),
    })
    try {
      const okRes = await prodEnabled.app.request('/api/dev/simulate-question', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId: 'itm-sillon', text: '¿Disponible?' }),
      })
      expect(okRes.status).toBe(201)
    } finally {
      prodEnabled.stop()
      prodEnabled.store.close()
    }
  })
})
