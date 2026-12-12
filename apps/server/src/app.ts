/**
 * Solva API — Hono application (contract v1, docs/CONTRACT.md).
 *
 * Wires SQLite persistence (`ServerStore`), Mercado Libre OAuth/Items/Webhooks/Poller,
 * Vision + Sharp real crops, Web-search valuation + FB/WA kit, Negotiation agent,
 * deterministic security guardrails, and SSE real-time events.
 */
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import {
  CONTRACT_VERSION,
  ChannelSchema,
  IdSchema,
  ItemConditionSchema,
  MlItemIdSchema,
  NegotiationToneSchema,
  SSE_HEARTBEAT_MS,
  SSE_RETRY_MS,
} from '@solva/shared'
import type {
  BuyerQuestion,
  HealthResponse,
  MlConnectionStatus,
  NegotiationPolicy,
  RoomItem,
} from '@solva/shared'
import {
  AiHttpError,
  createNegotiationService,
  createValuationService,
  createVisionService,
  isAiHttpError,
  readCropFile,
} from './ai/index.js'
import type {
  ObjectDetectorFn,
  ReplyGeneratorFn,
  SearchCompsFn,
} from './ai/index.js'
import type {
  FetchLike,
  MlIntegrationService,
  NegotiationService,
  ScanRoomService,
  ValuationService,
} from './contracts.js'
import { env, isDevSimulateEnabled, shouldSeedDemo } from './env.js'
import type { Env } from './env.js'
import { publish, subscribe } from './lib/bus.js'
import { renderMlCallbackPage } from './ml/callback-page.js'
import { createMlService, isMlHttpError } from './ml/index.js'
import type { MlServiceBundle } from './ml/index.js'
import { isAllowedOrigin, sanitizeForLog, validateAnswerGuardrails } from './security/index.js'
import { ServerStore } from './store.js'

export const startedAt = Date.now()

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 501 | 502 | 503

function apiError(
  c: Context,
  status: ErrorStatus,
  code: string,
  message: string,
  details?: unknown,
) {
  return c.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    status,
  )
}

const PANEL_URL = 'http://localhost:5173'

/**
 * Browsers navigating to the OAuth callback want an HTML page; the Vercel
 * callback bridge and API clients want JSON. `?format=` wins over `Accept`.
 */
function acceptsHtml(c: Context): boolean {
  const format = c.req.query('format')
  if (format === 'json') return false
  if (format === 'html') return true
  return (c.req.header('accept') ?? '').toLowerCase().includes('text/html')
}

// ---------------------------------------------------------------------------
// Request validation schemas (Zod at every HTTP boundary)
// ---------------------------------------------------------------------------

const ScanRoomBodySchema = z.object({
  roomId: IdSchema.optional(),
  roomName: z.string().trim().min(1).max(120).optional(),
  imageBase64: z.string().min(1),
  mimeType: z.string().min(1).max(64).default('image/jpeg'),
})

const EvaluateBodySchema = z.object({
  price: z.number().positive().optional(),
  costBasis: z.number().nonnegative().optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
  channel: ChannelSchema.optional(),
  condition: ItemConditionSchema.optional(),
  packagingCost: z.number().nonnegative().optional(),
  categoryId: z.string().trim().min(2).max(64).optional(),
  listingTypeId: z.string().trim().min(1).max(40).optional(),
})

const PublishBodySchema = z.object({
  price: z.number().positive().optional(),
  categoryId: z.string().trim().min(2).max(64).optional(),
  pictures: z.array(z.string().max(2048)).max(12).optional(),
  attributes: z
    .array(
      z
        .object({
          id: z.string().min(1).max(64),
          value_name: z.string().min(1).max(200).optional(),
          value_id: z.string().min(1).max(120).optional(),
        })
        .refine((a) => Boolean(a.value_name || a.value_id), {
          message: 'Cada atributo requiere `value_name` o `value_id`.',
        }),
    )
    .max(50)
    .optional(),
  listingTypeId: z.string().trim().min(1).max(40).optional(),
  description: z.string().max(4000).optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
  freeShipping: z.boolean().optional(),
})

