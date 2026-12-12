/**
 * Configuración validada del API cloud.
 *
 * Nada de secretos tiene default: si falta, el endpoint que lo necesita
 * responde 503 `cloud_not_configured` en vez de arrancar en un modo inseguro.
 */
import { z } from 'zod'
import { CountrySiteSchema } from '@solva/shared'
import { decodeKey } from './lib/crypto.js'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3457),
  HOST: z.string().default('127.0.0.1'),
  PUBLIC_BASE_URL: z.string().default('http://127.0.0.1:3457'),
  APP_BASE_URL: z.string().default('https://app-solva.vercel.app'),
  CORS_ORIGINS: z
    .string()
    .default(
      'http://127.0.0.1:5180,http://localhost:5180,https://app-solva.vercel.app',
    ),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),

  ML_CLIENT_ID: z.string().default(''),
  ML_CLIENT_SECRET: z.string().default(''),
  ML_SITE_ID: CountrySiteSchema.default('MLA'),
  ML_REDIRECT_URI: z.string().default('https://api-solva.vercel.app/api/ml/callback'),

  /** 32 bytes en base64 o hex. Cifra tokens ML y firma tickets SSE. */
  TOKEN_ENCRYPTION_KEY: z.string().default(''),
  CLOUD_EVENT_POLL_MS: z.coerce.number().int().min(500).max(30_000).default(3000),
  CLOUD_SSE_TICKET_TTL_MS: z.coerce.number().int().min(5_000).max(300_000).default(60_000),

  /** IA stateless para la Web App en producción (sin server local). */
  LLM_PROVIDER: z.enum(['google', 'openai']).default('google'),
  LLM_MODEL: z.string().default('gemini-3.5-flash-lite'),
  LLM_FALLBACK_MODEL: z.string().default(''),
  LLM_API_KEY: z.string().default(''),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().default(''),
  OPENAI_API_KEY: z.string().default(''),
  /** Google Cloud Vision (Web Detection) para identificar marca/modelo. */
  GOOGLE_VISION_API_KEY: z.string().default(''),

  SEARCH_PROVIDER: z.enum(['tavily', 'serpapi']).default('tavily'),
  SEARCH_API_KEY: z.string().default(''),
  TAVILY_API_KEY: z.string().default(''),
  SERPAPI_API_KEY: z.string().default(''),

  /** Límites por IP de los endpoints públicos de IA. */
  CLOUD_AI_SCAN_LIMIT: z.coerce.number().int().min(1).max(10_000).default(20),
  CLOUD_AI_EVALUATE_LIMIT: z.coerce.number().int().min(1).max(10_000).default(60),
  CLOUD_AI_RATE_WINDOW_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(600_000),
})

export type Env = z.infer<typeof EnvSchema>

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  return EnvSchema.parse(raw)
}

export const env: Env = parseEnv()

export function isSupabaseConfigured(config: Env): boolean {
  return Boolean(
    config.SUPABASE_URL.trim() &&
      config.SUPABASE_ANON_KEY.trim() &&
      config.SUPABASE_SERVICE_ROLE_KEY.trim(),
  )
}

export function isMlConfigured(config: Env): boolean {
  return Boolean(
    config.ML_CLIENT_ID.trim() &&
      config.ML_CLIENT_SECRET.trim() &&
      config.TOKEN_ENCRYPTION_KEY.trim(),
  )
}

export function allowedOrigins(config: Env): string[] {
  return config.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
}

export function getEffectiveLlmApiKey(config: Env): string {
  if (config.LLM_API_KEY) return config.LLM_API_KEY
  if (config.LLM_PROVIDER === 'google') return config.GOOGLE_GENERATIVE_AI_API_KEY
  return config.OPENAI_API_KEY
}

export function getEffectiveSearchApiKey(config: Env): string {
  if (config.SEARCH_API_KEY) return config.SEARCH_API_KEY
  if (config.SEARCH_PROVIDER === 'serpapi') return config.SERPAPI_API_KEY
  return config.TAVILY_API_KEY
}

export function isCloudAiConfigured(config: Env): boolean {
  return Boolean(getEffectiveLlmApiKey(config).trim())
}

/**
 * Validates security-sensitive runtime configuration without failing when
 * secrets are intentionally omitted (e.g. unconfigured `/health` boot).
 */
export function assertCloudEnv(config: Env): void {
  if (config.TOKEN_ENCRYPTION_KEY.trim()) {
    decodeKey(config.TOKEN_ENCRYPTION_KEY)
  }

  if (config.NODE_ENV === 'production' && isMlConfigured(config)) {
    assertHttpsUrl('APP_BASE_URL', config.APP_BASE_URL)
    assertHttpsUrl('ML_REDIRECT_URI', config.ML_REDIRECT_URI)
  }
}

function assertHttpsUrl(name: string, raw: string): void {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    throw new Error(`${name} must be a valid https:// URL in production`)
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${name} must use https:// in production`)
  }
}
