/**
 * Variables de entorno validadas. Falla al arrancar, no en medio de una request.
 * Todas tienen default para que `pnpm dev` funcione sin `.env` (modo demo).
 */
import { z } from 'zod'
import { CountrySiteSchema } from '@vendetodo/shared'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3456),
  /** `*` en dev: el panel de Deska corre con origen opaco (`Origin: null`). */
  CORS_ORIGIN: z.string().default('*'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_PATH: z.string().default('.deska-local/vendetodo.db'),

  ML_CLIENT_ID: z.string().default(''),
  ML_CLIENT_SECRET: z.string().default(''),
  ML_SITE_ID: CountrySiteSchema.default('MLA'),
  ML_REDIRECT_URI: z.string().default('http://localhost:3456/api/ml/callback'),

  /** 32 bytes en base64 o hex. Vacío = OAuth deshabilitado (modo demo). */
  TOKEN_ENCRYPTION_KEY: z.string().default(''),

  LLM_PROVIDER: z.enum(['google', 'openai']).default('google'),
  LLM_MODEL: z.string().default('gemini-2.5-flash'),
  LLM_API_KEY: z.string().default(''),
  SEARCH_PROVIDER: z.string().default('tavily'),
  SEARCH_API_KEY: z.string().default(''),
})

export type Env = z.infer<typeof EnvSchema>

export const env: Env = EnvSchema.parse(process.env)

export const isDemo = !env.ML_CLIENT_ID || !env.ML_CLIENT_SECRET
