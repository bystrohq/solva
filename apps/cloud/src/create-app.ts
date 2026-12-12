/**
 * API cloud multi-tenant (Hono).
 *
 * Auth: Supabase JWT. Datos: Postgres con RLS. Tokens ML: service role +
 * AES-256-GCM. El contrato HTTP es aditivo sobre v1: los endpoints de lectura
 * devuelven los mismos tipos de `@solva/shared` que el server local.
 */
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import {
  CloudAuthUrlSchema,
  CloudEventTicketSchema,
  CloudItemsResponseSchema,
  CloudItemCreateSchema,
  CloudItemPatchSchema,
  CloudPolicyInputSchema,
  CloudPublishInputSchema,
  CloudQuestionsResponseSchema,
  CloudReplyInputSchema,
  CloudSyncResultSchema,
  CloudEvaluateInputSchema,
  CONTRACT_VERSION,
  CloudMeSchema,
  detectAllContactLeaks,
  SSE_HEARTBEAT_MS,
  SSE_RETRY_MS,
} from '@solva/shared'
import type {
  BuyerQuestion,
  CloudMe,
  MlConnectionStatus,
  NegotiationPolicy,
} from '@solva/shared'
import { isAiHttpError } from '@solva/ai'
import {
  CloudAiEvaluateInputSchema,
  CloudAiScanRoomInputSchema,
  createCloudAi,
  type CloudAi,
} from './ai.js'
import {
  createAuthResolver,
  parseTenantIdHeader,
  requireRole,
  type AuthContext,
  type AuthResolver,
} from './auth.js'
import {
  allowedOrigins,
  assertCloudEnv,
  env as defaultEnv,
  isSupabaseConfigured,
  type Env,
} from './env.js'
import { buildHealthResponse, defaultMlStatus } from './health.js'
import { CloudHttpError, apiError, isCloudHttpError } from './lib/errors.js'
import { createRateLimiter } from './lib/rate-limit.js'
import { createTicket, verifyTicket } from './lib/ticket.js'
import { MlApiClient, MlApiError, type FetchLike } from './ml/client.js'
import { CloudMlOAuth, type MlOAuthPort } from './ml/oauth.js'
import { syncTenant } from './ml/sync.js'
import {
  CloudStore,
  assertPublishable,
  buildBaseEvaluation,
  type CloudDataPort,
} from './store.js'
import { createAdminClient, type CloudSupabaseClient } from './supabase.js'

const ItemIdSchema = z.string().uuid()
const QuestionIdSchema = z.string().uuid()

export interface CreateCloudAppOptions {
  config?: Env
  admin?: CloudSupabaseClient
  store?: CloudDataPort
  oauth?: MlOAuthPort
  mlClient?: MlApiClient
  ai?: CloudAi
  authResolver?: AuthResolver
  fetchFn?: FetchLike
  startedAt?: number
  now?: () => number
}