const LinkMlBodySchema = z.object({
  mlItemId: MlItemIdSchema,
})

const DelistBodySchema = z.object({
  reason: z.enum(['sold_elsewhere', 'pause', 'sold', 'error']),
})

const ReplyBodySchema = z.object({
  answer: z.string().trim().min(1, 'Falta `answer` (string no vacío).').max(2000),
})

const PostSaleReplyBodySchema = z.object({
  text: z.string().trim().min(1, 'Falta `text` (string no vacío).'),
  toUserId: z.string().trim().min(1).max(64).optional(),
})

const MessagesQuerySchema = z.object({
  packId: IdSchema.optional(),
  itemId: IdSchema.optional(),
})

const WebhookBodySchema = z.object({
  _id: z.string().min(1).max(128),
  resource: z.string().min(1).max(256),
  user_id: z.union([z.number(), z.string()]),
  topic: z.string().min(1).max(64),
  application_id: z.union([z.number(), z.string()]).optional(),
  attempts: z.number().int().nonnegative().optional(),
  sent: z.string().optional(),
  received: z.string().optional(),
})

const SimulateQuestionBodySchema = z.object({
  itemId: IdSchema.optional(),
  text: z.string().trim().min(1).max(2000).optional(),
  asker: z.string().trim().min(1).max(80).optional(),
  negotiate: z.boolean().optional(),
})

const PolicyBodySchema = z
  .object({
    itemId: IdSchema.nullable().optional(),
    floorPrice: z.number().nonnegative(),
    targetPrice: z.number().nonnegative(),
    maxAutoDiscountPct: z.number().min(0).max(80).default(15),
    minMarginPct: z.number().min(0).max(90).default(20),
    autoReply: z.boolean().default(false),
    tone: NegotiationToneSchema.default('friendly'),
    blockedTerms: z.array(z.string().max(40)).max(50).default([]),
  })
  .refine((p) => p.floorPrice <= p.targetPrice, {
    message: 'floorPrice no puede ser mayor que targetPrice',
    path: ['floorPrice'],
  })

export interface CreateAppOptions {
  store?: ServerStore
  config?: Env
  seedDemo?: boolean
  fetchFn?: FetchLike
  detectObjects?: ObjectDetectorFn
  searchFn?: SearchCompsFn
  generateReply?: ReplyGeneratorFn
  mlService?: MlIntegrationService
  visionService?: ScanRoomService
  valuationService?: ValuationService
  negotiationService?: NegotiationService
}

export interface AppRuntime {
  app: Hono
  store: ServerStore
  mlService: MlIntegrationService
  flushWebhooks: () => Promise<void>
  stop: () => void
}

