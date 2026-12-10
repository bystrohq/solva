/**
 * Mercado Libre OAuth 2.0 + PKCE (S256 only) and token lifecycle manager.
 *
 * Security invariants:
 * - PKCE uses `S256` exclusively (never `plain`).
 * - OAuth `state` is 32 random bytes, single-use, 10 min TTL, verified via timing-safe comparison.
 * - Access tokens (6 h) are refreshed proactively when < 30 min remain.
 * - Refresh tokens (6 months, single-use) are rotated under a single-flight lock and
 *   persisted encrypted (AES-256-GCM) BEFORE returning the new access token.
 * - OAuth errors are never retried in a loop; `invalid_grant` clears stored tokens and
 *   emits `ml:status` (`tokenHealth: 'expired'`).
 */
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { CountrySiteSchema } from '@vendetodo/shared'
import type { CountrySite, MlConnectionStatus } from '@vendetodo/shared'
import type { FetchLike, MlOAuthCallbackResult } from '../contracts.js'
import type { Env } from '../env.js'
import { publish } from '../lib/bus.js'
import { decodeKey, decryptToken, encryptToken, safeEqual } from '../lib/crypto.js'
import type { ServerStore } from '../store.js'
import { MlHttpError } from './errors.js'

const ML_API_BASE = 'https://api.mercadolibre.com'
const OAUTH_SCOPES = 'offline_access read write'
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000
const PROACTIVE_REFRESH_MARGIN_MS = 30 * 60 * 1000
const DEFAULT_TIMEOUT_MS = 8000

const AUTH_URL_BY_SITE: Record<CountrySite, string> = {
  MLA: 'https://auth.mercadolibre.com.ar/authorization',
  MLM: 'https://auth.mercadolibre.com.mx/authorization',
  MLC: 'https://auth.mercadolibre.com.cl/authorization',
}

const MlTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.coerce.number().positive(),
  scope: z.string().optional(),
  user_id: z.union([z.number(), z.string()]).optional(),
  refresh_token: z.string().min(1).optional(),
})

const MlUserMeSchema = z.object({
  id: z.union([z.number(), z.string()]),
  nickname: z.string().optional(),
  site_id: z.string().optional(),
})

export type MlOAuthConfig = Pick<
  Env,
  'ML_CLIENT_ID' | 'ML_CLIENT_SECRET' | 'ML_SITE_ID' | 'ML_REDIRECT_URI' | 'TOKEN_ENCRYPTION_KEY'
>

export interface MlOAuthDeps {
  store: ServerStore
  config: MlOAuthConfig
  fetchFn?: FetchLike
  timeoutMs?: number
  now?: () => number
}

export function generateCodeVerifier(): string {
  return randomBytes(32).toString('base64url')
}

export function computeCodeChallenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url')
}

export function getAuthorizationHost(siteId: CountrySite): string {
  return AUTH_URL_BY_SITE[siteId]
}

export class MlOAuth {
  private readonly store: ServerStore
  private readonly config: MlOAuthConfig
  private readonly fetchFn: FetchLike
  private readonly timeoutMs: number
  private readonly now: () => number
  private refreshInFlight: Promise<string> | null = null