export function createCloudApp(options: CreateCloudAppOptions = {}): Hono {
  const config = options.config ?? defaultEnv
  assertCloudEnv(config)

  const now = options.now ?? (() => Date.now())
  const startedAt = options.startedAt ?? Date.now()
  const admin =
    options.admin ?? (isSupabaseConfigured(config) ? createAdminClient(config) : null)
  const store: CloudDataPort | null =
    options.store ?? (admin ? new CloudStore(admin, config, now) : null)
  const oauth =
    options.oauth ??
    (store
      ? new CloudMlOAuth({
          store,
          config,
          ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
          now,
        })
      : null)
  const mlClient =
    options.mlClient ??
    new MlApiClient({
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    })
  const authResolver: AuthResolver =
    options.authResolver ??
    (admin
      ? createAuthResolver(config, admin)
      : async () => {
          throw new CloudHttpError(
            503,
            'cloud_not_configured',
            'Supabase no está configurado en el API cloud.',
          )
        })

  const ai = options.ai ?? createCloudAi(config)
  const aiScanLimiter = createRateLimiter({
    windowMs: config.CLOUD_AI_RATE_WINDOW_MS,
    max: config.CLOUD_AI_SCAN_LIMIT,
  })
  const aiEvaluateLimiter = createRateLimiter({
    windowMs: config.CLOUD_AI_RATE_WINDOW_MS,
    max: config.CLOUD_AI_EVALUATE_LIMIT,
  })

  const app = new Hono()
  const requestIds = new WeakMap<Request, string>()

  app.use('*', async (c, next) => {
    const requestId = randomUUID()
    requestIds.set(c.req.raw, requestId)
    c.header('x-request-id', requestId)
    c.header('cache-control', 'no-store')
    await next()
  })

  if (config.NODE_ENV !== 'test') app.use('*', logger())

  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return ''
        const allowed = allowedOrigins(config)
        if (allowed.includes('*') || allowed.includes(origin)) return origin
        return ''
      },
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['authorization', 'content-type', 'x-tenant-id', 'last-event-id'],
      exposeHeaders: ['x-request-id'],
      maxAge: 86_400,
    }),
  )

  async function requireAuth(c: Context): Promise<AuthContext> {
    const auth = await authResolver(c)
    if (!auth) {
      throw new CloudHttpError(401, 'unauthorized', 'Falta la sesión de Supabase.')
    }
    parseTenantIdHeader(c)
    return auth
  }

  function runtime(): { store: CloudDataPort; oauth: MlOAuthPort } {
    if (!store || !oauth) {
      throw new CloudHttpError(
        503,
        'cloud_not_configured',
        'El API cloud no tiene Supabase configurado.',
      )
    }
    return { store, oauth }
  }

  async function mlStatusFor(auth: AuthContext | null): Promise<MlConnectionStatus> {
    if (!auth || !oauth) return defaultMlStatus(config)
    try {
      return await oauth.getStatus(auth.tenant.id)
    } catch {
      return defaultMlStatus(config)
    }
  }

  // --- Salud ---------------------------------------------------------------

  app.get('/health', async (c) => {
    let auth: AuthContext | null = null
    try {
      auth = await authResolver(c)
    } catch {
      auth = null
    }
    const ml = await mlStatusFor(auth)
    const body = buildHealthResponse({
      config,
      ml,
      auth: auth ? 'authenticated' : 'anonymous',
      startedAt,
      now: now(),
    })
    return c.json(body)
  })

  // --- IA pública (Web App en producción, sin server local) ----------------

  app.post('/api/ai/scan-room', async (c) => {
    if (!aiScanLimiter.take(clientIp(c))) {
      throw new CloudHttpError(
        429,
        'rate_limited',
        'Demasiados escaneos seguidos. Esperá unos minutos y volvé a intentar.',
      )
    }
    const input = await parseBody(c, CloudAiScanRoomInputSchema)
    return c.json(await ai.scanRoom(input))
  })

  app.post('/api/ai/evaluate', async (c) => {
    if (!aiEvaluateLimiter.take(clientIp(c))) {
      throw new CloudHttpError(
        429,
        'rate_limited',
        'Demasiadas tasaciones seguidas. Esperá unos minutos y volvé a intentar.',
      )
    }
    const input = await parseBody(c, CloudAiEvaluateInputSchema)
    return c.json(await ai.evaluate(input))
  })

  // --- Sesión --------------------------------------------------------------

  app.get('/api/me', async (c) => {
    const auth = await requireAuth(c)
    const ml = await mlStatusFor(auth)
    const body: CloudMe = CloudMeSchema.parse({
      user: {
        id: auth.user.id,
        ...(auth.user.email ? { email: auth.user.email } : {}),
        ...(auth.user.displayName ? { displayName: auth.user.displayName } : {}),
      },
      tenant: auth.tenant,
      ml,
    })
    return c.json(body)
  })

  // --- Snapshot / ítems ----------------------------------------------------

  app.get('/api/state', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const ml = await mlStatusFor(auth)
    return c.json(await data.getSnapshot(auth, ml))
  })

  app.get('/api/items', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const items = await data.listItems(auth)
    const rooms = await data.listRooms(auth)
    return c.json(CloudItemsResponseSchema.parse({ items, rooms }))
  })

  app.post('/api/items', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const input = await parseBody(c, CloudItemCreateSchema)
    const item = await data.createItem(auth, input)
    return c.json(item, 201)
  })

  app.patch('/api/items/:id', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const itemId = parseId(c, ItemIdSchema, 'id')
    const input = await parseBody(c, CloudItemPatchSchema)
    const item = await data.updateItem(auth, itemId, input)
    return c.json(item)
  })

  app.post('/api/items/:id/evaluate', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const itemId = parseId(c, ItemIdSchema, 'id')
    const input = await parseBody(c, CloudEvaluateInputSchema, { allowEmpty: true })
    const item = await data.getItem(auth, itemId)
    if (!item) throw new CloudHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)

    const price = input.price ?? item.price
    if (price === undefined || !Number.isFinite(price) || price <= 0) {
      throw new CloudHttpError(
        422,
        'missing_price',
        'Falta un precio válido para tasar el ítem.',
      )
    }

    const evaluation = buildBaseEvaluation({
      item,
      siteId: auth.tenant.siteId,
      currency: auth.tenant.currency,
      price,
      ...(input.size ? { size: input.size } : {}),
      ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
      now: now(),
    })
    await data.saveEvaluation(auth, evaluation)
    return c.json(evaluation)
  })

  app.post('/api/items/:id/publish', async (c) => {
    const auth = await requireAuth(c)
    const { store: data, oauth: oauthService } = runtime()
    const itemId = parseId(c, ItemIdSchema, 'id')
    const input = await parseBody(c, CloudPublishInputSchema, { allowEmpty: true })
    const item = await data.getItem(auth, itemId)
    if (!item) throw new CloudHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)

    if (item.status === 'published' && item.mlItemId) return c.json(item)
    if (item.mlItemId) {
      throw new CloudHttpError(
        409,
        'already_linked',
        'El ítem ya está vinculado a Mercado Libre. Actualizalo desde el modo local/Deska.',
      )
    }
    if (item.status === 'publishing') {
      throw new CloudHttpError(
        409,
        'publish_in_progress',
        'La publicación de este ítem ya está en curso.',
      )
    }
    assertPublishable(item)

    const price = input.price ?? item.price
    if (price === undefined || !Number.isFinite(price) || price <= 0) {
      throw new CloudHttpError(422, 'missing_price', 'Falta un precio válido para publicar.')
    }

    const pictures = (input.pictures ?? (item.imageUrl ? [item.imageUrl] : []))
      .map((picture) => picture.trim())
      .filter(Boolean)
    if (pictures.length === 0) {
      throw new CloudHttpError(
        422,
        'missing_pictures',
        'Mercado Libre exige al menos una foto pública (https) para publicar.',
      )
    }
    if (pictures.some((picture) => !/^https:\/\//i.test(picture))) {
      throw new CloudHttpError(
        422,
        'invalid_picture',
        'Las fotos de Mercado Libre tienen que ser URLs públicas https.',
      )
    }

    const accessToken = await oauthService.getValidAccessToken(auth.tenant.id)
    const sanitizedTitle = sanitizeMlTitle(item.name, 60)
    const categoryId =
      input.categoryId ??
      (await mlClient.predictCategory(accessToken, auth.tenant.siteId, sanitizedTitle))
    if (!categoryId) {
      throw new CloudHttpError(
        422,
        'missing_category',
        'No se pudo predecir una categoría de Mercado Libre para este ítem.',
      )
    }

    const claimed = await data.claimForPublish(auth, itemId)
    if (!claimed) {
      const current = await data.getItem(auth, itemId)
      if (current?.status === 'published' && current.mlItemId) {
        return c.json(current)
      }
      if (current?.status === 'publishing') {
        throw new CloudHttpError(
          409,
          'publish_in_progress',
          'La publicación de este ítem ya está en curso.',
        )
      }
      if (current?.mlItemId) {
        throw new CloudHttpError(
          409,
          'already_linked',
          'El ítem ya está vinculado a Mercado Libre. Actualizalo desde el modo local/Deska.',
        )
      }
      if (current) {
        assertPublishable(current)
      }
      throw new CloudHttpError(
        409,
        'publish_in_progress',
        'No se pudo reservar el ítem para publicar.',
      )
    }

    let published
    try {
      published = await mlClient.createItem(accessToken, {
        title: sanitizedTitle,
        family_name: sanitizedTitle,
        category_id: categoryId,
        price,
        currency_id: auth.tenant.currency,
        available_quantity: item.quantity,
        buying_mode: 'buy_it_now',
        condition: item.condition,
        listing_type_id: input.listingTypeId ?? 'gold_special',
        pictures: pictures.map((source) => ({ source })),
      })
    } catch (error) {
      await data.updateItem(auth, itemId, { status: claimed.previousStatus }).catch(() => {
        // Best-effort status rollback so the item does not stay stuck in publishing.
      })
      throw mapMlError(error)
    }

    const description = input.description ?? item.description ?? item.name
    try {
      await mlClient.setDescription(accessToken, published.id, description)
    } catch {
      // Best-effort: publication already exists on Mercado Libre.
    }

    const publishedPatch = {
      status: 'published' as const,
      mlItemId: published.id,
      ...(published.permalink ? { mlPermalink: published.permalink } : {}),
      price,
    }
    try {
      const updated = await data.updateItem(auth, itemId, publishedPatch)
      return c.json(updated)
    } catch {
      try {
        const updated = await data.updateItem(auth, itemId, publishedPatch)
        return c.json(updated)
      } catch {
        throw new CloudHttpError(
          500,
          'publish_sync_failed',
          'La publicación se creó en Mercado Libre pero no se pudo guardar en Solva.',
          {
            mlItemId: published.id,
            mlPermalink: published.permalink ?? null,
          },
        )
      }
    }
  })

  // --- Preguntas -----------------------------------------------------------

  app.get('/api/questions', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const questions = await data.listQuestions(auth)
    return c.json(CloudQuestionsResponseSchema.parse({ questions }))
  })

  app.post('/api/questions/:id/reply', async (c) => {
    const auth = await requireAuth(c)
    const { store: data, oauth: oauthService } = runtime()
    const questionId = parseId(c, QuestionIdSchema, 'id')
    const input = await parseBody(c, CloudReplyInputSchema)
    const question = await data.getQuestion(auth, questionId)
    if (!question) {
      throw new CloudHttpError(404, 'not_found', `No existe la pregunta ${questionId}.`)
    }
    if (question.status === 'answered') {
      throw new CloudHttpError(409, 'already_answered', 'La pregunta ya fue respondida.')
    }
    if (question.status === 'expired') {
      throw new CloudHttpError(
        409,
        'question_expired',
        'La pregunta ya fue cerrada o eliminada en Mercado Libre.',
      )
    }

    const leaks = detectAllContactLeaks(input.answer)
    if (leaks.length > 0) {
      await data.updateQuestion(auth, questionId, {
        status: 'blocked',
        blockReasons: leaks,
      })
      throw new CloudHttpError(
        422,
        'contact_leak',
        'La respuesta incluye datos de contacto: Mercado Libre puede sancionar la cuenta.',
        { reasons: leaks },
      )
    }

    if (question.mlQuestionId) {
      const accessToken = await oauthService.getValidAccessToken(auth.tenant.id)
      try {
        await mlClient.postAnswer(accessToken, question.mlQuestionId, input.answer)
      } catch (error) {
        if (isMlQuestionStateConflict(error)) {
          const remote = await mlClient
            .getQuestion(accessToken, question.mlQuestionId)
            .catch(() => null)
          const remoteStatus = remote?.status?.toUpperCase()
          if (remoteStatus === 'ANSWERED') {
            await data
              .updateQuestion(auth, questionId, {
                status: 'answered',
                ...(remote?.answer?.text ? { answer: remote.answer.text } : {}),
                ...(remote?.answer?.date_created
                  ? { answeredAt: new Date(remote.answer.date_created).toISOString() }
                  : {}),
                blockReasons: [],
              })
              .catch(() => undefined)
            throw new CloudHttpError(
              409,
              'already_answered',
              'La pregunta ya fue respondida en Mercado Libre.',
            )
          }
          if (
            remoteStatus === 'CLOSED_UNANSWERED' ||
            remoteStatus === 'DELETED' ||
            remoteStatus === 'BANNED'
          ) {
            await data
              .updateQuestion(auth, questionId, {
                status: 'expired',
                blockReasons: [],
              })
              .catch(() => undefined)
            throw new CloudHttpError(
              409,
              'question_expired',
              'La pregunta ya fue cerrada o eliminada en Mercado Libre.',
            )
          }
        }
        throw mapMlError(error)
      }
    }

    const answerPatch = {
      status: 'answered' as const,
      draft: input.answer,
      answer: input.answer,
      answeredAt: new Date(now()).toISOString(),
      blockReasons: [] as BuyerQuestion['blockReasons'],
    }
    try {
      const answered = await data.updateQuestion(auth, questionId, answerPatch)
      return c.json(answered)
    } catch (error) {
      if (!question.mlQuestionId) throw error
      try {
        const answered = await data.updateQuestion(auth, questionId, answerPatch)
        return c.json(answered)
      } catch {
        throw new CloudHttpError(
          500,
          'reply_sync_failed',
          'La respuesta se envió a Mercado Libre pero no se pudo guardar en Solva.',
          { mlAnswered: true },
        )
      }
    }
  })

  // --- Política ------------------------------------------------------------

  app.get('/api/policy', async (c) => {
    const auth = await requireAuth(c)
    const { store: data } = runtime()
    const rawItemId = c.req.query('itemId')
    const itemId = rawItemId ? parseIdValue(ItemIdSchema, rawItemId, 'itemId') : null
    return c.json(await data.getPolicy(auth, itemId))
  })

  app.put('/api/policy', async (c) => {
    const auth = await requireAuth(c)
    requireRole(auth, ['owner'])
    const { store: data } = runtime()
    const input = await parseBody(c, CloudPolicyInputSchema)
    const policy: NegotiationPolicy = {
      itemId: input.itemId ?? null,
      floorPrice: input.floorPrice,
      targetPrice: input.targetPrice,
      maxAutoDiscountPct: input.maxAutoDiscountPct,
      minMarginPct: input.minMarginPct,
      autoReply: input.autoReply,
      tone: input.tone,
      blockedTerms: input.blockedTerms,
      updatedAt: new Date(now()).toISOString(),
    }
    return c.json(await data.savePolicy(auth, policy))
  })

  // --- Mercado Libre OAuth -------------------------------------------------

  app.get('/api/ml/auth', async (c) => {
    const auth = await requireAuth(c)
    requireRole(auth, ['owner'])
    const { oauth: oauthService } = runtime()
    oauthService.assertConfigured()
    const result = await oauthService.buildAuthorizationUrl(auth)
    const wantsJson = c.req.query('format') === 'json'
    if (wantsJson) {
      return c.json(CloudAuthUrlSchema.parse({ url: result.url, expiresAt: result.expiresAt }))
    }
    return c.redirect(result.url, 302)
  })

  app.get('/api/ml/callback', async (c) => {
    const wantsJson = c.req.query('format') === 'json'
    const code = c.req.query('code') ?? ''
    const state = c.req.query('state') ?? ''
    const mlError = c.req.query('error') ?? ''

    if (mlError) {
      if (wantsJson) {
        return apiError(c, 400, 'ml_oauth_error', 'Mercado Libre no autorizó la conexión.', {
          error: mlError,
        })
      }
      return c.redirect(
        `${config.APP_BASE_URL.replace(/\/+$/, '')}/cuenta?ml=error&reason=${encodeURIComponent(
          mlError === 'access_denied' ? 'access_denied' : 'ml_oauth_error',
        )}`,
        302,
      )
    }

    try {
      const { oauth: oauthService } = runtime()
      oauthService.assertConfigured()
      const result = await oauthService.handleCallback(code, state)
      if (wantsJson) return c.json(result)
      return c.redirect(
        `${config.APP_BASE_URL.replace(/\/+$/, '')}/cuenta?ml=connected&site=${encodeURIComponent(
          result.siteId,
        )}`,
        302,
      )
    } catch (error) {
      if (wantsJson) throw error
      const code = isCloudHttpError(error) ? error.code : 'ml_oauth_error'
      return c.redirect(
        `${config.APP_BASE_URL.replace(/\/+$/, '')}/cuenta?ml=error&reason=${encodeURIComponent(
          code,
        )}`,
        302,
      )
    }
  })

  app.post('/api/ml/disconnect', async (c) => {
    const auth = await requireAuth(c)
    requireRole(auth, ['owner'])
    const { oauth: oauthService } = runtime()
    await oauthService.disconnect(auth.tenant.id)
    return c.json({ ok: true })
  })

  app.post('/api/ml/sync', async (c) => {
    const auth = await requireAuth(c)
    const { store: data, oauth: oauthService } = runtime()
    const connection = await data.getConnection(auth.tenant.id)
    if (!connection?.ml_user_id || !connection.access_token_enc) {
      throw new CloudHttpError(
        409,
        'ml_not_connected',
        'Conectá Mercado Libre antes de sincronizar.',
      )
    }
    try {
      const result = await syncTenant(auth, {
        store: data,
        oauth: oauthService,
        client: mlClient,
        now,
      })
      return c.json(CloudSyncResultSchema.parse(result))
    } catch (error) {
      throw mapMlError(error)
    }
  })

  // --- Eventos (SSE) -------------------------------------------------------

  app.post('/api/events/ticket', async (c) => {
    const auth = await requireAuth(c)
    if (!config.TOKEN_ENCRYPTION_KEY.trim()) {
      throw new CloudHttpError(
        503,
        'cloud_not_configured',
        'Falta TOKEN_ENCRYPTION_KEY para firmar tickets de eventos.',
      )
    }
    const ticket = createTicket(
      { userId: auth.user.id, tenantId: auth.tenant.id },
      config.TOKEN_ENCRYPTION_KEY,
      config.CLOUD_SSE_TICKET_TTL_MS,
      now(),
    )
    return c.json(CloudEventTicketSchema.parse(ticket))
  })

  app.get('/api/events', async (c) => {
    const ticket = c.req.query('ticket')
    let tenantId: string
    if (ticket) {
      if (!config.TOKEN_ENCRYPTION_KEY.trim()) {
        throw new CloudHttpError(
          503,
          'cloud_not_configured',
          'Falta TOKEN_ENCRYPTION_KEY para verificar tickets de eventos.',
        )
      }
      const payload = verifyTicket(ticket, config.TOKEN_ENCRYPTION_KEY, now())
      if (!payload) {
        throw new CloudHttpError(401, 'invalid_ticket', 'El ticket de eventos expiró o no es válido.')
      }
      tenantId = payload.tid
    } else {
      const auth = await requireAuth(c)
      tenantId = auth.tenant.id
    }

    const { store: data, oauth: oauthService } = runtime()
    const ml = await oauthService.getStatus(tenantId).catch(() => defaultMlStatus(config))
    const lastEventParam = c.req.query('lastEventId')
    let lastEventId = lastEventParam ? Number.parseInt(lastEventParam, 10) : 0
    if (!Number.isFinite(lastEventId) || lastEventId < 0) lastEventId = 0

    c.header('cache-control', 'no-cache, no-transform')
    c.header('x-accel-buffering', 'no')

    return streamSSE(c, async (stream) => {
      let closed = false
      stream.onAbort(() => {
        closed = true
      })

      await stream.writeSSE({
        event: 'hello',
        data: JSON.stringify({
          serverTime: new Date(now()).toISOString(),
          protocol: 1,
          contract: CONTRACT_VERSION,
        }),
        retry: SSE_RETRY_MS,
      })
      await stream.writeSSE({
        event: 'ml:status',
        data: JSON.stringify({ status: ml }),
      })

      let lastPing = now()
      try {
        while (!closed && !stream.aborted) {
          const events = await data.listEvents(tenantId, lastEventId, 50)
          for (const event of events) {
            lastEventId = event.id
            await stream.writeSSE({
              id: String(event.id),
              event: event.type,
              data: JSON.stringify(event.payload),
            })
          }
          if (events.length === 0 && now() - lastPing >= SSE_HEARTBEAT_MS) {
            lastPing = now()
            await stream.writeSSE({
              event: 'ping',
              data: JSON.stringify({ t: now() }),
            })
          }
          await stream.sleep(config.CLOUD_EVENT_POLL_MS)
        }
      } catch {
        // El cliente se desconectó o el stream se cerró.
      }
    })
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
    const t = now()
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

  app.post('/handoff', (c) => {
    pruneHandoffs()
    const token = randomUUID()
    const expiresAt = now() + HANDOFF_TTL_MS
    handoffs.set(token, { expiresAt })
    return c.json({ token, expiresAt: new Date(expiresAt).toISOString() }, 201)
  })

  app.post('/handoff/:token', async (c) => {
    pruneHandoffs()
    const token = c.req.param('token')
    const session = handoffs.get(token)
    if (!session || session.expiresAt <= now()) {
      handoffs.delete(token)
      return apiError(c, 404, 'handoff_expired', 'El código QR venció. Generá uno nuevo en la compu.')
    }
    const body = await parseBody(c, HandoffPhotoSchema)
    session.imageBase64 = body.imageBase64
    session.mimeType = body.mimeType
    return c.json({ ok: true })
  })

  app.get('/handoff/:token', (c) => {
    pruneHandoffs()
    const token = c.req.param('token')
    const session = handoffs.get(token)
    if (!session || session.expiresAt <= now()) {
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
    c.json(
      { error: { code: 'not_found', message: `Ruta ${c.req.path} no existe.` } },
      404,
    ),
  )

  app.onError((error, c) => {
    const requestId = requestIds.get(c.req.raw) ?? 'unknown'
    if (isCloudHttpError(error)) {
      if (error.status >= 500) {
        console.error('[solva-cloud] error 5xx:', {
          requestId,
          status: error.status,
          code: error.code,
          message: error.message,
        })
      }
      return apiError(c, error.status, error.code, error.message, error.details)
    }
    if (error instanceof MlApiError) {
      const mapped = mapMlError(error)
      if (mapped.status >= 500) {
        console.error('[solva-cloud] error ML 5xx:', {
          requestId,
          status: mapped.status,
          code: mapped.code,
          mlStatus: error.status,
          message: error.message,
        })
      }
      return apiError(c, mapped.status, mapped.code, mapped.message, mapped.details)
    }
    if (isAiHttpError(error)) {
      return apiError(c, error.status, error.code, error.message, error.details)
    }
    console.error('[solva-cloud] error no manejado:', {
      requestId,
      name: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : 'desconocido',
    })
    return c.json(
      { error: { code: 'internal_error', message: 'Error interno del servidor cloud.' } },
      500,
    )
  })

  return app
}

async function parseBody<T>(
  c: Context,
  schema: z.ZodType<T>,
  options: { allowEmpty?: boolean } = {},
): Promise<T> {
  const text = await c.req.text()
  let raw: unknown
  if (text.trim().length === 0) {
    if (!options.allowEmpty) {
      throw new CloudHttpError(400, 'invalid_json', 'El cuerpo de la solicitud está vacío.')
    }
    raw = {}
  } else {
    try {
      raw = JSON.parse(text) as unknown
    } catch {
      throw new CloudHttpError(400, 'invalid_json', 'El cuerpo de la solicitud no es JSON válido.')
    }
  }

  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new CloudHttpError(422, 'invalid_body', 'La solicitud no cumple el contrato.', {
      issues: parsed.error.issues.slice(0, 8),
    })
  }
  return parsed.data
}

/** IP del cliente para el rate limit; detrás de Vercel siempre viene en headers. */
function clientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for')
  const first = forwarded?.split(',')[0]?.trim()
  if (first) return first
  return c.req.header('x-real-ip')?.trim() || 'anonymous'
}

function parseId(c: Context, schema: z.ZodType<string>, name: string): string {
  return parseIdValue(schema, c.req.param(name) ?? '', name)
}

function parseIdValue(schema: z.ZodType<string>, value: string, name: string): string {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new CloudHttpError(400, 'invalid_id', `El parámetro \`${name}\` tiene formato inválido.`)
  }
  return parsed.data
}

