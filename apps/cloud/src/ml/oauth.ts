/**
 * OAuth 2.0 + PKCE (S256) por usuario/tenant.
 *
 * Invariantes:
 * - `state` es de 32 bytes, un solo uso, TTL 10 min, ligado a tenant + user.
 * - `code_verifier` vive sólo en `solva.ml_oauth_states` (sin grants públicos).
 * - Los tokens se cifran con AES-256-GCM y AAD que incluye el tenant.
 * - El refresh token de ML es de un solo uso: se persiste rotado ANTES de
 *   devolver el access token. El update es compare-and-swap por el ciphertext
 *   anterior para que dos instancias no pisen la rotación.
 */
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { CountrySiteSchema, currencyForSite } from '@solva/shared'
import type { CountrySite, MlConnectionStatus } from '@solva/shared'
import type { AuthContext } from '../auth.js'
import { CloudHttpError } from '../lib/errors.js'
import {
  decryptToken,
  encryptToken,
  safeEqual,
  tokenAad,
} from '../lib/crypto.js'
import type { CloudStorePort } from '../store.js'
import {
  MlTokenResponseSchema,
  MlUserMeSchema,
  type FetchLike,
} from './client.js'

const ML_API_BASE = 'https://api.mercadolibre.com'
const OAUTH_SCOPES = 'offline_access read write'
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000
const PROACTIVE_REFRESH_MARGIN_MS = 10 * 60 * 1000

const AUTH_URL_BY_SITE: Record<CountrySite, string> = {
  MLA: 'https://auth.mercadolibre.com.ar/authorization',
  MLM: 'https://auth.mercadolibre.com.mx/authorization',
  MLC: 'https://auth.mercadolibre.cl/authorization',
}

export interface MlOAuthConfig {
  ML_CLIENT_ID: string
  ML_CLIENT_SECRET: string
  ML_SITE_ID: CountrySite
  ML_REDIRECT_URI: string
  TOKEN_ENCRYPTION_KEY: string
}

export interface CloudMlOAuthOptions {
  store: CloudStorePort
  config: MlOAuthConfig
  fetchFn?: FetchLike
  timeoutMs?: number
  now?: () => number
}

export interface OAuthCallbackResult {
  ok: true
  siteId: CountrySite
  nickname?: string
  expiresAt: string
}

/** Puerto que consume el API; permite dobles en tests sin tocar la red. */
export interface MlOAuthPort {
  isConfigured(): boolean
  assertConfigured(): void
  buildAuthorizationUrl(
    ctx: AuthContext,
  ): Promise<{ url: string; state: string; expiresAt: string }>
  handleCallback(code: string, state: string): Promise<OAuthCallbackResult>
  getStatus(tenantId: string): Promise<MlConnectionStatus>
  getValidAccessToken(tenantId: string): Promise<string>
  refreshAccessToken(tenantId: string): Promise<string>
  disconnect(tenantId: string): Promise<void>
}

export function generateCodeVerifier(): string {
  return randomBytes(32).toString('base64url')
}

