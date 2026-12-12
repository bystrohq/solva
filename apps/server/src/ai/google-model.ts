/**
 * Language-model adapter over `@solva/ai` that keeps the server's `Env`-based API.
 *
 * Google periodically retires model IDs (e.g. `gemini-2.5-flash` in December 2026).
 * The retry chain lives in the shared package; here we only resolve the API key.
 */
import type { LanguageModel } from 'ai'
import {
  GOOGLE_FALLBACK_MODEL,
  GOOGLE_FALLBACK_MODELS,
  createChatModel as createSharedChatModel,
  isRetiredGoogleModelError,
  withRetiredModelFallback as withSharedFallback,
} from '@solva/ai'
import type { Env } from '../env.js'
import { getEffectiveLlmApiKey } from '../env.js'

export { GOOGLE_FALLBACK_MODEL, GOOGLE_FALLBACK_MODELS, isRetiredGoogleModelError }

export function createChatModel(config: Env, apiKey: string, modelName: string): LanguageModel {
  return createSharedChatModel(config, apiKey, modelName)
}

export async function withRetiredModelFallback<T>(
  config: Env,
  call: (modelName: string) => Promise<T>,
): Promise<T> {
  return withSharedFallback(config, getEffectiveLlmApiKey(config), call)
}
