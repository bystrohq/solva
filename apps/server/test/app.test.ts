import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { resetDemoState } from '../src/demo-store.js'

const app = createApp()

beforeEach(() => {
  resetDemoState()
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

describe('endpoints pendientes', () => {
  it('devuelven 501 con código not_implemented', async () => {
    const res = await app.request('/api/scan-room', { method: 'POST' })
    expect(res.status).toBe(501)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('not_implemented')
  })
})