function sanitizeMlTitle(raw: string, maxLength = 60): string {
  const effectiveMax = Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : 60
  const cleaned = raw
    .replace(/\b(?:ars|usd|mxn|clp|u\$s|us\$)\s*\d[\d.,]*/gi, ' ')
    .replace(/\$\s*\d[\d.,]*/g, ' ')
    .replace(/\benv[ií]os?\s+gratis\b/gi, ' ')
    .replace(/\benv[ií]o\s+sin\s+cargo\b/gi, ' ')
    .replace(/\bcuotas?\s+sin\s+inter[eé]s\b/gi, ' ')
    .replace(/\bprecio\s+especial\b/gi, ' ')
    .replace(/\b(?:oferta|promoci[oó]n|descuento|regalo)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const finalTitle = cleaned || raw.trim() || 'Artículo usado'
  return finalTitle.length <= effectiveMax
    ? finalTitle
    : finalTitle.slice(0, effectiveMax).trimEnd()
}

function isMlQuestionStateConflict(error: unknown): boolean {
  if (!(error instanceof MlApiError)) return false
  if (error.status === 409) return true
  if (error.status !== 400) return false
  const haystack = JSON.stringify({
    code: error.code,
    message: error.message,
    details: error.details,
  }).toLowerCase()
  return /(answered|closed|deleted|banned|unanswered|not_active|status)/i.test(haystack)
}

function mapMlError(error: unknown): CloudHttpError {
  if (isCloudHttpError(error)) return error
  if (!(error instanceof MlApiError)) {
    return new CloudHttpError(502, 'ml_api_error', 'Mercado Libre devolvió un error inesperado.')
  }
  if (error.status === 401) {
    return new CloudHttpError(
      401,
      'ml_token_expired',
      'La sesión de Mercado Libre expiró. Reconectá la cuenta.',
    )
  }
  if (error.status === 403) {
    return new CloudHttpError(
      502,
      'ml_forbidden',
      'Mercado Libre bloqueó la operación por permisos de la app. Reconectá Mercado Libre; si persiste, revisá los permisos funcionales en DevCenter.',
      error.details,
    )
  }
  if (error.status === 429) {
    return new CloudHttpError(
      429,
      'ml_rate_limited',
      'Mercado Libre limitó las solicitudes. Esperá unos segundos.',
    )
  }
  if (error.status >= 400 && error.status < 500) {
    return new CloudHttpError(
      422,
      'ml_validation',
      'Mercado Libre rechazó la operación.',
      error.details,
    )
  }
  return new CloudHttpError(
    502,
    'ml_api_error',
    'No se pudo completar la operación con Mercado Libre.',
    error.details,
  )
}
