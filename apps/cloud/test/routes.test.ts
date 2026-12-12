import { describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { createCloudApp } from '../src/create-app.js'
import { assertCloudEnv } from '../src/env.js'
import { CloudHttpError } from '../src/lib/errors.js'
import { MlApiClient } from '../src/ml/client.js'
import { MAX_SYNC_ITEMS, syncTenant } from '../src/ml/sync.js'
import {
  FakeCloudDataStore,
  FakeMlOAuth,
  TEST_ITEM_1,
  TEST_QUESTION_1,
  TEST_TENANT_A,
  TEST_USER_A,
  jsonResponse,
  makeAuthContext,
  makeItem,
  makeQuestion,
  makeTestConfig,
} from './helpers/fakes.js'

const VALID_KEY = randomBytes(32).toString('base64')

async function readError(res: Response): Promise<{ code: string; message: string; details?: unknown }> {
  const body = (await res.json()) as {
    error: { code: string; message: string; details?: unknown }
  }
  return body.error
}

describe('env validation', () => {
  it('permite arrancar sin secretos para /health y rechaza clave o URLs inválidas', () => {
    expect(() => assertCloudEnv(makeTestConfig())).not.toThrow()
    expect(() =>
      assertCloudEnv(makeTestConfig({ TOKEN_ENCRYPTION_KEY: VALID_KEY })),
    ).not.toThrow()

    expect(() =>
      assertCloudEnv(makeTestConfig({ TOKEN_ENCRYPTION_KEY: 'too-short' })),
    ).toThrow(/32 bytes/)

    expect(() =>
      assertCloudEnv(
        makeTestConfig({
          NODE_ENV: 'production',
          ML_CLIENT_ID: '123',
          ML_CLIENT_SECRET: 'secret',
          TOKEN_ENCRYPTION_KEY: VALID_KEY,
          APP_BASE_URL: 'http://insecure.example.com',
          ML_REDIRECT_URI: 'https://api-solva.vercel.app/api/ml/callback',
        }),
      ),
    ).toThrow(/APP_BASE_URL/)

    expect(() =>
      assertCloudEnv(
        makeTestConfig({
          NODE_ENV: 'production',
          ML_CLIENT_ID: '123',
          ML_CLIENT_SECRET: 'secret',
          TOKEN_ENCRYPTION_KEY: VALID_KEY,
          APP_BASE_URL: 'https://app-solva.vercel.app',
          ML_REDIRECT_URI: 'http://api-solva.vercel.app/api/ml/callback',
        }),
      ),
    ).toThrow(/ML_REDIRECT_URI/)
  })
})

describe('auth, headers, RBAC y manejo de errores', () => {
  it('responde 401 sin token', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      authResolver: async () => null,
    })

    const res = await app.request('/api/items')
    expect(res.status).toBe(401)
    expect((await readError(res)).code).toBe('unauthorized')
  })

  it('rechaza header x-tenant-id inválido con 400 invalid_tenant_id', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      authResolver: async () => auth,
    })

    const res = await app.request('/api/items', {
      headers: {
        authorization: 'Bearer token',
        'x-tenant-id': 'not-a-uuid',
      },
    })
    expect(res.status).toBe(400)
    expect((await readError(res)).code).toBe('invalid_tenant_id')
  })

  it('exige rol owner (403 forbidden para member) en /api/ml/auth, /api/ml/disconnect y PUT /api/policy', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    let currentAuth = makeAuthContext({ role: 'member' })
    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      authResolver: async () => currentAuth,
    })

    const authMemberRes = await app.request('/api/ml/auth?format=json')
    expect(authMemberRes.status).toBe(403)
    expect((await readError(authMemberRes)).code).toBe('forbidden')

    const disconnectMemberRes = await app.request('/api/ml/disconnect', { method: 'POST' })
    expect(disconnectMemberRes.status).toBe(403)
    expect((await readError(disconnectMemberRes)).code).toBe('forbidden')

    const policyPayload = JSON.stringify({ floorPrice: 10_000, targetPrice: 20_000 })
    const policyMemberRes = await app.request('/api/policy', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: policyPayload,
    })
    expect(policyMemberRes.status).toBe(403)
    expect((await readError(policyMemberRes)).code).toBe('forbidden')

    currentAuth = makeAuthContext({ role: 'owner' })

    const authOwnerRes = await app.request('/api/ml/auth?format=json')
    expect(authOwnerRes.status).toBe(200)

    const disconnectOwnerRes = await app.request('/api/ml/disconnect', { method: 'POST' })
    expect(disconnectOwnerRes.status).toBe(200)
    expect(oauth.disconnectedTenants).toEqual([TEST_TENANT_A])

    const policyOwnerRes = await app.request('/api/policy', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: policyPayload,
    })
    expect(policyOwnerRes.status).toBe(200)
  })

  it('permite body vacío en /evaluate y /publish, y rechaza JSON malformado con 400 invalid_json', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedItem(makeItem())

    const fetchFn = async (input: string) => {
      if (input.includes('/category_predictor/predict')) {
        return jsonResponse({ id: 'MLA1234' })
      }
      if (input.endsWith('/items')) {
        return jsonResponse({
          id: 'MLA9000001',
          permalink: 'https://articulo.mercadolibre.com.ar/MLA-9000001',
        })
      }
      if (input.endsWith('/description')) {
        return jsonResponse({ plain_text: 'ok' })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const evalRes = await app.request(`/api/items/${TEST_ITEM_1}/evaluate`, {
      method: 'POST',
    })
    expect(evalRes.status).toBe(200)

    const badJsonRes = await app.request(`/api/items/${TEST_ITEM_1}/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    })
    expect(badJsonRes.status).toBe(400)
    expect((await readError(badJsonRes)).code).toBe('invalid_json')

    const pubRes = await app.request(`/api/items/${TEST_ITEM_1}/publish`, {
      method: 'POST',
    })
    expect(pubRes.status).toBe(200)
    const published = (await pubRes.json()) as { status: string; mlItemId?: string }
    expect(published.status).toBe('published')
    expect(published.mlItemId).toBe('MLA9000001')
  })

  it('mapea ZodError interno a 500 internal_error sin filtrar detalles ni devolver 422', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.onListItems = () => {
      z.object({ id: z.string().uuid() }).parse({ id: 'corrupted-db-row' })
    }

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const app = createCloudApp({
        config: makeTestConfig(),
        store,
        oauth,
        authResolver: async () => auth,
      })

      const res = await app.request('/api/items')
      expect(res.status).toBe(500)
      const err = await readError(res)
      expect(err.code).toBe('internal_error')
      expect(err.details).toBeUndefined()
      expect(errSpy).toHaveBeenCalled()
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe('POST /api/items/:id/publish', () => {
  it('es idempotente si ya está published con mlItemId (0 llamadas a ML)', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedItem(
      makeItem({
        status: 'published',
        mlItemId: 'MLA7777777',
        mlPermalink: 'https://articulo.mercadolibre.com.ar/MLA-7777777',
      }),
    )

    const fetchFn = vi.fn(async () => jsonResponse({}))
    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request(`/api/items/${TEST_ITEM_1}/publish`, { method: 'POST' })
    expect(res.status).toBe(200)
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('evita doble publicación concurrente devolviendo 409 publish_in_progress', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedItem(makeItem())

    let releaseCreate!: () => void
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve
    })
    let createCalls = 0

    const fetchFn = async (input: string) => {
      if (input.includes('/category_predictor/predict')) {
        return jsonResponse({ id: 'MLA1234' })
      }
      if (input.endsWith('/items')) {
        createCalls += 1
        await createGate
        return jsonResponse({
          id: 'MLA9000010',
          permalink: 'https://articulo.mercadolibre.com.ar/MLA-9000010',
        })
      }
      if (input.endsWith('/description')) {
        return jsonResponse({ plain_text: 'ok' })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const p1 = app.request(`/api/items/${TEST_ITEM_1}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ categoryId: 'MLA1234' }),
    })

    // Wait a tick so p1 claims the item and enters createItem.
    await new Promise((resolve) => setTimeout(resolve, 15))

    const p2 = app.request(`/api/items/${TEST_ITEM_1}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ categoryId: 'MLA1234' }),
    })

    const res2 = await p2
    expect(res2.status).toBe(409)
    expect((await readError(res2)).code).toBe('publish_in_progress')

    releaseCreate()
    const res1 = await p1
    expect(res1.status).toBe(200)
    expect(createCalls).toBe(1)
  })

  it('revierte el estado al previo si ML falla al crear el ítem', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedItem(makeItem({ status: 'evaluated' }))

    const fetchFn = async (input: string) => {
      if (input.endsWith('/items')) {
        return jsonResponse({ error: 'internal_error', message: 'ML down' }, 502)
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const app = createCloudApp({
        config: makeTestConfig(),
        store,
        oauth,
        mlClient: new MlApiClient({ fetchFn }),
        authResolver: async () => auth,
      })

      const res = await app.request(`/api/items/${TEST_ITEM_1}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ categoryId: 'MLA1234' }),
      })
      expect(res.status).toBe(502)
      expect(store.items.get(TEST_ITEM_1)?.status).toBe('evaluated')
    } finally {
      errSpy.mockRestore()
    }
  })

  it('envía family_name saneado y reintenta sin title cuando ML rechaza title', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedItem(makeItem({ name: 'Silla gamer $120.000 envio gratis oferta' }))

    const sentPayloads: Array<Record<string, unknown>> = []
    const fetchFn = async (input: string, init?: RequestInit) => {
      if (input.endsWith('/items')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        sentPayloads.push(body)
        if (sentPayloads.length === 1) {
          return jsonResponse(
            {
              error: 'validation_error',
              message: 'body.invalid_fields: title is not allowed when family_name is set',
            },
            400,
          )
        }
        return jsonResponse({
          id: 'MLA9000020',
          permalink: 'https://articulo.mercadolibre.com.ar/MLA-9000020',
        })
      }
      if (input.endsWith('/description')) {
        return jsonResponse({ plain_text: 'ok' })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request(`/api/items/${TEST_ITEM_1}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ categoryId: 'MLA1234' }),
    })
    expect(res.status).toBe(200)
    expect(sentPayloads).toHaveLength(2)
    expect(sentPayloads[0]?.family_name).toBe('Silla gamer')
    expect(sentPayloads[0]?.title).toBe('Silla gamer')
    expect(sentPayloads[1]?.family_name).toBe('Silla gamer')
    expect(sentPayloads[1]?.title).toBeUndefined()
  })

  it('devuelve 500 publish_sync_failed con mlItemId y mlPermalink si falla guardar en DB tras crear en ML', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedItem(makeItem())

    let persistAttempts = 0
    store.onUpdateItem = (_itemId, patch) => {
      if (patch.status === 'published') {
        persistAttempts += 1
        throw new CloudHttpError(500, 'item_update_failed', 'Error de base de datos.')
      }
    }

    const fetchFn = async (input: string) => {
      if (input.endsWith('/items')) {
        return jsonResponse({
          id: 'MLA9000099',
          permalink: 'https://articulo.mercadolibre.com.ar/MLA-9000099',
        })
      }
      if (input.endsWith('/description')) {
        return jsonResponse({ plain_text: 'ok' })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const app = createCloudApp({
        config: makeTestConfig(),
        store,
        oauth,
        mlClient: new MlApiClient({ fetchFn }),
        authResolver: async () => auth,
      })

      const res = await app.request(`/api/items/${TEST_ITEM_1}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ categoryId: 'MLA1234' }),
      })
      expect(res.status).toBe(500)
      expect(persistAttempts).toBe(2)
      const err = await readError(res)
      expect(err.code).toBe('publish_sync_failed')
      expect(err.details).toEqual({
        mlItemId: 'MLA9000099',
        mlPermalink: 'https://articulo.mercadolibre.com.ar/MLA-9000099',
      })
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe('POST /api/questions/:id/reply — anti-ban y reconciliación', () => {
  const evasions = [
    'Escribime por wh\u200Batsapp para coordinar',
    'Mandame un w h a t s a p p ahora',
    'Te paso mi wh4tsapp para arreglar',
    'Mi mail es ventas arroba gmail',
    'Entra a mitienda punto com',
    'Seguime en @usuario para descuento',
    'Te hago mejor precio por privado',
    'Llamame al once 5555 1234',
    'Te paso el numero $1155551234',
  ]

  it.each(evasions)(
    'bloquea evasión anti-ban (%s) con 422 contact_leak y 0 llamadas a ML',
    async (answer) => {
      const store = new FakeCloudDataStore()
      const oauth = new FakeMlOAuth()
      const auth = makeAuthContext()
      store.seedQuestion(makeQuestion())

      const fetchFn = vi.fn(async () => jsonResponse({}))
      const app = createCloudApp({
        config: makeTestConfig(),
        store,
        oauth,
        mlClient: new MlApiClient({ fetchFn }),
        authResolver: async () => auth,
      })

      const res = await app.request(`/api/questions/${TEST_QUESTION_1}/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer }),
      })
      expect(res.status).toBe(422)
      expect((await readError(res)).code).toBe('contact_leak')
      expect(fetchFn).not.toHaveBeenCalled()
      expect(store.questions.get(TEST_QUESTION_1)?.status).toBe('blocked')
    },
  )

  it('permite precios formateados legítimos como $12.500.000', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedQuestion(makeQuestion())

    const fetchFn = vi.fn(async () => jsonResponse({ ok: true }))
    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request(`/api/questions/${TEST_QUESTION_1}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        answer: 'Hola! El valor publicado es $12.500.000 y hacemos envíos a todo el país.',
      }),
    })
    expect(res.status).toBe(200)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(store.questions.get(TEST_QUESTION_1)?.status).toBe('answered')
  })

  it('defensa en profundidad: mlClient.postAnswer bloquea contact_leak sin llamar fetchFn', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}))
    const client = new MlApiClient({ fetchFn })

    await expect(
      client.postAnswer('token', '900001', 'Hablame por wh\u200Batsapp'),
    ).rejects.toMatchObject({
      status: 422,
      code: 'contact_leak',
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('reconcilia 409 already_answered cuando ML indica que la pregunta ya fue respondida', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedQuestion(makeQuestion())

    const fetchFn = async (input: string) => {
      if (input.endsWith('/answers')) {
        return jsonResponse(
          { error: 'question_not_unanswered', message: 'Question already answered' },
          400,
        )
      }
      if (input.endsWith('/questions/900001')) {
        return jsonResponse({
          id: 900001,
          text: 'Hola, esta disponible?',
          status: 'ANSWERED',
          answer: {
            text: 'Respondida desde la app de ML',
            date_created: '2026-12-11T12:05:00.000Z',
          },
        })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request(`/api/questions/${TEST_QUESTION_1}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'Sí, está disponible.' }),
    })
    expect(res.status).toBe(409)
    expect((await readError(res)).code).toBe('already_answered')
    const saved = store.questions.get(TEST_QUESTION_1)
    expect(saved?.status).toBe('answered')
    expect(saved?.answer).toBe('Respondida desde la app de ML')
  })

  it('reconcilia 409 question_expired cuando ML indica CLOSED_UNANSWERED', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedQuestion(makeQuestion())

    const fetchFn = async (input: string) => {
      if (input.endsWith('/answers')) {
        return jsonResponse({ error: 'closed', message: 'Question is closed' }, 409)
      }
      if (input.endsWith('/questions/900001')) {
        return jsonResponse({
          id: 900001,
          text: 'Hola, esta disponible?',
          status: 'CLOSED_UNANSWERED',
          answer: null,
        })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request(`/api/questions/${TEST_QUESTION_1}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answer: 'Sí, está disponible.' }),
    })
    expect(res.status).toBe(409)
    expect((await readError(res)).code).toBe('question_expired')
    expect(store.questions.get(TEST_QUESTION_1)?.status).toBe('expired')
  })

  it('reintenta 1 vez y devuelve 500 reply_sync_failed con mlAnswered: true si falla updateQuestion', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    store.seedQuestion(makeQuestion())

    let dbAttempts = 0
    store.onUpdateQuestion = () => {
      dbAttempts += 1
      throw new CloudHttpError(500, 'question_update_failed', 'Error de base de datos.')
    }

    const fetchFn = vi.fn(async () => jsonResponse({ ok: true }))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const app = createCloudApp({
        config: makeTestConfig(),
        store,
        oauth,
        mlClient: new MlApiClient({ fetchFn }),
        authResolver: async () => auth,
      })

      const res = await app.request(`/api/questions/${TEST_QUESTION_1}/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: 'Sí, hacemos envíos.' }),
      })
      expect(res.status).toBe(500)
      expect(fetchFn).toHaveBeenCalledTimes(1)
      expect(dbAttempts).toBe(2)
      const err = await readError(res)
      expect(err.code).toBe('reply_sync_failed')
      expect(err.details).toEqual({ mlAnswered: true })
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe('sync ML — paginación, concurrencia, reconciliación, partial/errors y 429', () => {
  function seedActiveConnection(store: FakeCloudDataStore, tenantId = TEST_TENANT_A) {
    store.seedConnection({
      id: 'conn-sync',
      tenant_id: tenantId,
      user_id: TEST_USER_A,
      site_id: 'MLA',
      ml_user_id: '123456',
      nickname: 'SOLVA.SYNC',
      access_token_enc: 'v1.a.b.c',
      refresh_token_enc: 'v1.d.e.f',
      expires_at: '2026-12-11T18:00:00.000Z',
      scopes: ['read', 'write'],
      last_sync_at: null,
      updated_at: '2026-12-11T12:00:00.000Z',
    })
  }

  it('pagina en lotes de 50 hasta MAX_SYNC_ITEMS, marca partial si hay más, limita concurrencia y reconcilia sold/preguntas', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    seedActiveConnection(store)

    // Pre-seed a locally edited item and a stale pending question to verify preservation & reconciliation.
    store.seedItem(
      makeItem({
        id: TEST_ITEM_1,
        name: 'Nombre editado local',
        description: 'Descripción editada local',
        mlItemId: 'MLA1000001',
        status: 'published',
      }),
    )
    store.seedQuestion(
      makeQuestion({
        id: TEST_QUESTION_1,
        itemId: TEST_ITEM_1,
        mlQuestionId: 'Q-STALE-1',
        status: 'pending',
      }),
    )

    const offsetsSeen: number[] = []
    let activeQuestionRequests = 0
    let maxConcurrentQuestions = 0

    const totalRemote = MAX_SYNC_ITEMS + 20 // 220 remote items -> capped at 200 -> partial: true
    const fetchFn = async (input: string) => {
      const url = new URL(input)
      if (url.pathname.endsWith('/items/search')) {
        const offset = Number(url.searchParams.get('offset') ?? '0')
        const limit = Number(url.searchParams.get('limit') ?? '50')
        offsetsSeen.push(offset)
        const count = Math.min(limit, Math.max(0, totalRemote - offset))
        const results = Array.from({ length: count }, (_, idx) => `MLA${1000001 + offset + idx}`)
        return jsonResponse({ results, paging: { total: totalRemote, offset, limit } })
      }
      if (url.pathname.startsWith('/items/')) {
        const id = decodeURIComponent(url.pathname.slice('/items/'.length))
        return jsonResponse({
          id,
          title: `Titulo ML ${id}`,
          price: 55_000,
          status: id === 'MLA1000002' ? 'closed' : 'active',
          sold_quantity: id === 'MLA1000002' ? 1 : 0,
          condition: 'used',
          available_quantity: 1,
          permalink: `https://articulo.mercadolibre.com.ar/${id}`,
        })
      }
      if (url.pathname === '/questions/search') {
        activeQuestionRequests += 1
        maxConcurrentQuestions = Math.max(maxConcurrentQuestions, activeQuestionRequests)
        await new Promise((resolve) => setTimeout(resolve, 2))
        activeQuestionRequests -= 1

        const itemId = url.searchParams.get('item_id')
        if (itemId === 'MLA1000001') {
          return jsonResponse({
            questions: [
              {
                id: 'Q-NEW-1',
                text: 'Tenes stock?',
                status: 'UNANSWERED',
                date_created: '2026-12-11T11:00:00.000Z',
              },
            ],
          })
        }
        return jsonResponse({ questions: [] })
      }
      if (url.pathname === '/questions/Q-STALE-1') {
        return jsonResponse({
          id: 'Q-STALE-1',
          text: 'Hola, esta disponible?',
          status: 'CLOSED_UNANSWERED',
          answer: null,
        })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const result = await syncTenant(auth, {
      store,
      oauth,
      client: new MlApiClient({ fetchFn }),
      now: () => Date.parse('2026-12-11T12:00:00.000Z'),
    })

    expect(offsetsSeen).toEqual([0, 50, 100, 150])
    expect(result.items).toBe(MAX_SYNC_ITEMS)
    expect(result.questions).toBe(1)
    expect(result.partial).toBe(true)
    expect(maxConcurrentQuestions).toBeGreaterThan(1)
    expect(maxConcurrentQuestions).toBeLessThanOrEqual(5)

    // Locally edited name/description preserved on sync update.
    const preserved = store.items.get(TEST_ITEM_1)
    expect(preserved?.name).toBe('Nombre editado local')
    expect(preserved?.description).toBe('Descripción editada local')

    // Closed item with sold_quantity > 0 mapped to 'sold'.
    const soldItem = Array.from(store.items.values()).find((i) => i.mlItemId === 'MLA1000002')
    expect(soldItem?.status).toBe('sold')

    // Stale local question reconciled to 'expired'.
    expect(store.questions.get(TEST_QUESTION_1)?.status).toBe('expired')
  })

  it('cuenta errors y marca partial ante fallos parciales por ítem', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    seedActiveConnection(store)

    const fetchFn = async (input: string) => {
      const url = new URL(input)
      if (url.pathname.endsWith('/items/search')) {
        return jsonResponse({ results: ['MLA2000001', 'MLA2000002'], paging: { total: 2 } })
      }
      if (url.pathname === '/items/MLA2000001') {
        return jsonResponse({ id: 'MLA2000001', title: 'Item 1', status: 'active' })
      }
      if (url.pathname === '/items/MLA2000002') {
        return jsonResponse({ id: 'MLA2000002', title: 'Item 2', status: 'active' })
      }
      if (url.pathname === '/questions/search') {
        if (url.searchParams.get('item_id') === 'MLA2000002') {
          return jsonResponse({ error: 'internal_error', message: 'boom' }, 500)
        }
        return jsonResponse({ questions: [] })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request('/api/ml/sync', { method: 'POST' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { items: number; partial?: boolean; errors?: number }
    expect(body.items).toBe(2)
    expect(body.partial).toBe(true)
    expect(body.errors).toBe(1)
  })

  it('propaga 429 ml_rate_limited en vez de tragarlo silenciosamente', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    seedActiveConnection(store)

    const fetchFn = async (input: string) => {
      const url = new URL(input)
      if (url.pathname.endsWith('/items/search')) {
        return jsonResponse({ results: ['MLA3000001'], paging: { total: 1 } })
      }
      if (url.pathname === '/items/MLA3000001') {
        return jsonResponse({ id: 'MLA3000001', title: 'Item 1', status: 'active' })
      }
      if (url.pathname === '/questions/search') {
        return jsonResponse({ error: 'too_many_requests', message: 'rate limit' }, 429)
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const app = createCloudApp({
      config: makeTestConfig(),
      store,
      oauth,
      mlClient: new MlApiClient({ fetchFn }),
      authResolver: async () => auth,
    })

    const res = await app.request('/api/ml/sync', { method: 'POST' })
    expect(res.status).toBe(429)
    expect((await readError(res)).code).toBe('ml_rate_limited')
  })

  it('deduplica sync concurrente en vuelo para el mismo tenant', async () => {
    const store = new FakeCloudDataStore()
    const oauth = new FakeMlOAuth()
    const auth = makeAuthContext()
    seedActiveConnection(store)

    let searchCalls = 0
    const fetchFn = async (input: string) => {
      const url = new URL(input)
      if (url.pathname.endsWith('/items/search')) {
        searchCalls += 1
        await new Promise((resolve) => setTimeout(resolve, 20))
        return jsonResponse({ results: ['MLA4000001'], paging: { total: 1 } })
      }
      if (url.pathname === '/items/MLA4000001') {
        return jsonResponse({ id: 'MLA4000001', title: 'Item 1', status: 'active' })
      }
      if (url.pathname === '/questions/search') {
        return jsonResponse({ questions: [] })
      }
      throw new Error(`unexpected fetch: ${input}`)
    }

    const client = new MlApiClient({ fetchFn })
    const [r1, r2] = await Promise.all([
      syncTenant(auth, { store, oauth, client }),
      syncTenant(auth, { store, oauth, client }),
    ])

    expect(searchCalls).toBe(1)
    expect(r1).toEqual(r2)
  })
})
