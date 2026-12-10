/**
 * API de VendeTodo — contrato v1 (docs/CONTRACT.md).
 *
 * Implementado y funcionando sin Mercado Libre: /health, /api/state, /api/events,
 * /api/questions/:id/reply (con filtro anti-ban) y /api/dev/simulate-question.
 * Los endpoints de ML y de tasación devuelven 501 con un TODO: los implementa
 * Orquestador 2 en apps/server/**.
 */
import { Hono } from 'hono'
import type { Context } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { streamSSE } from 'hono/streaming'
import {
  CONTRACT_VERSION,
  SSE_HEARTBEAT_MS,
  SSE_RETRY_MS,
  detectContactLeaks,
} from '@vendetodo/shared'
import type { BuyerQuestion, HealthResponse, MlConnectionStatus } from '@vendetodo/shared'
import { findItem, findQuestion, getSnapshot, addQuestion, updateQuestion } from './demo-store.js'
import { env } from './env.js'
import { publish, subscribe } from './lib/bus.js'

export const startedAt = Date.now()

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 500 | 501

function apiError(c: Context, status: ErrorStatus, code: string, message: string, details?: unknown) {
  return c.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    status,
  )
}

function notImplemented(c: Context, endpoint: string) {
  return apiError(
    c,
    501,
    'not_implemented',
    `${endpoint} todavía no está implementado (Orquestador 2: apps/server/**).`,
  )
}

function mlStatus(): MlConnectionStatus {
  const configured = Boolean(env.ML_CLIENT_ID && env.ML_CLIENT_SECRET)
  return {
    connected: false,
    siteId: env.ML_SITE_ID,
    scopes: [],
    // `expired` = hay app configurada pero no hay token válido guardado.
    tokenHealth: configured ? 'expired' : 'missing',
  }
}

