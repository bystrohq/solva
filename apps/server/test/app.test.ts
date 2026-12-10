import { beforeEach, describe, expect, it } from 'vitest'
import type { Hono } from 'hono'
import { createApp } from '../src/app.js'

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
    expect(body.service).toBe('vendetodo-server')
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
