import { describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { AuthContext } from '../src/auth.js'
import { CloudHttpError } from '../src/lib/errors.js'
import type {
  CloudStorePort,
  MlConnectionRow,
  OAuthStateRow,
  RotatedConnectionInput,
  SaveConnectionInput,
} from '../src/store.js'
import {
  CloudMlOAuth,
  computeCodeChallenge,
  type OAuthCallbackResult,
} from '../src/ml/oauth.js'

const KEY = randomBytes(32).toString('base64')
const TENANT = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'

class FakeStore implements CloudStorePort {
  connection: MlConnectionRow | null = null
  states = new Map<string, OAuthStateRow>()
  savedConnections: SaveConnectionInput[] = []
  rotations: RotatedConnectionInput[] = []
  syncedAt: string | null = null

  getConnection(): Promise<MlConnectionRow | null> {
    return Promise.resolve(this.connection)
  }

  saveConnection(input: SaveConnectionInput): Promise<void> {
    this.savedConnections.push(input)
    this.connection = {
      id: 'conn-1',
      tenant_id: input.tenantId,
      user_id: input.userId,
      site_id: input.siteId,
      ml_user_id: input.mlUserId ?? null,
      nickname: input.nickname ?? null,
      access_token_enc: input.accessTokenEnc,
      refresh_token_enc: input.refreshTokenEnc ?? null,
      expires_at: input.expiresAt,
      scopes: input.scopes,
      last_sync_at: input.lastSyncAt ?? null,
      updated_at: new Date().toISOString(),
    }
    return Promise.resolve()
  }

  persistRotatedConnection(input: RotatedConnectionInput): Promise<boolean> {
    this.rotations.push(input)
    if (this.connection) {
      this.connection = {
        ...this.connection,
        access_token_enc: input.accessTokenEnc,
        refresh_token_enc: input.refreshTokenEnc,
        expires_at: input.expiresAt,
        scopes: input.scopes,
      }
    }
    return Promise.resolve(true)
  }

  clearConnection(): Promise<void> {
    this.connection = null
    return Promise.resolve()
  }

  saveOAuthState(input: {
    state: string
    tenantId: string
    userId: string
    codeVerifier: string
    redirectUri: string
    expiresAt: string
  }): Promise<void> {
    this.states.set(input.state, {
      state: input.state,
      tenant_id: input.tenantId,
      user_id: input.userId,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      created_at: new Date().toISOString(),
      expires_at: input.expiresAt,
      used_at: null,
    })
    return Promise.resolve()
  }

  consumeOAuthState(state: string): Promise<OAuthStateRow | null> {
    const row = this.states.get(state)
    if (!row || row.used_at) return Promise.resolve(null)
    row.used_at = new Date().toISOString()
    return Promise.resolve(row)
  }

  markSynced(_tenantId: string, syncedAt: string): Promise<void> {
    this.syncedAt = syncedAt
    return Promise.resolve()
  }
}

function config() {
  return {
    ML_CLIENT_ID: '8136415021963615',
    ML_CLIENT_SECRET: 'secret',
    ML_SITE_ID: 'MLA' as const,
    ML_REDIRECT_URI: 'https://api-solva.vercel.app/api/ml/callback',
    TOKEN_ENCRYPTION_KEY: KEY,
  }
}

function authContext(): AuthContext {
  return {
    accessToken: 'supabase-token',
    user: { id: USER, email: 'leo@solva.test' },
    tenant: {
      id: TENANT,
      name: 'Solva Test',
      siteId: 'MLA',
      currency: 'ARS',
      role: 'owner',
    },
    db: {} as unknown as AuthContext['db'],
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('OAuth ML por tenant', () => {
  it('arma la URL con PKCE S256 y state ligado al tenant', async () => {
    const store = new FakeStore()
    const oauth = new CloudMlOAuth({ store, config: config() })
    const result = await oauth.buildAuthorizationUrl(authContext())

    const url = new URL(result.url)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('redirect_uri')).toBe(config().ML_REDIRECT_URI)
    expect(url.searchParams.get('scope')).toBe('offline_access read write')
    expect(url.searchParams.get('state')).toBe(result.state)

    const stored = store.states.get(result.state)
    expect(stored?.tenant_id).toBe(TENANT)
    expect(stored?.user_id).toBe(USER)
    expect(url.searchParams.get('code_challenge')).toBe(
      computeCodeChallenge(stored?.code_verifier ?? ''),
    )
  })

  it('canjea el código, cifra los tokens y el state es de un solo uso', async () => {
    const store = new FakeStore()
    const requests: string[] = []
    const fetchFn = async (input: string, init?: RequestInit) => {
      requests.push(input)
      if (input.endsWith('/oauth/token')) {
        const body = String(init?.body ?? '')
        expect(body).toContain('grant_type=authorization_code')
        expect(body).toContain('code_verifier=')
        return jsonResponse({
          access_token: 'APP_USR-access-1',
          refresh_token: 'TG-refresh-1',
          expires_in: 21_600,
          scope: 'offline_access read write',
          user_id: 12345,
        })
      }
      if (input.endsWith('/users/me')) {
        return jsonResponse({ id: 12345, nickname: 'SOLVA.TEST', site_id: 'MLA' })
      }
      throw new Error(`fetch inesperado: ${input}`)
    }

    const oauth = new CloudMlOAuth({ store, config: config(), fetchFn })
    const url = await oauth.buildAuthorizationUrl(authContext())
    const state = new URL(url.url).searchParams.get('state') ?? ''

    const result: OAuthCallbackResult = await oauth.handleCallback('code-1', state)
    expect(result.ok).toBe(true)
    expect(result.siteId).toBe('MLA')
    expect(result.nickname).toBe('SOLVA.TEST')

    expect(store.savedConnections).toHaveLength(1)
    const saved = store.savedConnections[0]
    expect(saved?.accessTokenEnc.startsWith('v1.')).toBe(true)
    expect(saved?.refreshTokenEnc?.startsWith('v1.')).toBe(true)
    expect(saved?.accessTokenEnc).not.toContain('APP_USR-access-1')

    await expect(oauth.handleCallback('code-2', state)).rejects.toBeInstanceOf(
      CloudHttpError,
    )
    expect(requests.filter((url) => url.endsWith('/oauth/token'))).toHaveLength(1)
  })

  it('rota y persiste el refresh token antes de devolver el access token', async () => {
    const store = new FakeStore()
    const now = Date.now()
    const oldRefresh = 'TG-old-refresh'
    const oldAccess = 'APP_USR-old-access'

    const encrypt = (value: string, tenantId: string, purpose: 'access' | 'refresh') =>
      import('../src/lib/crypto.js').then(({ encryptToken, tokenAad }) =>
        encryptToken(value, KEY, tokenAad(tenantId, purpose)),
      )

    store.connection = {
      id: 'conn-1',
      tenant_id: TENANT,
      user_id: USER,
      site_id: 'MLA',
      ml_user_id: '12345',
      nickname: 'SOLVA.TEST',
      access_token_enc: await encrypt(oldAccess, TENANT, 'access'),
      refresh_token_enc: await encrypt(oldRefresh, TENANT, 'refresh'),
      expires_at: new Date(now - 1_000).toISOString(),
      scopes: ['offline_access', 'read', 'write'],
      last_sync_at: null,
      updated_at: new Date(now).toISOString(),
    }

    let refreshBody = ''
    const fetchFn = async (_input: string, init?: RequestInit) => {
      refreshBody = String(init?.body ?? '')
      return jsonResponse({
        access_token: 'APP_USR-access-2',
        refresh_token: 'TG-refresh-2',
        expires_in: 21_600,
      })
    }

    const oauthWithFetch = new CloudMlOAuth({
      store,
      config: config(),
      fetchFn,
      now: () => now,
    })
    const access = await oauthWithFetch.getValidAccessToken(TENANT)
    expect(access).toBe('APP_USR-access-2')
    expect(refreshBody).toContain('grant_type=refresh_token')
    expect(refreshBody).toContain(encodeURIComponent(oldRefresh))

    expect(store.rotations).toHaveLength(1)
    expect(store.connection?.refresh_token_enc).toBe(store.rotations[0]?.refreshTokenEnc)
    expect(store.connection?.access_token_enc).toBe(store.rotations[0]?.accessTokenEnc)

    const { decryptToken, tokenAad } = await import('../src/lib/crypto.js')
    expect(
      decryptToken(
        store.connection?.refresh_token_enc ?? '',
        KEY,
        tokenAad(TENANT, 'refresh'),
      ),
    ).toBe('TG-refresh-2')
  })

  it('limpia la conexión si ML responde invalid_grant', async () => {
    const store = new FakeStore()
    const now = Date.now()
    const { encryptToken, tokenAad } = await import('../src/lib/crypto.js')
    store.connection = {
      id: 'conn-1',
      tenant_id: TENANT,
      user_id: USER,
      site_id: 'MLA',
      ml_user_id: '12345',
      nickname: 'SOLVA.TEST',
      access_token_enc: encryptToken('old-access', KEY, tokenAad(TENANT, 'access')),
      refresh_token_enc: encryptToken('old-refresh', KEY, tokenAad(TENANT, 'refresh')),
      expires_at: new Date(now - 1_000).toISOString(),
      scopes: [],
      last_sync_at: null,
      updated_at: new Date(now).toISOString(),
    }

    const fetchFn = async () => jsonResponse({ error: 'invalid_grant' }, 400)
    const oauth = new CloudMlOAuth({ store, config: config(), fetchFn, now: () => now })

    await expect(oauth.getValidAccessToken(TENANT)).rejects.toMatchObject({
      status: 401,
      code: 'ml_token_expired',
    })
    expect(store.connection).toBeNull()
    expect(store.rotations).toHaveLength(0)
  })
})
