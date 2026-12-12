/**
 * Cliente de la IA stateless del API cloud (`/api/ai/*`).
 *
 * La Web App en producción no tiene server local (`localhost:3456` no existe en
 * la máquina del visitante). Cuando el server no está, usamos estos endpoints
 * para que la visión y los comparables reales funcionen igual que en localhost.
 *
 * Sin cuenta ni tokens: son endpoints públicos con rate limit. Los errores se
 * lanzan como `ApiError` para que el store use la misma lógica de fallback que
 * ya tiene para el server local.
 */
import {
  EvaluationResultSchema,
  RoomScanResultSchema,
} from '@solva/shared'
import type {
  CountrySite,
  EvaluationResult,
  ItemSize,
  RoomItem,
  RoomScanResult,
} from '@solva/shared'
import { ApiError } from './api'
import { CLOUD_API_BASE } from './cloud'

export function isCloudAiAvailable(): boolean {
  return CLOUD_API_BASE.length > 0 && typeof fetch === 'function'
}

interface Parser<T> {
  safeParse(value: unknown):
    | { success: true; data: T }
    | { success: false; error: { issues: unknown[] } }
}

async function postJson<T>(
  path: string,
  body: unknown,
  schema: Parser<T>,
  timeoutMs: number,
): Promise<T> {
  if (!CLOUD_API_BASE) {
    throw new ApiError(503, 'cloud_not_configured', 'La IA en la nube no está configurada.')
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${CLOUD_API_BASE}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      let code = `http_${res.status}`
      let message = `La IA respondió con estado ${res.status}.`
      let details: unknown
      try {
        const payload = (await res.json()) as {
          error?: { code?: string; message?: string; details?: unknown }
        }
        if (payload.error?.code) code = payload.error.code
        if (payload.error?.message) message = payload.error.message
        details = payload.error?.details
      } catch {
        /* proxy sin JSON */
      }
      throw new ApiError(res.status, code, message, details)
    }

    const payload = (await res.json()) as unknown
    const parsed = schema.safeParse(payload)
    if (!parsed.success) {
      throw new ApiError(
        502,
        'invalid_response',
        'La IA devolvió una respuesta con formato inesperado.',
        parsed.error.issues.slice(0, 5),
      )
    }
    return parsed.data
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(0, 'offline', 'No pudimos conectar con la IA en la nube.')
  } finally {
    clearTimeout(timer)
  }
}

export interface CloudScanRoomInput {
  imageBase64: string
  roomId?: string
  roomName?: string
  imageWidth?: number
  imageHeight?: number
}

export function cloudScanRoom(input: CloudScanRoomInput): Promise<RoomScanResult> {
  return postJson('/api/ai/scan-room', input, RoomScanResultSchema, 65_000)
}

export interface CloudEvaluateInput {
  item: RoomItem
  site: CountrySite
  size: ItemSize
  price?: number
  packagingCost?: number
  costBasis?: number
}

export function cloudEvaluateItem(input: CloudEvaluateInput): Promise<EvaluationResult> {
  return postJson('/api/ai/evaluate', input, EvaluationResultSchema, 45_000)
}
