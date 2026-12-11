import { describe, expect, it } from 'vitest'
import type { AuthContext } from '../src/auth.js'
import { createCloudApp } from '../src/create-app.js'
import { parseEnv } from '../src/env.js'
import { MlApiError } from '../src/ml/client.js'
import type { MlOAuthPort } from '../src/ml/oauth.js'
import type { CloudStore } from '../src/store.js'

const auth: AuthContext = {
  accessToken: 'token',
  user: { id: 'user-1' },
  tenant: {
    id: 'tenant-1',
    name: 'Solva',
    siteId: 'MLA',
    currency: 'ARS',
    role: 'owner',
  },
  db: {} as unknown as AuthContext['db'],
}

function oauthStub(): MlOAuthPort {
  return {
    isConfigured: () => true,
    assertConfigured: () => undefined,
    buildAuthorizationUrl: async () => {
      throw new Error('no usado')
    },
    handleCallback: async () => {
      throw new Error('no usado')
    },
    getStatus: async () => ({
      connected: true,
      siteId: 'MLA',
      nickname: 'SOLVA.TEST',
      scopes: ['read'],
      tokenHealth: 'ok',
    }),
    getValidAccessToken: async () => {
      throw new MlApiError(
        403,
        'PA_UNAUTHORIZED_RESULT_FROM_POLICIES',
        'At least one policy returned UNAUTHORIZED.',
        { blocked_by: 'PolicyAgent' },
      )
    },
    refreshAccessToken: async () => 'access',
    disconnect: async () => undefined,
  }
}

function storeStub(): CloudStore {
  return {
    getConnection: async () => ({
      tenant_id: auth.tenant.id,
      ml_user_id: '1905086669',
      access_token_enc: 'enc',
    }),
  } as unknown as CloudStore
}

describe('errores de Mercado Libre', () => {
  it('un 403 de políticas se explica como falta de permisos funcionales', async () => {
    const app = createCloudApp({
      config: parseEnv({ NODE_ENV: 'test' }),
      authResolver: async () => auth,
      oauth: oauthStub(),
      store: storeStub(),
    })

    const res = await app.request('/api/ml/sync', {
      method: 'POST',
      headers: { authorization: 'Bearer token' },
    })

    expect(res.status).toBe(502)
    const body = (await res.json()) as {
      error: { code: string; message: string; details?: unknown }
    }
    expect(body.error.code).toBe('ml_forbidden')
    expect(body.error.message).toContain('permisos')
    expect(body.error.details).toEqual({ blocked_by: 'PolicyAgent' })
  })
})