  constructor(deps: MlOAuthDeps) {
    this.store = deps.store
    this.config = deps.config
    this.fetchFn = deps.fetchFn ?? globalThis.fetch
    this.timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.now = deps.now ?? (() => Date.now())
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.ML_CLIENT_ID.trim() &&
        this.config.ML_CLIENT_SECRET.trim() &&
        this.config.TOKEN_ENCRYPTION_KEY.trim(),
    )
  }

  isConnected(): boolean {
    const conn = this.store.getMlConnection()
    return Boolean(conn?.accessTokenEnc)
  }

  getConnectionStatus(): MlConnectionStatus {
    return this.store.getMlConnectionStatus({
      siteId: this.config.ML_SITE_ID,
      isConfigured: Boolean(this.config.ML_CLIENT_ID.trim() && this.config.ML_CLIENT_SECRET.trim()),
      now: this.now(),
    })
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new MlHttpError(
        400,
        'ml_not_configured',
        'Faltan ML_CLIENT_ID, ML_CLIENT_SECRET o TOKEN_ENCRYPTION_KEY para conectar Mercado Libre.',
      )
    }
    try {
      decodeKey(this.config.TOKEN_ENCRYPTION_KEY)
    } catch (err) {
      throw new MlHttpError(
        400,
        'ml_not_configured',
        'TOKEN_ENCRYPTION_KEY no tiene 32 bytes válidos (base64 o hex).',
        { cause: err },
      )
    }
  }

  buildAuthorizationUrl(): { url: string; state: string } {
    this.assertConfigured()

    const nowMs = this.now()
    this.store.pruneExpiredOAuthStates(OAUTH_STATE_TTL_MS, nowMs)

    const state = randomBytes(32).toString('base64url')
    const codeVerifier = generateCodeVerifier()
    const codeChallenge = computeCodeChallenge(codeVerifier)

    this.store.saveOAuthState(state, codeVerifier, new Date(nowMs).toISOString())

    const url = new URL(getAuthorizationHost(this.config.ML_SITE_ID))
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', this.config.ML_CLIENT_ID)
    url.searchParams.set('redirect_uri', this.config.ML_REDIRECT_URI)
    url.searchParams.set('state', state)
    url.searchParams.set('code_challenge', codeChallenge)
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('scope', OAUTH_SCOPES)

    return { url: url.toString(), state }
  }

  async handleOAuthCallback(code: string, state: string): Promise<MlOAuthCallbackResult> {
    this.assertConfigured()

    const trimmedCode = code.trim()
    const trimmedState = state.trim()
    if (!trimmedCode || !trimmedState) {
      throw new MlHttpError(
        400,
        'invalid_state',
        'Faltan parámetros `code` o `state` en el callback de Mercado Libre.',
      )
    }

    const nowMs = this.now()
    const unusedStates = this.store.getUnusedOAuthStates()
    let matched: (typeof unusedStates)[number] | undefined
    for (const candidate of unusedStates) {
      if (safeEqual(candidate.state, trimmedState)) {
        matched = candidate
      }
    }

    if (!matched) {
      throw new MlHttpError(
        400,
        'invalid_state',
        'El parámetro `state` de OAuth es inválido o ya fue utilizado.',
      )
    }

    // Mark state used immediately to guarantee single-use semantics even on downstream failure.
    this.store.markOAuthStateUsed(matched.state)

    const createdMs = Date.parse(matched.createdAt)
    if (!Number.isFinite(createdMs) || nowMs - createdMs > OAUTH_STATE_TTL_MS) {
      throw new MlHttpError(
        400,
        'invalid_state',
        'El estado OAuth expiró (máximo 10 minutos). Iniciá la conexión nuevamente.',
      )
    }

    const tokenRes = await this.fetchWithTimeout(`${ML_API_BASE}/oauth/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: this.config.ML_CLIENT_ID,
        client_secret: this.config.ML_CLIENT_SECRET,
        code: trimmedCode,
        redirect_uri: this.config.ML_REDIRECT_URI,
        code_verifier: matched.codeVerifier,
      }).toString(),
    })

    const tokenJson = await safeReadJson(tokenRes)
    if (!tokenRes.ok) {
      throw new MlHttpError(
        502,
        'ml_token_exchange',
        'Mercado Libre rechazó el canje del código OAuth.',
        { details: sanitizeOAuthError(tokenRes.status, tokenJson) },
      )
    }

    const parsedToken = MlTokenResponseSchema.safeParse(tokenJson)
    if (!parsedToken.success) {
      throw new MlHttpError(
        502,
        'ml_token_exchange',
        'Respuesta de token de Mercado Libre incompleta o inválida.',
      )
    }

    const tokenData = parsedToken.data
    const profile = await this.fetchUserProfile(tokenData.access_token, tokenData.user_id)

    const expiresAt = new Date(this.now() + tokenData.expires_in * 1000).toISOString()
    const updatedAt = new Date(this.now()).toISOString()
    const scopes = parseScopes(tokenData.scope)

    const accessTokenEnc = encryptToken(tokenData.access_token, this.config.TOKEN_ENCRYPTION_KEY)
    const refreshTokenEnc = tokenData.refresh_token
      ? encryptToken(tokenData.refresh_token, this.config.TOKEN_ENCRYPTION_KEY)
      : undefined

    // Persist encrypted tokens BEFORE returning so no single-use token is ever lost.
    this.store.saveMlConnection({
      siteId: profile.siteId,
      ...(profile.userId ? { userId: profile.userId } : {}),
      ...(profile.nickname ? { nickname: profile.nickname } : {}),
      accessTokenEnc,
      ...(refreshTokenEnc ? { refreshTokenEnc } : {}),
      expiresAt,
      scopes,
      lastSyncAt: updatedAt,
      updatedAt,
    })

    const status = this.getConnectionStatus()
    publish('ml:status', { status })

    return {
      ok: true,
      siteId: profile.siteId,
      ...(profile.nickname ? { nickname: profile.nickname } : {}),
      expiresAt,
    }
  }

  async getValidAccessToken(): Promise<string> {
    this.assertConfigured()

    const conn = this.store.getMlConnection()
    if (!conn || !conn.accessTokenEnc) {
      throw new MlHttpError(
        401,
        'ml_not_connected',
        'Mercado Libre no está conectado. Autorizá la cuenta primero.',
      )
    }

    const expiresMs = conn.expiresAt ? Date.parse(conn.expiresAt) : 0
    const remainingMs = expiresMs - this.now()
    if (!Number.isFinite(remainingMs) || remainingMs < PROACTIVE_REFRESH_MARGIN_MS) {
      return this.refreshAccessToken()
    }

    try {
      return decryptToken(conn.accessTokenEnc, this.config.TOKEN_ENCRYPTION_KEY)
    } catch (err) {
      this.handleExpiredSession(conn.siteId)
      throw new MlHttpError(
        401,
        'ml_token_expired',
        'No se pudo descifrar el token guardado. Volvé a autorizar Mercado Libre.',
        { cause: err },
      )
    }
  }

  refreshAccessToken(): Promise<string> {
    if (this.refreshInFlight) {
      return this.refreshInFlight
    }

    const promise = this.performRefresh().finally(() => {
      if (this.refreshInFlight === promise) {
        this.refreshInFlight = null
      }
    })
    this.refreshInFlight = promise
    return promise
  }

  private async performRefresh(): Promise<string> {
    this.assertConfigured()

    const conn = this.store.getMlConnection()
    if (!conn || !conn.refreshTokenEnc) {
      this.handleExpiredSession(conn?.siteId ?? this.config.ML_SITE_ID)
      throw new MlHttpError(
        401,
        'ml_token_expired',
        'No hay refresh token de Mercado Libre disponible. Volvé a conectar la cuenta.',
      )
    }

    let currentRefreshToken: string
    try {
      currentRefreshToken = decryptToken(conn.refreshTokenEnc, this.config.TOKEN_ENCRYPTION_KEY)
    } catch (err) {
      this.handleExpiredSession(conn.siteId)
      throw new MlHttpError(
        401,
        'ml_token_expired',
        'No se pudo descifrar el refresh token. Volvé a conectar Mercado Libre.',
        { cause: err },
      )
    }

    // Never retry OAuth refresh in a loop: ML refresh tokens are single-use.
    const res = await this.fetchWithTimeout(`${ML_API_BASE}/oauth/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: this.config.ML_CLIENT_ID,
        client_secret: this.config.ML_CLIENT_SECRET,
        refresh_token: currentRefreshToken,
      }).toString(),
    })

    const body = await safeReadJson(res)
    if (!res.ok) {
      const oauthError = extractErrorString(body)
      if (res.status === 400 || res.status === 401 || oauthError === 'invalid_grant') {
        this.handleExpiredSession(conn.siteId)
        throw new MlHttpError(
          401,
          'ml_token_expired',
          'La sesión de Mercado Libre expiró o fue revocada. Reconectá la cuenta.',
          { details: sanitizeOAuthError(res.status, body) },
        )
      }

      throw new MlHttpError(
        502,
        'ml_token_refresh',
        'No se pudo refrescar el token de Mercado Libre.',
        { details: sanitizeOAuthError(res.status, body) },
      )
    }

    const parsed = MlTokenResponseSchema.safeParse(body)
    if (!parsed.success) {
      this.handleExpiredSession(conn.siteId)
      throw new MlHttpError(
        502,
        'ml_token_refresh',
        'Respuesta de refresh de Mercado Libre inválida.',
      )
    }

    const next = parsed.data
    const nextRefresh = next.refresh_token ?? currentRefreshToken
    const expiresAt = new Date(this.now() + next.expires_in * 1000).toISOString()
    const updatedAt = new Date(this.now()).toISOString()
    const scopes = next.scope ? parseScopes(next.scope) : conn.scopes

    try {
      const accessTokenEnc = encryptToken(next.access_token, this.config.TOKEN_ENCRYPTION_KEY)
      const refreshTokenEnc = encryptToken(nextRefresh, this.config.TOKEN_ENCRYPTION_KEY)

      // Persist rotated tokens BEFORE returning the new access token.
      this.store.saveMlConnection({
        id: conn.id,
        siteId: conn.siteId,
        ...(conn.userId ? { userId: conn.userId } : {}),
        ...(conn.nickname ? { nickname: conn.nickname } : {}),
        accessTokenEnc,
        refreshTokenEnc,
        expiresAt,
        scopes,
        lastSyncAt: updatedAt,
        updatedAt,
      })
    } catch (err) {
      this.handleExpiredSession(conn.siteId)
      throw new MlHttpError(
        500,
        'ml_token_persist_failed',
        'Error al guardar los tokens rotados de Mercado Libre. Reconectá la cuenta.',
        { cause: err },
      )
    }

    const status = this.getConnectionStatus()
    publish('ml:status', { status })

    return next.access_token
  }

  private handleExpiredSession(siteId: CountrySite): void {
    this.store.clearMlConnection()
    const status = this.store.getMlConnectionStatus({
      siteId,
      isConfigured: Boolean(this.config.ML_CLIENT_ID.trim() && this.config.ML_CLIENT_SECRET.trim()),
      now: this.now(),
    })
    publish('ml:status', { status })
  }

  private async fetchUserProfile(
    accessToken: string,
    fallbackUserId?: number | string,
  ): Promise<{ siteId: CountrySite; userId?: string; nickname?: string }> {
    const res = await this.fetchWithTimeout(`${ML_API_BASE}/users/me`, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
      },
    })

    if (!res.ok) {
      return {
        siteId: this.config.ML_SITE_ID,
        ...(fallbackUserId !== undefined ? { userId: String(fallbackUserId) } : {}),
      }
    }

    const body = await safeReadJson(res)
    const parsed = MlUserMeSchema.safeParse(body)
    if (!parsed.success) {
      return {
        siteId: this.config.ML_SITE_ID,
        ...(fallbackUserId !== undefined ? { userId: String(fallbackUserId) } : {}),
      }
    }

    const parsedSite = CountrySiteSchema.safeParse(parsed.data.site_id)
    return {
      siteId: parsedSite.success ? parsedSite.data : this.config.ML_SITE_ID,
      userId: String(parsed.data.id),
      ...(parsed.data.nickname ? { nickname: parsed.data.nickname } : {}),
    }
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      return await this.fetchFn(url, { ...init, signal: controller.signal })
    } catch (err) {
      throw new MlHttpError(
        502,
        'ml_network_error',
        'No se pudo comunicar con Mercado Libre (OAuth).',
        { cause: err },
      )
    } finally {
      clearTimeout(timer)
    }
  }
}

function parseScopes(scope?: string): string[] {
  if (!scope) return OAUTH_SCOPES.split(' ')
  return scope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

async function safeReadJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

function extractErrorString(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const record = body as Record<string, unknown>
  return typeof record.error === 'string' ? record.error : undefined
}

function sanitizeOAuthError(status: number, body: unknown): Record<string, unknown> {
  const details: Record<string, unknown> = { mlStatus: status }
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>
    if (typeof record.error === 'string') details.error = record.error
    if (typeof record.error_description === 'string') {
      details.description = record.error_description
    }
    if (typeof record.message === 'string') details.message = record.message
  }
  return details
}