export function computeCodeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export class CloudMlOAuth implements MlOAuthPort {
  private readonly store: CloudStorePort
  private readonly config: MlOAuthConfig
  private readonly fetchFn: FetchLike
  private readonly timeoutMs: number
  private readonly now: () => number
  private readonly refreshInFlight = new Map<string, Promise<string>>()

  constructor(options: CloudMlOAuthOptions) {
    this.store = options.store
    this.config = options.config
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init))
    this.timeoutMs = options.timeoutMs ?? 12_000
    this.now = options.now ?? (() => Date.now())
  }

  isConfigured(): boolean {
    return Boolean(
      this.config.ML_CLIENT_ID.trim() &&
        this.config.ML_CLIENT_SECRET.trim() &&
        this.config.TOKEN_ENCRYPTION_KEY.trim(),
    )
  }

  assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new CloudHttpError(
        503,
        'ml_not_configured',
        'Mercado Libre no está configurado en el API cloud (faltan credenciales).',
      )
    }
  }

  async buildAuthorizationUrl(
    ctx: AuthContext,
  ): Promise<{ url: string; state: string; expiresAt: string }> {
    this.assertConfigured()

    const state = randomBytes(32).toString('base64url')
    const verifier = generateCodeVerifier()
    const challenge = computeCodeChallenge(verifier)
    const expiresAt = new Date(this.now() + OAUTH_STATE_TTL_MS).toISOString()

    await this.store.saveOAuthState({
      state,
      tenantId: ctx.tenant.id,
      userId: ctx.user.id,
      codeVerifier: verifier,
      redirectUri: this.config.ML_REDIRECT_URI,
      expiresAt,
    })

    const url = new URL(AUTH_URL_BY_SITE[ctx.tenant.siteId])
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', this.config.ML_CLIENT_ID)
    url.searchParams.set('redirect_uri', this.config.ML_REDIRECT_URI)
    url.searchParams.set('state', state)
    url.searchParams.set('code_challenge', challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    // Sin `scope`, ML pide todos los permisos funcionales de la app. Pedir
    // sólo `read write` devuelve un token sin publish-sync/comunication y
    // items/search responde 403 PA_UNAUTHORIZED_RESULT_FROM_POLICIES.
    return { url: url.toString(), state, expiresAt }
  }

  async handleCallback(code: string, state: string): Promise<OAuthCallbackResult> {
    this.assertConfigured()

    const trimmedCode = code.trim()
    const trimmedState = state.trim()
    if (!trimmedCode || !trimmedState) {
      throw new CloudHttpError(
        400,
        'invalid_state',
        'Faltan parámetros `code` o `state` en el callback de Mercado Libre.',
      )
    }

    const stateRow = await this.consumeState(trimmedState)
    if (!stateRow) {
      throw new CloudHttpError(
        400,
        'invalid_state',
        'El parámetro `state` es inválido, expiró o ya fue utilizado.',
      )
    }

    const tokenResponse = await this.postToken({
      grant_type: 'authorization_code',
      client_id: this.config.ML_CLIENT_ID,
      client_secret: this.config.ML_CLIENT_SECRET,
      code: trimmedCode,
      redirect_uri: stateRow.redirect_uri,
      code_verifier: stateRow.code_verifier,
    })

    const profile = await this.fetchUserProfile(tokenResponse.access_token, tokenResponse.user_id)

    if (profile.userId) {
      const existing = await this.store.findActiveConnectionByMlUserId(profile.userId)
      if (existing && existing.tenant_id !== stateRow.tenant_id) {
        throw new CloudHttpError(
          409,
          'ml_account_in_use',
          'Esa cuenta de Mercado Libre ya está conectada a otro espacio de Solva.',
        )
      }
    }

    const expiresAt = new Date(this.now() + tokenResponse.expires_in * 1000).toISOString()
    const scopes = parseScopes(tokenResponse.scope)

    const accessTokenEnc = encryptToken(
      tokenResponse.access_token,
      this.config.TOKEN_ENCRYPTION_KEY,
      tokenAad(stateRow.tenant_id, 'access'),
    )
    const refreshTokenEnc = tokenResponse.refresh_token
      ? encryptToken(
          tokenResponse.refresh_token,
          this.config.TOKEN_ENCRYPTION_KEY,
          tokenAad(stateRow.tenant_id, 'refresh'),
        )
      : undefined

    await this.store.saveConnection({
      tenantId: stateRow.tenant_id,
      userId: stateRow.user_id,
      siteId: profile.siteId,
      ...(profile.userId ? { mlUserId: profile.userId } : {}),
      ...(profile.nickname ? { nickname: profile.nickname } : {}),
      accessTokenEnc,
      ...(refreshTokenEnc ? { refreshTokenEnc } : {}),
      expiresAt,
      scopes,
    })

    await this.store.setTenantSite(
      stateRow.tenant_id,
      profile.siteId,
      currencyForSite(profile.siteId),
    )

    return {
      ok: true,
      siteId: profile.siteId,
      ...(profile.nickname ? { nickname: profile.nickname } : {}),
      expiresAt,
    }
  }

  async getStatus(tenantId: string): Promise<MlConnectionStatus> {
    const connection = await this.store.getConnection(tenantId)
    const configured = this.isConfigured()

    if (!connection) {
      return {
        connected: false,
        siteId: this.config.ML_SITE_ID,
        scopes: [],
        tokenHealth: configured ? 'expired' : 'missing',
      }
    }

    const connected = Boolean(connection.access_token_enc)
    const remainingMs = connection.expires_at
      ? Date.parse(connection.expires_at) - this.now()
      : 0
    const tokenHealth = !connected
      ? configured
        ? 'expired'
        : 'missing'
      : !Number.isFinite(remainingMs) || remainingMs <= 0
        ? 'expired'
        : remainingMs < PROACTIVE_REFRESH_MARGIN_MS
          ? 'expiring'
          : 'ok'

    return {
      connected,
      siteId: CountrySiteSchema.catch(this.config.ML_SITE_ID).parse(connection.site_id),
      ...(connection.nickname ? { nickname: connection.nickname } : {}),
      ...(connection.expires_at
        ? { expiresAt: new Date(connection.expires_at).toISOString() }
        : {}),
      scopes: parseScopes(Array.isArray(connection.scopes) ? connection.scopes.join(' ') : ''),
      tokenHealth,
      ...(connection.last_sync_at
        ? { lastSyncAt: new Date(connection.last_sync_at).toISOString() }
        : {}),
    }
  }

  async getValidAccessToken(tenantId: string): Promise<string> {
    this.assertConfigured()

    const connection = await this.store.getConnection(tenantId)
    if (!connection?.access_token_enc) {
      throw new CloudHttpError(
        401,
        'ml_not_connected',
        'Mercado Libre no está conectado para esta cuenta.',
      )
    }

    const expiresMs = connection.expires_at ? Date.parse(connection.expires_at) : 0
    if (!Number.isFinite(expiresMs) || expiresMs - this.now() < PROACTIVE_REFRESH_MARGIN_MS) {
      return this.refreshAccessToken(tenantId)
    }

    try {
      return decryptToken(
        connection.access_token_enc,
        this.config.TOKEN_ENCRYPTION_KEY,
        tokenAad(tenantId, 'access'),
      )
    } catch {
      await this.store.clearConnection(tenantId)
      throw new CloudHttpError(
        401,
        'ml_token_expired',
        'No se pudo descifrar el token de Mercado Libre. Reconectá la cuenta.',
      )
    }
  }

  refreshAccessToken(tenantId: string): Promise<string> {
    const current = this.refreshInFlight.get(tenantId)
    if (current) return current

    const promise = this.performRefresh(tenantId).finally(() => {
      if (this.refreshInFlight.get(tenantId) === promise) {
        this.refreshInFlight.delete(tenantId)
      }
    })
    this.refreshInFlight.set(tenantId, promise)
    return promise
  }

  async disconnect(tenantId: string): Promise<void> {
    await this.store.clearConnection(tenantId)
  }

  private async performRefresh(tenantId: string): Promise<string> {
    this.assertConfigured()

    const connection = await this.store.getConnection(tenantId)
    if (!connection?.refresh_token_enc) {
      await this.store.clearConnection(tenantId)
      throw new CloudHttpError(
        401,
        'ml_token_expired',
        'No hay refresh token disponible. Reconectá Mercado Libre.',
      )
    }

    let currentRefreshToken: string
    try {
      currentRefreshToken = decryptToken(
        connection.refresh_token_enc,
        this.config.TOKEN_ENCRYPTION_KEY,
        tokenAad(tenantId, 'refresh'),
      )
    } catch {
      await this.store.clearConnection(tenantId)
      throw new CloudHttpError(
        401,
        'ml_token_expired',
        'No se pudo descifrar el refresh token. Reconectá Mercado Libre.',
      )
    }

    let tokenResponse: z.infer<typeof MlTokenResponseSchema>
    try {
      tokenResponse = await this.postToken({
        grant_type: 'refresh_token',
        client_id: this.config.ML_CLIENT_ID,
        client_secret: this.config.ML_CLIENT_SECRET,
        refresh_token: currentRefreshToken,
      })
    } catch (error) {
      if (
        error instanceof CloudHttpError &&
        (error.status === 401 || error.code === 'ml_invalid_grant')
      ) {
        await this.store.clearConnection(tenantId)
        throw new CloudHttpError(
          401,
          'ml_token_expired',
          'La sesión de Mercado Libre expiró o fue revocada. Reconectá la cuenta.',
        )
      }
      throw error
    }

    const nextRefreshToken = tokenResponse.refresh_token ?? currentRefreshToken
    const expiresAt = new Date(this.now() + tokenResponse.expires_in * 1000).toISOString()
    const scopes = parseScopes(tokenResponse.scope)

    const accessTokenEnc = encryptToken(
      tokenResponse.access_token,
      this.config.TOKEN_ENCRYPTION_KEY,
      tokenAad(tenantId, 'access'),
    )
    const refreshTokenEnc = encryptToken(
      nextRefreshToken,
      this.config.TOKEN_ENCRYPTION_KEY,
      tokenAad(tenantId, 'refresh'),
    )

    const persisted = await this.store.persistRotatedConnection({
      tenantId,
      expectedRefreshTokenEnc: connection.refresh_token_enc,
      accessTokenEnc,
      refreshTokenEnc,
      expiresAt,
      scopes,
    })

    if (!persisted) {
      // Otra instancia rotó primero. Si dejó un access token válido, lo usamos;
      // si no, pedimos reintentar para no quemar otro refresh token.
      const current = await this.store.getConnection(tenantId)
      if (current?.access_token_enc) {
        const currentExpires = current.expires_at ? Date.parse(current.expires_at) : 0
        if (Number.isFinite(currentExpires) && currentExpires - this.now() > 60_000) {
          return decryptToken(
            current.access_token_enc,
            this.config.TOKEN_ENCRYPTION_KEY,
            tokenAad(tenantId, 'access'),
          )
        }
      }
      throw new CloudHttpError(
        409,
        'ml_refresh_conflict',
        'Otra sesión renovó el token de Mercado Libre. Reintentá en unos segundos.',
      )
    }

    return tokenResponse.access_token
  }

  private async consumeState(state: string) {
    const row = await this.store.consumeOAuthState(state)
    if (!row) return null
    if (!safeEqual(row.state, state)) return null
    if (Date.parse(row.expires_at) <= this.now()) return null
    return row
  }

  private async postToken(
    params: Record<string, string>,
  ): Promise<z.infer<typeof MlTokenResponseSchema>> {
    const response = await this.fetchWithTimeout(`${ML_API_BASE}/oauth/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: new URLSearchParams(params).toString(),
    })

    const body = await safeReadJson(response)
    if (!response.ok) {
      const record = asRecord(body)
      const oauthError = typeof record?.error === 'string' ? record.error : undefined
      if (params.grant_type === 'refresh_token' && response.status === 400) {
        throw new CloudHttpError(401, 'ml_invalid_grant', 'Refresh token inválido o vencido.', {
          ...(oauthError ? { error: oauthError } : {}),
        })
      }
      throw new CloudHttpError(
        502,
        'ml_token_exchange',
        params.grant_type === 'refresh_token'
          ? 'Mercado Libre rechazó el refresh del token.'
          : 'Mercado Libre rechazó el canje del código OAuth.',
        {
          mlStatus: response.status,
          ...(oauthError ? { error: oauthError } : {}),
        },
      )
    }

    const parsed = MlTokenResponseSchema.safeParse(body)
    if (!parsed.success) {
      throw new CloudHttpError(
        502,
        'ml_token_exchange',
        'Respuesta de token de Mercado Libre incompleta o inválida.',
      )
    }
    return parsed.data
  }

  private async fetchUserProfile(
    accessToken: string,
    fallbackUserId?: number | string,
  ): Promise<{ siteId: CountrySite; userId?: string; nickname?: string }> {
    const response = await this.fetchWithTimeout(`${ML_API_BASE}/users/me`, {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
    })

    if (!response.ok) {
      return {
        siteId: this.config.ML_SITE_ID,
        ...(fallbackUserId !== undefined ? { userId: String(fallbackUserId) } : {}),
      }
    }

    const parsed = MlUserMeSchema.safeParse(await safeReadJson(response))
    if (!parsed.success) {
      return {
        siteId: this.config.ML_SITE_ID,
        ...(fallbackUserId !== undefined ? { userId: String(fallbackUserId) } : {}),
      }
    }

    const rawSiteId = parsed.data.site_id?.trim()
    let siteId: CountrySite = this.config.ML_SITE_ID
    if (rawSiteId) {
      const site = CountrySiteSchema.safeParse(rawSiteId)
      if (!site.success) {
        throw new CloudHttpError(
          422,
          'unsupported_ml_site',
          `El sitio de Mercado Libre (${rawSiteId}) no está soportado. Soportamos Argentina, México y Chile.`,
          { siteId: rawSiteId },
        )
      }
      siteId = site.data
    }

    return {
      siteId,
      userId: String(parsed.data.id),
      ...(parsed.data.nickname ? { nickname: parsed.data.nickname } : {}),
    }
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      return await this.fetchFn(url, { ...init, signal: controller.signal })
    } catch (error) {
      throw new CloudHttpError(502, 'ml_network_error', 'No se pudo comunicar con Mercado Libre.', {
        cause: error instanceof Error ? error.message : String(error),
      })
    } finally {
      clearTimeout(timer)
    }
  }
}

export function parseScopes(scope?: string): string[] {
  if (!scope) return OAUTH_SCOPES.split(' ')
  return scope
    .split(/\s+/)
    .map((value) => value.trim())
    .filter(Boolean)
}

async function safeReadJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}


