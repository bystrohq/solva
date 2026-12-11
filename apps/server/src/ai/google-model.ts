/**
 * Shared language-model construction with a safety net for retired Google models.
 *
 * Google periodically retires model IDs (e.g. `gemini-2.5-flash` started returning 404
 * in December 2026). When that happens the whole vision/negotiation pipeline must keep
 * working, so every Google call is retried once on the current lightweight fallback.
 */
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModel } from 'ai'
import type { Env } from '../env.js'

export const GOOGLE_FALLBACK_MODEL = 'gemini-3.5-flash-lite'

export function isRetiredGoogleModelError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { statusCode?: number; message?: string; responseBody?: string }
  if (err.statusCode === 404) return true
  const msg = `${err.message ?? ''} ${err.responseBody ?? ''}`.toLowerCase()
  return msg.includes('no longer available') || msg.includes('not found for api version')
}

export function createChatModel(config: Env, apiKey: string, modelName: string): LanguageModel {
  return config.LLM_PROVIDER === 'openai'
    ? createOpenAI({ apiKey })(modelName)
    : createGoogleGenerativeAI({ apiKey })(modelName)
}

/**
 * Runs `call` with the configured model and, if Google retired it, retries once with
 * `GOOGLE_FALLBACK_MODEL`. OpenAI errors are never masked by a model swap.
 */
export async function withRetiredModelFallback<T>(
  config: Env,
  call: (modelName: string) => Promise<T>,
): Promise<T> {
  try {
    return await call(config.LLM_MODEL)
  } catch (error) {
    if (
      config.LLM_PROVIDER === 'google' &&
      config.LLM_MODEL !== GOOGLE_FALLBACK_MODEL &&
      isRetiredGoogleModelError(error)
    ) {
      return await call(GOOGLE_FALLBACK_MODEL)
    }
    throw error
  }
}
