import { describe, expect, it } from 'vitest'
import { createCloudApp } from '../src/create-app.js'
import { parseEnv } from '../src/env.js'
import { buildHealthResponse, defaultMlStatus } from '../src/health.js'
import type { AuthContext } from '../src/auth.js'

function testConfig() {
  return parseEnv({ NODE_ENV: 'test' })
}

describe('health cloud', () => {
  it('sin sesión reporta anonymous y ML sin conectar', () => {
    const config = testConfig()
    const now = Date.parse('2026-12-11T12:00:00.000Z')
    const body = buildHealthResponse({
      config,
      ml: defaultMlStatus(config),
      auth: 'anonymous',
      startedAt: now - 5_000,
      now,
    })

    expect(body.ok).toBe(true)
    expect(body.service).toBe('solva-cloud')
    expect(body.contract).toBe('1.0.0')
    expect(body.uptimeSec).toBe(5)
    expect(body.supabase.configured).toBe(false)
    expect(body.ml.connected).toBe(false)
    expect(body.auth).toBe('anonymous')
  })

  it('con sesión reporta el estado ML del tenant', async () => {
    const config = testConfig()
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
    const app = createCloudApp({
      config,
      authResolver: async () => auth,
      oauth: {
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
        getValidAccessToken: async () => 'access',
        refreshAccessToken: async () => 'access',
        disconnect: async () => undefined,
        isConfigured: () => true,
      },
      now: () => Date.parse('2026-12-11T12:00:00.000Z'),
      startedAt: Date.parse('2026-12-11T11:59:00.000Z'),
    })

    const res = await app.request('/health', {
      headers: { authorization: 'Bearer token' },
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      auth: string
      ml: { connected: boolean; nickname?: string }
    }
    expect(body.auth).toBe('authenticated')
    expect(body.ml.connected).toBe(true)
    expect(body.ml.nickname).toBe('SOLVA.TEST')
  })

  it('GET /health responde 200 sin Supabase configurado', async () => {
    const app = createCloudApp({ config: testConfig() })
    const res = await app.request('/health')
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      service: string
      supabase: { configured: boolean }
      auth: string
    }
    expect(body.service).toBe('solva-cloud')
    expect(body.supabase.configured).toBe(false)
    expect(body.auth).toBe('anonymous')
  })
})
