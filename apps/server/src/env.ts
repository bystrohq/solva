/**
 * Validated environment configuration.
 * Defaults keep local/demo/test execution working without a `.env` file.
 */
import { z } from 'zod'
import { CountrySiteSchema } from '@solva/shared'

const OptionalBoolFlagSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value, ctx): boolean | undefined => {
    if (value === undefined) return undefined
    if (typeof value === 'boolean') return value
    const normalized = value.trim().toLowerCase()
    if (normalized === '') return undefined
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0') return false
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Valor booleano inválido: "${value}" (usar "true", "1", "false" o "0").`,
    })
    return z.NEVER
  })

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SEED_DEMO: OptionalBoolFlagSchema,
  ALLOW_DEV_SIMULATE: OptionalBoolFlagSchema,
  PORT: z.coerce.number().int().min(1).max(65535).default(3456),
  /** Container/PaaS deploys set `0.0.0.0`; local stays loopback-only. */
  HOST: z.string().default('127.0.0.1'),
  PUBLIC_BASE_URL: z.string().default('http://127.0.0.1:3456'),
  /** Demo-only: public image host used when ML blocks `/pictures/items/upload`. */
  DEMO_IMAGE_HOST: z.enum(['', 'catbox']).default(''),
  /** `*` in dev/Deska because Deska panel runs with opaque origin (`Origin: null`). */
  CORS_ORIGIN: z.string().default('*'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_PATH: z.string().default('.deska-local/solva.db'),
  CROPS_DIR: z.string().default('.deska-local/crops'),

  ML_CLIENT_ID: z.string().default(''),
  ML_CLIENT_SECRET: z.string().default(''),
  ML_SITE_ID: CountrySiteSchema.default('MLA'),
  ML_REDIRECT_URI: z.string().default('https://app-solva.vercel.app/callback.html'),
  ML_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(300_000).default(8000),
  ML_ORDERS_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).max(600_000).default(30_000),
  ML_MESSAGES_POLL_INTERVAL_MS: z.coerce.number().int().min(3000).max(300_000).default(15_000),
  ML_REVIEWS_CACHE_TTL_MS: z.coerce.number().int().min(0).max(3_600_000).default(300_000),

  /** 32 bytes in base64 or hex. Empty disables OAuth persistence (demo mode). */
  TOKEN_ENCRYPTION_KEY: z.string().default(''),

  LLM_PROVIDER: z.enum(['google', 'openai']).default('google'),
  LLM_MODEL: z.string().default('gemini-3.5-flash-lite'),
  LLM_FALLBACK_MODEL: z.string().default(''),
  LLM_API_KEY: z.string().default(''),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().default(''),
  OPENAI_API_KEY: z.string().default(''),

  SEARCH_PROVIDER: z.enum(['tavily', 'serpapi']).default('tavily'),
  SEARCH_API_KEY: z.string().default(''),
  TAVILY_API_KEY: z.string().default(''),
  SERPAPI_API_KEY: z.string().default(''),
})

export type Env = z.infer<typeof EnvSchema>

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  return EnvSchema.parse(raw)
}

export const env: Env = parseEnv()

export function getEffectiveLlmApiKey(config: Env = env): string {
  if (config.LLM_API_KEY) return config.LLM_API_KEY
  if (config.LLM_PROVIDER === 'google') return config.GOOGLE_GENERATIVE_AI_API_KEY
  return config.OPENAI_API_KEY
}

export function getEffectiveSearchApiKey(config: Env = env): string {
  if (config.SEARCH_API_KEY) return config.SEARCH_API_KEY
  if (config.SEARCH_PROVIDER === 'serpapi') return config.SERPAPI_API_KEY
  return config.TAVILY_API_KEY
}

export function shouldSeedDemo(config: Env = env): boolean {
  if (config.SEED_DEMO !== undefined) return config.SEED_DEMO
  return config.NODE_ENV !== 'production'
}

export function isDevSimulateEnabled(config: Env = env): boolean {
  if (config.ALLOW_DEV_SIMULATE !== undefined) return config.ALLOW_DEV_SIMULATE
  return config.NODE_ENV !== 'production'
}

export const isDemo = !env.ML_CLIENT_ID || !env.ML_CLIENT_SECRET
