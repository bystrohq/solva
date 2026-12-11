import { CONTRACT_VERSION } from '@solva/shared'
import type { CloudHealthResponse, MlConnectionStatus } from '@solva/shared'
import type { Env } from './env.js'
import { isMlConfigured, isSupabaseConfigured } from './env.js'

export function defaultMlStatus(config: Env): MlConnectionStatus {
  return {
    connected: false,
    siteId: config.ML_SITE_ID,
    scopes: [],
    tokenHealth: isMlConfigured(config) ? 'expired' : 'missing',
  }
}

export function buildHealthResponse(input: {
  config: Env
  ml: MlConnectionStatus
  auth: 'anonymous' | 'authenticated'
  startedAt: number
  now: number
}): CloudHealthResponse {
  return {
    ok: true,
    service: 'solva-cloud',
    contract: CONTRACT_VERSION,
    uptimeSec: Math.max(0, Math.round((input.now - input.startedAt) / 1000)),
    supabase: { configured: isSupabaseConfigured(input.config) },
    ml: input.ml,
    auth: input.auth,
    now: new Date(input.now).toISOString(),
  }
}