export function createApp() {
  const app = new Hono()

  if (env.NODE_ENV !== 'test') app.use('*', logger())
  app.use(
    '*',
    cors({
      origin: env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN,
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['content-type', 'authorization', 'last-event-id'],
      maxAge: 86_400,
    }),
  )

  // --- Salud ---------------------------------------------------------------
  app.get('/health', (c) => {
    const body: HealthResponse = {
      ok: true,
      service: 'vendetodo-server',
      contract: CONTRACT_VERSION,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      ml: mlStatus(),
      now: new Date().toISOString(),
    }
    return c.json(body)
  })

  // --- Snapshot que dibuja el panel ---------------------------------------
  app.get('/api/state', (c) => c.json(getSnapshot()))

  // --- SSE ----------------------------------------------------------------
  app.get('/api/events', (c) => {
    c.header('cache-control', 'no-cache, no-transform')
    c.header('x-accel-buffering', 'no')

    return streamSSE(c, async (stream) => {
      let unsubscribe: () => void = () => {}

      unsubscribe = subscribe((event) => {
        stream
          .writeSSE({
            id: String(event.id),
            event: event.type,
            data: JSON.stringify(event.data),
          })
          .catch(() => unsubscribe())
      })

      stream.onAbort(() => unsubscribe())

      await stream.writeSSE({
        event: 'hello',
        data: JSON.stringify({
          serverTime: new Date().toISOString(),
          protocol: 1,
          contract: CONTRACT_VERSION,
        }),
        retry: SSE_RETRY_MS,
      })

      await stream.writeSSE({
        event: 'ml:status',
        data: JSON.stringify({ status: mlStatus() }),
      })

      try {
        while (true) {
          await stream.sleep(SSE_HEARTBEAT_MS)
          await stream.writeSSE({ event: 'ping', data: JSON.stringify({ t: Date.now() }) })
        }
      } catch {
        // Cliente desconectado: el stream ya no existe.
      }
    })
  })

  // --- Preguntas ----------------------------------------------------------
  app.post('/api/questions/:id/reply', async (c) => {
    const id = c.req.param('id')
    const question = findQuestion(id)
    if (!question) return apiError(c, 404, 'not_found', `No existe la pregunta ${id}.`)

    const body = (await c.req.json().catch(() => null)) as { answer?: unknown } | null
    const answer = typeof body?.answer === 'string' ? body.answer.trim() : ''
    if (!answer) return apiError(c, 400, 'invalid_body', 'Falta `answer` (string no vacío).')
    if (answer.length > 2000) {
      return apiError(c, 400, 'invalid_body', '`answer` supera los 2000 caracteres.')
    }

    // Regla anti-ban: se aplica antes de tocar la API de ML.
    const leaks = detectContactLeaks(answer)
    if (leaks.length > 0) {
      const blocked = updateQuestion(id, { status: 'blocked', blockReasons: leaks })
      if (blocked) publish('question:answered', { question: blocked })
      return apiError(
        c,
        422,
        'contact_leak',
        'La respuesta incluye datos de contacto: Mercado Libre puede sancionar la cuenta.',
        { reasons: leaks },
      )
    }

    const answered = updateQuestion(id, {
      answer,
      draft: answer,
      status: 'answered',
      answeredAt: new Date().toISOString(),
      blockReasons: [],
    })
    if (!answered) return apiError(c, 404, 'not_found', `No existe la pregunta ${id}.`)

    publish('question:answered', { question: answered })
    return c.json(answered)
  })

  // --- Publicación --------------------------------------------------------
  app.post('/api/items/:id/publish', async (c) => {
    const id = c.req.param('id')
    const item = findItem(id)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${id}.`)
    return notImplemented(c, 'POST /api/items/:id/publish')
  })

  app.post('/api/items/:id/delist', (c) => notImplemented(c, 'POST /api/items/:id/delist'))
  app.post('/api/items/:id/link-ml', (c) => notImplemented(c, 'POST /api/items/:id/link-ml'))
  app.post('/api/items/:id/evaluate', (c) => notImplemented(c, 'POST /api/items/:id/evaluate'))
  app.post('/api/scan-room', (c) => notImplemented(c, 'POST /api/scan-room'))
  app.get('/api/ml/auth', (c) => notImplemented(c, 'GET /api/ml/auth'))
  app.get('/api/ml/callback', (c) => notImplemented(c, 'GET /api/ml/callback'))

  // --- Sólo desarrollo: simular una pregunta entrante ---------------------
  app.post('/api/dev/simulate-question', async (c) => {
    if (env.NODE_ENV === 'production') {
      return apiError(c, 403, 'forbidden', 'Endpoint sólo disponible fuera de producción.')
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      itemId?: unknown
      text?: unknown
      asker?: unknown
    }

    const itemId = typeof body.itemId === 'string' ? body.itemId : 'itm-sillon'
    if (!findItem(itemId)) return apiError(c, 404, 'not_found', `No existe el ítem ${itemId}.`)

    const text =
      typeof body.text === 'string' && body.text.trim()
        ? body.text.trim().slice(0, 2000)
        : '¿Sigue disponible? ¿Aceptás $250.000?'

    const question: BuyerQuestion = {
      id: `q-${Date.now()}`,
      itemId,
      text,
      ...(typeof body.asker === 'string' && body.asker.trim()
        ? { asker: body.asker.trim().slice(0, 80) }
        : { asker: 'Comprador de prueba' }),
      status: 'pending',
      receivedAt: new Date().toISOString(),
      blockReasons: [],
    }

    addQuestion(question)
    publish('question:received', { question })
    return c.json(question, 201)
  })

  app.notFound((c) =>
    c.json({ error: { code: 'not_found', message: `Ruta ${c.req.path} no existe.` } }, 404),
  )

  app.onError((error, c) => {
    if (env.NODE_ENV !== 'test') console.error('[vendetodo] error no manejado:', error)
    return c.json(
      { error: { code: 'internal_error', message: 'Error interno del servidor.' } },
      500,
    )
  })

  return app
}
