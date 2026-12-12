/**
 * Language-model construction with a safety net for retired Google models.
 *
 * Google periodically retires model IDs (e.g. `gemini-2.5-flash` started returning 404
 * in December 2026). When that happens the whole vision/negotiation pipeline must keep
 * working, so every Google call is retried on the current lightweight fallbacks.
 */
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModel } from 'ai'

export const GOOGLE_FALLBACK_MODEL = 'gemini-3.5-flash'
export const GOOGLE_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'] as const

export interface AiModelConfig {
  LLM_PROVIDER: 'google' | 'openai'
  LLM_MODEL: string
  LLM_FALLBACK_MODEL?: string
}

export function isRetiredGoogleModelError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { statusCode?: number; message?: string; responseBody?: string }
  if (err.statusCode === 404) return true
  const msg = `${err.message ?? ''} ${err.responseBody ?? ''}`.toLowerCase()
  return msg.includes('no longer available') || msg.includes('not found for api version')
}

export function createChatModel(
  config: AiModelConfig,
  apiKey: string,
  modelName: string,
): LanguageModel {
  return config.LLM_PROVIDER === 'openai'
    ? createOpenAI({ apiKey })(modelName)
    : createGoogleGenerativeAI({ apiKey })(modelName)
}

/**
 * Runs `call` with the configured model and, if Google retired it, walks a deduplicated
 * fallback chain (`LLM_MODEL`, optional `LLM_FALLBACK_MODEL`, `GOOGLE_FALLBACK_MODELS`).
 * Non-404 errors (e.g. 429/500) and OpenAI errors are rethrown immediately.
 */
export async function withRetiredModelFallback<T>(
  config: AiModelConfig,
  apiKey: string,
  call: (modelName: string) => Promise<T>,
): Promise<T> {
  if (config.LLM_PROVIDER !== 'google') {
    return await call(config.LLM_MODEL)
  }

  const customFallback = (config.LLM_FALLBACK_MODEL ?? '').trim()
  const candidates = Array.from(
    new Set(
      [
        config.LLM_MODEL.trim(),
        ...(customFallback ? [customFallback] : []),
        ...GOOGLE_FALLBACK_MODELS,
      ].filter((model) => model.length > 0),
    ),
  )

  let lastError: unknown
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i]!
    try {
      return await call(candidate)
    } catch (error) {
      lastError = error
      const hasNext = i + 1 < candidates.length
      if (!hasNext || !isRetiredGoogleModelError(error)) {
        throw error
      }
    }
  }

  throw lastError
}
