/**
 * Google Cloud Vision `WEB_DETECTION` — lo más parecido a Google Lens que hay con API.
 *
 * No da precios: da una etiqueta ("Mateando Bolso Matero Ibiza"), entidades y páginas
 * donde aparece la imagen. Eso resuelve el problema real de la tasación: el modelo de
 * visión describe "bolso matero negro", y con "Mateando Bolso Matero Ibiza" la búsqueda
 * de comparables deja de ser genérica.
 *
 * Se llama una sola vez por escaneo (una imagen = una unidad del cupo gratis).
 */
import type { FetchLike } from './search.js'

export interface VisionIdentification {
  /** Etiqueta corta de Google, si la hay. Es la mejor pista para buscar el modelo. */
  label?: string
  /** Entidades web ordenadas por relevancia (marcas, productos, tiendas). */
  entities: string[]
}

interface WebDetectionResponse {
  responses?: Array<{
    webDetection?: {
      bestGuessLabels?: Array<{ label?: string }>
      webEntities?: Array<{ description?: string; score?: number }>
    }
    error?: { message?: string }
  }>
}

const VISION_ENDPOINT = 'https://vision.googleapis.com/v1/images:annotate'

/**
 * Devuelve la identificación de la imagen o `null` si no hay clave o el servicio falla.
 * Nunca lanza: la tasación no puede caerse porque Lens no contestó.
 */
export async function identifyWithWebDetection(
  image: Buffer,
  options: { apiKey: string; fetchFn?: FetchLike; timeoutMs?: number },
): Promise<VisionIdentification | null> {
  const apiKey = options.apiKey.trim()
  if (!apiKey) return null

  const fetchImpl: FetchLike = options.fetchFn ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8_000)

  try {
    const response = await fetchImpl(`${VISION_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        requests: [
          {
            image: { content: image.toString('base64') },
            features: [{ type: 'WEB_DETECTION', maxResults: 10 }],
          },
        ],
      }),
    })

    if (!response.ok) return null
    const payload = (await response.json()) as WebDetectionResponse
    const result = payload.responses?.[0]
    if (!result || result.error) return null

    const label = result.webDetection?.bestGuessLabels?.[0]?.label?.trim()
    const entities = (result.webDetection?.webEntities ?? [])
      .filter((entity) => entity.description && entity.description.trim().length >= 3)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .map((entity) => entity.description!.trim())
      .slice(0, 6)

    if (!label && entities.length === 0) return null
    return { ...(label ? { label } : {}), entities }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Pista de una línea para el prompt de visión, o null si no hay nada útil. */
export function visionHintFor(identification: VisionIdentification | null): string | null {
  if (!identification) return null
  const parts = [
    identification.label,
    ...identification.entities.slice(0, 3),
  ].filter((part): part is string => Boolean(part))
  if (parts.length === 0) return null
  return parts.join(' · ').slice(0, 240)
}