export function createAppRuntime(options: CreateAppOptions = {}): AppRuntime {
  const config = options.config ?? env
  const store =
    options.store ??
    new ServerStore(undefined, {
      seedDemo: options.seedDemo ?? shouldSeedDemo(config),
    })

  const isMlConfigured = Boolean(config.ML_CLIENT_ID && config.ML_CLIENT_SECRET)

  const getMlStatus = (): MlConnectionStatus =>
    store.getMlConnectionStatus({
      siteId: config.ML_SITE_ID,
      isConfigured: isMlConfigured,
    })

  const negotiationService: NegotiationService =
    options.negotiationService ??
    createNegotiationService({
      config,
      checkGuardrails: validateAnswerGuardrails,
      ...(options.generateReply ? { generateReply: options.generateReply } : {}),
    })

  // Late-bound reference so incoming ML questions can trigger auto-reply via ML client
  let mlServiceRef: MlIntegrationService | null = options.mlService ?? null
  const inFlightNegotiations = new Set<string>()
  const pendingWebhookTasks = new Set<Promise<void>>()

  const processQuestionNegotiation = async (
    item: RoomItem,
    question: BuyerQuestion,
  ): Promise<BuyerQuestion> => {
    const current = store.findQuestion(question.id) ?? question
    if (current.status === 'answered' || inFlightNegotiations.has(question.id)) {
      return current
    }

    inFlightNegotiations.add(question.id)
    try {
      const policy = store.getPolicyForItem(item.id)
      const result = await negotiationService.negotiateQuestion(item, current, policy)
      const guardrail = validateAnswerGuardrails({
        answer: result.draft,
        policy,
        ...(result.proposedAmount !== undefined ? { proposedAmount: result.proposedAmount } : {}),
      })

      if (!guardrail.allowed) {
        const blocked =
          store.updateQuestion(question.id, {
            draft: result.draft,
            status: 'blocked',
            blockReasons: guardrail.contactLeaks,
          }) ?? current
        publish('question:answered', { question: blocked })
        return blocked
      }

      const latest = store.findQuestion(question.id)
      if (latest?.status === 'answered') {
        return latest
      }

      if (result.shouldAutoSend) {
        if (current.mlQuestionId && mlServiceRef && mlServiceRef.isConnected()) {
          try {
            await mlServiceRef.answerMlQuestion(current.mlQuestionId, result.draft)
          } catch (err) {
            const safeErr = sanitizeForLog(err)
            if (config.NODE_ENV !== 'test') {
              console.error('[solva] fallo al auto-responder en ML:', safeErr)
            }
            const drafted =
              store.updateQuestion(question.id, {
                draft: result.draft,
                status: 'drafted',
                blockReasons: [],
              }) ?? current
            publish('question:received', { question: drafted })
            return drafted
          }
        }
        const answered =
          store.updateQuestion(question.id, {
            draft: result.draft,
            answer: result.draft,
            status: 'answered',
            answeredAt: new Date().toISOString(),
            blockReasons: [],
          }) ?? current
        publish('question:answered', { question: answered })
        return answered
      }

      const drafted =
        store.updateQuestion(question.id, {
          draft: result.draft,
          status: 'drafted',
          blockReasons: [],
        }) ?? current
      publish('question:received', { question: drafted })
      return drafted
    } finally {
      inFlightNegotiations.delete(question.id)
    }
  }

  const mlService: MlIntegrationService =
    options.mlService ??
    (createMlService({
      store,
      config,
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
      resolveLocalImage: async (imageUrl: string) => {
        const marker = '/api/crops/'
        const idx = imageUrl.indexOf(marker)
        if (idx === -1) return null
        const filename = imageUrl.slice(idx + marker.length)
        const crop = await readCropFile(config.CROPS_DIR, filename)
        return crop?.buffer ?? null
      },
      onNewQuestion: async (item, question) => {
        await processQuestionNegotiation(item, question)
      },
    }) as MlServiceBundle)

  mlServiceRef = mlService

  const visionService: ScanRoomService =
    options.visionService ??
    createVisionService({
      store,
      config,
      ...(options.detectObjects ? { detectObjects: options.detectObjects } : {}),
    })

  const valuationService: ValuationService =
    options.valuationService ??
    createValuationService({
      store,
      config,
      ...(options.searchFn ? { searchFn: options.searchFn } : {}),
      ...(mlService.getRealFeeQuote
        ? { mlFeeQuoteProvider: (req) => mlService.getRealFeeQuote!(req) }
        : {}),
    })

  const app = new Hono()

  if (config.NODE_ENV !== 'test') app.use('*', logger())

  // Chrome/Edge preflight public HTTPS -> http://localhost requests under
  // Private Network Access. The Vercel callback bridge needs that fetch to
  // reach the local server, so acknowledge the opt-in explicitly.
  app.use('*', async (c, next) => {
    await next()
    if (c.req.header('access-control-request-private-network') === 'true') {
      c.header('access-control-allow-private-network', 'true')
    }
  })

  app.use(
    '*',
    cors({
      origin: (origin) => isAllowedOrigin(origin, config.CORS_ORIGIN) ?? '',
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['content-type', 'authorization', 'last-event-id'],
      maxAge: 86_400,
    }),
  )

  // --- Health --------------------------------------------------------------
  app.get('/health', (c) => {
    const body: HealthResponse = {
      ok: true,
      service: 'solva-server',
      contract: CONTRACT_VERSION,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      ml: getMlStatus(),
      now: new Date().toISOString(),
    }
    return c.json(body)
  })

  // --- Panel snapshot ------------------------------------------------------
  app.get('/api/state', (c) => {
    c.header('cache-control', 'no-store')
    return c.json(
      store.getSnapshot({
        siteId: config.ML_SITE_ID,
        isConfigured: isMlConfigured,
      }),
    )
  })

  // --- SSE stream ----------------------------------------------------------
  app.get('/api/events', (c) => {
    c.header('cache-control', 'no-cache, no-transform')
    c.header('x-accel-buffering', 'no')

    return streamSSE(c, async (stream) => {
      let closed = false
      let unsubscribe: () => void = () => {}

      unsubscribe = subscribe((event) => {
        if (closed || stream.aborted) {
          unsubscribe()
          return
        }
        stream
          .writeSSE({
            id: String(event.id),
            event: event.type,
            data: JSON.stringify(event.data),
          })
          .catch(() => {
            closed = true
            unsubscribe()
          })
      })

      stream.onAbort(() => {
        closed = true
        unsubscribe()
      })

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
        data: JSON.stringify({ status: getMlStatus() }),
      })

      try {
        while (!closed && !stream.aborted) {
          await stream.sleep(SSE_HEARTBEAT_MS)
          if (closed || stream.aborted) break
          await stream.writeSSE({ event: 'ping', data: JSON.stringify({ t: Date.now() }) })
        }
      } catch {
        // Client disconnected cleanly.
      } finally {
        closed = true
        unsubscribe()
      }
    })
  })

  // --- Real Sharp cropped images -------------------------------------------
  app.get('/api/crops/:filename', async (c) => {
    const filename = c.req.param('filename')
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return apiError(c, 400, 'invalid_filename', 'Nombre de archivo inválido.')
    }
    const file = await readCropFile(config.CROPS_DIR, filename)
    if (!file) {
      return apiError(c, 404, 'not_found', `No existe el recorte ${filename}.`)
    }
    return new Response(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'content-type': file.contentType,
        'cache-control': 'public, max-age=86400',
        'x-content-type-options': 'nosniff',
      },
    })
  })

  // --- Vision room scan ----------------------------------------------------
  app.post('/api/scan-room', async (c) => {
    const raw = await c.req.json().catch(() => null)
    const parsed = ScanRoomBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_image', 'Body inválido para escanear habitación.', {
        issues: parsed.error.issues,
      })
    }

    const result = await visionService.scanRoom(parsed.data)
    return c.json(result, 201)
  })

  // --- Item valuation (web comps + net breakdown + FB/WA kit) --------------
  app.post('/api/items/:id/evaluate', async (c) => {
    const id = c.req.param('id')
    const item = store.findItem(id)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${id}.`)

    const raw = await c.req.json().catch(() => ({}))
    const parsed = EvaluateBodySchema.safeParse(raw ?? {})
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_body', 'Parámetros de tasación inválidos.', {
        issues: parsed.error.issues,
      })
    }

    const evaluation = await valuationService.evaluateItem(item, parsed.data)
    return c.json(evaluation, 200)
  })

  // --- Mercado Libre OAuth 2.0 + PKCE --------------------------------------
  app.get('/api/ml/auth', (c) => {
    const { url } = mlService.buildAuthorizationUrl()
    return c.redirect(url, 302)
  })

  app.get('/api/ml/callback', async (c) => {
    const wantsHtml = acceptsHtml(c)
    const code = c.req.query('code') ?? ''
    const state = c.req.query('state') ?? ''
    const mlError = c.req.query('error') ?? ''
    const mlErrorDescription = c.req.query('error_description') ?? ''

    c.header('cache-control', 'no-store')
    c.header(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    )

    if (mlError) {
      const message =
        mlError === 'access_denied'
          ? 'Cancelaste la autorización en Mercado Libre. Podés intentarlo de nuevo cuando quieras.'
          : 'Mercado Libre devolvió un error al autorizar la conexión.'
      if (!wantsHtml) {
        return apiError(c, 400, 'ml_oauth_error', message, {
          error: mlError,
          ...(mlErrorDescription ? { description: mlErrorDescription.slice(0, 300) } : {}),
        })
      }
      return c.html(
        renderMlCallbackPage({
          status: 'error',
          title: 'Mercado Libre no autorizó la conexión',
          message,
          ...(mlErrorDescription
            ? { detail: mlErrorDescription.slice(0, 300) }
            : {}),
          panelUrl: PANEL_URL,
          retryUrl: '/api/ml/auth',
        }),
        400,
      )
    }

    if (!code || !state) {
      if (!wantsHtml) {
        return apiError(c, 400, 'invalid_state', 'Faltan parámetros OAuth `code` o `state`.')
      }
      return c.html(
        renderMlCallbackPage({
          status: 'error',
          title: 'Falta el código de Mercado Libre',
          message:
            'Abrí esta página desde el botón «Conectar Mercado Libre» de Solva, no directamente.',
          panelUrl: PANEL_URL,
          retryUrl: '/api/ml/auth',
        }),
        400,
      )
    }

    try {
      const result = await mlService.handleOAuthCallback(code, state)
      if (!wantsHtml) return c.json(result, 200)
      return c.html(
        renderMlCallbackPage({
          status: 'ok',
          title: '¡Mercado Libre conectado!',
          message: 'Ya podés volver a Solva y publicar.',
          ...(result.nickname ? { detail: `Cuenta: ${result.nickname}` } : {}),
          panelUrl: PANEL_URL,
        }),
        200,
      )
    } catch (err) {
      if (!wantsHtml) throw err
      const status = isMlHttpError(err) ? err.status : 500
      const message = isMlHttpError(err)
        ? err.message
        : 'Ocurrió un error inesperado al conectar Mercado Libre.'
      return c.html(
        renderMlCallbackPage({
          status: 'error',
          title: 'No se pudo conectar Mercado Libre',
          message,
          panelUrl: PANEL_URL,
          retryUrl: '/api/ml/auth',
        }),
        status,
      )
    }
  })

  // --- Publish / Link / Delist ---------------------------------------------
  app.post('/api/items/:id/publish', async (c) => {
    const id = c.req.param('id')
    const item = store.findItem(id)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${id}.`)

    const raw = await c.req.json().catch(() => ({}))
    const parsed = PublishBodySchema.safeParse(raw ?? {})
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_body', 'Body inválido para publicar en Mercado Libre.', {
        issues: parsed.error.issues,
      })
    }

    const published = await mlService.publishItem(id, parsed.data)
    return c.json(published, 200)
  })

  app.post('/api/items/:id/link-ml', async (c) => {
    const id = c.req.param('id')
    const item = store.findItem(id)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${id}.`)

    const raw = await c.req.json().catch(() => null)
    const parsed = LinkMlBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_body', 'Falta `mlItemId` con formato MLA1234567890.', {
        issues: parsed.error.issues,
      })
    }

    const linked = await mlService.linkMlItem(id, parsed.data)
    return c.json(linked, 200)
  })

  app.post('/api/items/:id/delist', async (c) => {
    const id = c.req.param('id')
    const item = store.findItem(id)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${id}.`)

    const raw = await c.req.json().catch(() => null)
    const parsed = DelistBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(
        c,
        400,
        'invalid_body',
        'Falta `reason` válido (`sold_elsewhere` | `pause` | `sold` | `error`).',
        { issues: parsed.error.issues },
      )
    }

    const delisted = await mlService.delistItem(id, parsed.data)
    return c.json(delisted, 200)
  })

  // --- Mercado Libre Webhook (questions, orders_v2) ------------------------
  app.post('/api/ml/webhook', async (c) => {
    const raw = await c.req.json().catch(() => null)
    const parsed = WebhookBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_webhook', 'Payload de webhook de Mercado Libre inválido.', {
        issues: parsed.error.issues,
      })
    }

    const payload = parsed.data
    const duplicate = mlService.isWebhookDuplicate
      ? mlService.isWebhookDuplicate(payload._id)
      : store.hasWebhookEvent(payload._id)

    if (duplicate) {
      return c.json({ ok: true, accepted: true, duplicate: true }, 200)
    }

    let processingPromise: Promise<unknown>
    try {
      processingPromise = mlService.handleWebhook(payload)
    } catch (err) {
      processingPromise = Promise.reject(err)
    }

    const task = processingPromise
      .then(() => undefined)
      .catch((err) => {
        if (config.NODE_ENV !== 'test') {
          console.error(
            '[solva] error al procesar webhook de ML:',
            sanitizeForLog({
              eventId: payload._id,
              topic: payload.topic,
              error:
                err instanceof Error ? { name: err.name, message: err.message } : String(err),
            }),
          )
        }
      })
      .finally(() => {
        pendingWebhookTasks.delete(task)
      })
    pendingWebhookTasks.add(task)

    return c.json({ ok: true, accepted: true, duplicate: false }, 200)
  })

  // --- Negotiation Policy --------------------------------------------------
  const handleUpsertPolicy = async (c: Context) => {
    const raw = await c.req.json().catch(() => null)
    const parsed = PolicyBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_policy', 'Política de negociación inválida.', {
        issues: parsed.error.issues,
      })
    }

    const policy: NegotiationPolicy = {
      itemId: parsed.data.itemId ?? null,
      floorPrice: parsed.data.floorPrice,
      targetPrice: parsed.data.targetPrice,
      maxAutoDiscountPct: parsed.data.maxAutoDiscountPct,
      minMarginPct: parsed.data.minMarginPct,
      autoReply: parsed.data.autoReply,
      tone: parsed.data.tone,
      blockedTerms: parsed.data.blockedTerms,
      updatedAt: new Date().toISOString(),
    }
    store.savePolicy(policy)
    return c.json(policy, 200)
  }

  app.put('/api/policy', handleUpsertPolicy)
  app.post('/api/policy', handleUpsertPolicy)

  // --- Questions: Negotiate & Reply (with deterministic guardrails) --------
  app.post('/api/questions/:id/negotiate', async (c) => {
    const id = c.req.param('id')
    const question = store.findQuestion(id)
    if (!question) return apiError(c, 404, 'not_found', `No existe la pregunta ${id}.`)

    const item = store.findItem(question.itemId)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${question.itemId}.`)

    const updated = await processQuestionNegotiation(item, question)
    return c.json(updated, 200)
  })

  app.post('/api/questions/:id/reply', async (c) => {
    const id = c.req.param('id')
    const question = store.findQuestion(id)
    if (!question) return apiError(c, 404, 'not_found', `No existe la pregunta ${id}.`)

    if (question.status === 'answered') {
      return apiError(c, 409, 'already_answered', 'La pregunta ya fue respondida.')
    }

    const raw = await c.req.json().catch(() => null)
    const parsed = ReplyBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(
        c,
        400,
        'invalid_body',
        parsed.error.issues[0]?.message ?? 'Falta `answer` (string no vacío, máx. 2000 caracteres).',
      )
    }

    const answer = parsed.data.answer
    const policy = store.getPolicyForItem(question.itemId)

    // Deterministic guardrails run ALWAYS before touching ML API.
    const check = validateAnswerGuardrails({ answer, policy })
    if (!check.allowed) {
      const hasContactLeak = check.contactLeaks.length > 0
      const blocked = store.updateQuestion(id, {
        status: 'blocked',
        blockReasons: check.contactLeaks,
      })
      if (blocked) publish('question:answered', { question: blocked })

      if (hasContactLeak) {
        return apiError(
          c,
          422,
          'contact_leak',
          'La respuesta incluye datos de contacto: Mercado Libre puede sancionar la cuenta.',
          { reasons: check.contactLeaks, violations: check.violations },
        )
      }

      return apiError(
        c,
        422,
        'guardrail_blocked',
        'La respuesta fue bloqueada por las reglas de seguridad o precio mínimo.',
        { reasons: check.reasons, violations: check.violations },
      )
    }

    if (question.mlQuestionId && mlService.isConnected()) {
      await mlService.answerMlQuestion(question.mlQuestionId, answer)
    }

    const answered = store.updateQuestion(id, {
      answer,
      draft: answer,
      status: 'answered',
      answeredAt: new Date().toISOString(),
      blockReasons: [],
    })
    if (!answered) return apiError(c, 404, 'not_found', `No existe la pregunta ${id}.`)

    publish('question:answered', { question: answered })
    return c.json(answered, 200)
  })

  // --- Post-sale messaging (tag=post_sale, 350-char + anti-ban) ------------
  app.get('/api/messages', (c) => {
    const rawPackId = c.req.query('packId')
    const rawItemId = c.req.query('itemId')
    const parsed = MessagesQuerySchema.safeParse({
      ...(rawPackId ? { packId: rawPackId } : {}),
      ...(rawItemId ? { itemId: rawItemId } : {}),
    })
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_query', 'Parámetros de consulta inválidos para mensajes.', {
        issues: parsed.error.issues,
      })
    }

    c.header('cache-control', 'no-store')
    const filter = {
      ...(parsed.data.packId ? { packId: parsed.data.packId } : {}),
      ...(parsed.data.itemId ? { itemId: parsed.data.itemId } : {}),
    }
    const threads = store.listPostSaleThreads(filter)
    const messages = store.listPostSaleMessages(filter)
    return c.json({ threads, messages }, 200)
  })

  app.get('/api/messages/:packId', async (c) => {
    const parsedPackId = IdSchema.safeParse(c.req.param('packId'))
    if (!parsedPackId.success) {
      return apiError(c, 400, 'invalid_id', 'El parámetro `packId` tiene formato inválido.', {
        issues: parsedPackId.error.issues,
      })
    }

    c.header('cache-control', 'no-store')
    const thread = await mlService.fetchPackMessages(parsedPackId.data)
    return c.json(thread, 200)
  })

  app.post('/api/messages/:packId/reply', async (c) => {
    const parsedPackId = IdSchema.safeParse(c.req.param('packId'))
    if (!parsedPackId.success) {
      return apiError(c, 400, 'invalid_id', 'El parámetro `packId` tiene formato inválido.', {
        issues: parsedPackId.error.issues,
      })
    }

    const raw = await c.req.json().catch(() => null)
    const parsed = PostSaleReplyBodySchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(
        c,
        400,
        'invalid_body',
        parsed.error.issues[0]?.message ?? 'Falta `text` (string no vacío).',
        { issues: parsed.error.issues },
      )
    }

    const message = await mlService.sendPackMessage(
      parsedPackId.data,
      parsed.data.text,
      parsed.data.toUserId ? { toUserId: parsed.data.toUserId } : undefined,
    )
    return c.json(message, 200)
  })

  // --- Read-only product reviews (`GET /reviews/item/{ITEM_ID}`) -----------
  app.get('/api/items/:id/reviews', async (c) => {
    const parsedId = IdSchema.safeParse(c.req.param('id'))
    if (!parsedId.success) {
      return apiError(c, 400, 'invalid_id', 'El parámetro `id` del ítem tiene formato inválido.', {
        issues: parsedId.error.issues,
      })
    }

    const refreshParam = c.req.query('refresh')
    const refresh = refreshParam === 'true' || refreshParam === '1'

    c.header('cache-control', 'no-store')
    const reviews = await mlService.getItemReviews(parsedId.data, { refresh })
    return c.json(reviews, 200)
  })

  // --- Dev/Test only: simulate incoming buyer question ---------------------
  app.post('/api/dev/simulate-question', async (c) => {
    if (!isDevSimulateEnabled(config)) {
      return apiError(c, 403, 'forbidden', 'Endpoint sólo disponible fuera de producción.')
    }

    const raw = await c.req.json().catch(() => ({}))
    const parsed = SimulateQuestionBodySchema.safeParse(raw ?? {})
    if (!parsed.success) {
      return apiError(c, 400, 'invalid_body', 'Body inválido para simular pregunta.', {
        issues: parsed.error.issues,
      })
    }

    const itemId = parsed.data.itemId ?? store.listItems()[0]?.id ?? 'itm-sillon'
    const item = store.findItem(itemId)
    if (!item) return apiError(c, 404, 'not_found', `No existe el ítem ${itemId}.`)

    const question: BuyerQuestion = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemId,
      text: parsed.data.text ?? '¿Sigue disponible? ¿Aceptás $250.000?',
      asker: parsed.data.asker ?? 'Comprador de prueba',
      status: 'pending',
      receivedAt: new Date().toISOString(),
      blockReasons: [],
    }

    store.upsertQuestion(question)
    publish('question:received', { question })

    if (parsed.data.negotiate) {
      const negotiated = await processQuestionNegotiation(item, question)
      return c.json(negotiated, 201)
    }

    return c.json(question, 201)
  })

  // ---------------------------------------------------------------------------
  // Phone-to-desktop photo handoff (ephemeral, unauthenticated by random token)
  // ---------------------------------------------------------------------------
  const HANDOFF_TTL_MS = 10 * 60 * 1000
  const handoffs = new Map<
    string,
    { expiresAt: number; imageBase64?: string; mimeType?: string }
  >()
  const pruneHandoffs = () => {
    const t = Date.now()
    for (const [k, v] of handoffs) {
      if (v.expiresAt <= t) handoffs.delete(k)
    }
    while (handoffs.size > 200) {
      const oldest = handoffs.keys().next().value
      if (!oldest) break
      handoffs.delete(oldest)
    }
  }
  const HandoffPhotoSchema = z.object({
    imageBase64: z.string().min(1).max(12_000_000),
    mimeType: z.string().min(1).max(64).default('image/jpeg'),
  })

  app.post('/api/handoff', (c) => {
    pruneHandoffs()
    const token = randomUUID()
    const expiresAt = Date.now() + HANDOFF_TTL_MS
    handoffs.set(token, { expiresAt })
    return c.json({ token, expiresAt: new Date(expiresAt).toISOString() }, 201)
  })

  app.post('/api/handoff/:token', async (c) => {
    pruneHandoffs()
    const token = c.req.param('token')
    const session = handoffs.get(token)
    if (!session || session.expiresAt <= Date.now()) {
      handoffs.delete(token)
      return apiError(c, 404, 'handoff_expired', 'El código QR venció. Generá uno nuevo en la compu.')
    }
    const raw = await c.req.json().catch(() => null)
    const parsed = HandoffPhotoSchema.safeParse(raw)
    if (!parsed.success) {
      return apiError(c, 422, 'invalid_body', 'La foto enviada no es válida.')
    }
    session.imageBase64 = parsed.data.imageBase64
    session.mimeType = parsed.data.mimeType
    return c.json({ ok: true })
  })

  app.get('/api/handoff/:token', (c) => {
    pruneHandoffs()
    const token = c.req.param('token')
    const session = handoffs.get(token)
    if (!session || session.expiresAt <= Date.now()) {
      handoffs.delete(token)
      return apiError(c, 404, 'handoff_expired', 'El código QR venció.')
    }
    if (!session.imageBase64) {
      return c.json({ status: 'waiting' as const })
    }
    const payload = {
      status: 'ready' as const,
      imageBase64: session.imageBase64,
      mimeType: session.mimeType ?? 'image/jpeg',
    }
    handoffs.delete(token)
    return c.json(payload)
  })

  app.notFound((c) =>
    c.json({ error: { code: 'not_found', message: `Ruta ${c.req.path} no existe.` } }, 404),
  )

  app.onError((error, c) => {
    if (isMlHttpError(error)) {
      if (error.retryAfterSec !== undefined) {
        c.header('retry-after', String(error.retryAfterSec))
      }
      return apiError(c, error.status, error.code, error.message, error.details)
    }
    if (isAiHttpError(error) || error instanceof AiHttpError) {
      return apiError(c, error.status, error.code, error.message, error.details)
    }
    if (config.NODE_ENV !== 'test') {
      console.error('[solva] error no manejado:', sanitizeForLog(error))
    }
    return c.json(
      { error: { code: 'internal_error', message: 'Error interno del servidor.' } },
      500,
    )
  })

  return {
    app,
    store,
    mlService,
    flushWebhooks: async () => {
      while (pendingWebhookTasks.size > 0) {
        await Promise.allSettled([...pendingWebhookTasks])
      }
    },
    stop: () => {
      mlService.stopPolling()
    },
  }
}

export function createApp(options: CreateAppOptions = {}): Hono {
  return createAppRuntime(options).app
}
