/**
 * Room vision detector: asks Gemini (or the configured LLM) for 2-4 sellable objects
 * with bounding boxes. Stateless on purpose: the server persists rooms/crops, the
 * cloud API only returns the detection so both surfaces share one prompt and one
 * bbox normalization.
 */
import { generateObject } from 'ai'
import { z } from 'zod'
import { shieldText } from '@solva/shared'
import type { BoundingBox } from '@solva/shared'
import { AiHttpError } from './errors.js'
import { createChatModel, withRetiredModelFallback, type AiModelConfig } from './model.js'

/**
 * Detection schema is intentionally loose: Gemini sometimes returns a box slightly over
 * 1.0 or below the minimum, and rejecting the whole scan for that loses the demo. Values
 * are clamped later by `normalizeDetectedBoundingBox` / crop code.
 */
export const DetectedBoundingBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  label: z.string().max(200).optional(),
  confidence: z.number().optional(),
})

export const DetectedObjectSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  brand: z.string().optional(),
  model: z.string().optional(),
  condition: z.enum(['used', 'new']).default('used'),
  estimatedSize: z.string().optional(),
  bbox: DetectedBoundingBoxSchema,
})

export const VisionDetectionOutputSchema = z.object({
  objects: z.array(DetectedObjectSchema).min(1).max(6),
})

export type DetectedObject = z.infer<typeof DetectedObjectSchema>

export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp'

export interface ObjectDetectorInput {
  buffer: Uint8Array
  mimeType: SupportedImageMime
  roomName?: string
  imageWidth?: number
  imageHeight?: number
  /**
   * Pista de Google Vision Web Detection ("Mateando Bolso Matero Ibiza").
   * Ayuda al modelo a poner marca y modelo en vez de una descripción genérica.
   */
  hint?: string
}

export interface ObjectDetectorResult {
  objects: DetectedObject[]
  warnings?: string[]
}

export type ObjectDetectorFn = (input: ObjectDetectorInput) => Promise<ObjectDetectorResult>

export const DEMO_FALLBACK_WARNING =
  'LLM_API_KEY no configurada: detección en modo demo local con recortes reales.'

const VISION_TIMEOUT_MS = 20_000

const DEMO_FALLBACK_OBJECTS: readonly DetectedObject[] = [
  {
    name: 'Sillón de 3 cuerpos',
    description: 'Sillón tapizado usado en buen estado general, ideal para living.',
    condition: 'used',
    estimatedSize: 'large',
    bbox: { x: 0.05, y: 0.34, w: 0.42, h: 0.5, label: 'sillón', confidence: 0.84 },
  },
  {
    name: 'Lámpara de pie',
    description: 'Lámpara de pie metálica con pantalla, funcionando correctamente.',
    condition: 'used',
    estimatedSize: 'medium',
    bbox: { x: 0.51, y: 0.14, w: 0.18, h: 0.68, label: 'lámpara', confidence: 0.81 },
  },
  {
    name: 'Mesa auxiliar de madera',
    description: 'Mesa auxiliar compacta de madera en buen estado.',
    condition: 'used',
    estimatedSize: 'medium',
    bbox: { x: 0.72, y: 0.44, w: 0.23, h: 0.42, label: 'mesa auxiliar', confidence: 0.79 },
  },
]

export function buildVisionPrompt(
  roomName?: string,
  imageWidth?: number,
  imageHeight?: number,
  hint?: string,
): string {
  const safeRoomName = roomName ? shieldText(roomName, { maskMoney: false }).text : undefined
  const roomContext = safeRoomName ? `Habitación indicada por la persona: "${safeRoomName}".\n` : ''
  const hintContext = hint
    ? `Google Lens sugiere que en la foto aparece: "${hint}". Usalo como pista para marca y modelo, pero no lo repitas si no coincide con lo que ves.\n`
    : ''
  const sizeContext =
    imageWidth && imageHeight
      ? `La imagen mide exactamente ${imageWidth}×${imageHeight} píxeles. `
      : ''
  return [
    'Sos el módulo de visión de Solva, un marketplace de consignación de objetos usados.',
    roomContext +
      hintContext +
      'Analizá la foto de la habitación y detectá entre 2 y 4 objetos físicos vendibles de mayor valor (muebles, electrónica, electrodomésticos, lámparas, instrumentos, decoración destacada).',
    'Reglas estrictas:',
    '- ANTES de describir, leé los logos, etiquetas, estampados y grabados visibles (correas, parches, placas, etiquetas interiores). Si ves una marca, escribila en `brand` con su grafía real, aunque esté en diagonal o en una foto de uso.',
    '- Si el objeto es un modelo reconocible de esa marca (por forma, logo o diseño), escribí el nombre del modelo en `model` (por ejemplo "Ibiza", "Nitro 5", "WH-1000XM4"). Si no estás seguro, omití `model`: no inventes.',
    '- `name` es el título de la publicación en Mercado Libre: máximo 60 caracteres, y debe empezar por marca y modelo cuando los conozcas (ejemplo: "Mateando Bolso Matero Ibiza"). Sin colores ni adjetivos vacíos.',
    '- Todos los nombres, etiquetas y descripciones deben estar en español natural.',
    '- `description` es para el comprador: 1 o 2 frases concretas con estado, material y color visibles. Sin inventar defectos ni accesorios que no se vean.',
    '- `condition` siempre debe ser "used".',
    '- `estimatedSize`: "small" si cabe en una caja chica (reloj, celular, vajilla), "medium" si es de mano o se lleva con una persona (lámpara de mesa, microondas, bici), "large" si es un mueble o pesa más de 30 kg.',
    sizeContext +
      (imageWidth && imageHeight
        ? `- \`bbox\` va en PÍXELES ABSOLUTOS de esa imagen: x,y es la esquina superior izquierda y w,h el ancho y alto. Debe cumplir 0 <= x, x + w <= ${imageWidth}, 0 <= y, y + h <= ${imageHeight}. El recorte se usa como foto de publicación, así que encuadrá sólo el objeto, sin piso, pared ni otros objetos.`
        : '- `bbox` debe usar coordenadas normalizadas en [0, 1] con x + w <= 1 y y + h <= 1, encuadrando con precisión el objeto real.'),
    '- No devuelvas dos objetos con la misma `bbox` y no marques objetos que no se vean completos o estén tapados.',
    '- No marques lo que se ve DENTRO de una pantalla, un cuadro, un póster o una foto impresa: es parte de ese objeto, no un objeto vendible aparte.',
    '- Si dudás de qué es algo, no lo marques. Es peor un objeto inventado que un objeto faltante.',
    '- Incluí `brand` y `model` únicamente si son claramente visibles o identificables; si no, omitilos.',
  ].join('\n')
}

const CORRECTIVE_BBOX_INSTRUCTION =
  '\nIMPORTANTE: la respuesta anterior quedó fuera del encuadre. Devolvé `bbox` en píxeles absolutos de la imagen: x,y = esquina superior izquierda, w,h = ancho y alto. Cumplí 0 <= x, x + w <= ancho, 0 <= y, y + h <= alto y no uses porcentajes.'

function hasPlausibleBoxes(
  objects: readonly DetectedObject[],
  imageWidth?: number,
  imageHeight?: number,
): boolean {
  return objects.some((obj) => {
    if (!obj.bbox) return false
    const box = normalizeDetectedBoundingBox(obj.bbox, imageWidth, imageHeight)
    return box.w >= 0.04 && box.h >= 0.04 && box.w * box.h >= 0.008
  })
}

export interface VisionDetectorConfig extends AiModelConfig {
  apiKey: string
}

/**
 * Production detector. Without an API key it returns the demo objects plus a warning
 * so the caller can keep the scan flow alive (local demo) instead of failing.
 */
export function createVisionDetector(config: VisionDetectorConfig): ObjectDetectorFn {
  const apiKey = config.apiKey.trim()
  return async ({ buffer, mimeType, roomName, imageWidth, imageHeight, hint }) => {
    if (!apiKey) {
      return {
        objects: DEMO_FALLBACK_OBJECTS.map((obj) => ({
          ...obj,
          bbox: { ...obj.bbox },
        })),
        warnings: [DEMO_FALLBACK_WARNING],
      }
    }

    const runDetection = async (promptSuffix = '') =>
      withRetiredModelFallback(config, apiKey, async (modelName) =>
        generateObject({
          model: createChatModel(config, apiKey, modelName),
          schema: VisionDetectionOutputSchema,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: buildVisionPrompt(roomName, imageWidth, imageHeight, hint) + promptSuffix,
                },
                { type: 'image', image: buffer, mediaType: mimeType },
              ],
            },
          ],
          abortSignal: AbortSignal.timeout(VISION_TIMEOUT_MS),
          temperature: 0.1,
        }),
      )

    const first = await runDetection()
    if (hasPlausibleBoxes(first.object.objects, imageWidth, imageHeight)) {
      return { objects: first.object.objects }
    }

    // Flash-lite occasionally ignores the unit contract; one corrective pass recovers
    // the scan instead of failing the demo with a valid image.
    const retry = await runDetection(CORRECTIVE_BBOX_INSTRUCTION)
    return {
      objects: retry.object.objects,
      warnings: ['Se repitió la detección para corregir los bounding boxes.'],
    }
  }
}

/**
 * Gemini is inconsistent about coordinate units even when the prompt asks for 0–1:
 * the same schema has produced 0–1 fractions, 0–100 percentages and 0–1000 grids.
 * Normalize deterministically instead of letting the crop clamp turn boxes into slivers.
 */
export function normalizeDetectedBoundingBox(
  raw: {
    x: number
    y: number
    w: number
    h: number
    label?: string
    confidence?: number
  },
  imageWidth?: number,
  imageHeight?: number,
): BoundingBox {
  const safe = (value: number): number => (Number.isFinite(value) ? Math.max(0, value) : 0)
  const x = safe(raw.x)
  const y = safe(raw.y)
  const w = safe(raw.w)
  const h = safe(raw.h)

  const maxCoord = Math.max(x + w, y + h)
  const scaleBox = (scale: number) => ({ x: x / scale, y: y / scale, w: w / scale, h: h / scale })

  // Gemini is inconsistent about units. Try them in order and keep the first box that
  // lands inside the frame with at least a sellable area (0.8% of the photo).
  const candidates: Array<{ x: number; y: number; w: number; h: number }> = []
  if (imageWidth && imageHeight && imageWidth > 1 && imageHeight > 1) {
    candidates.push({
      x: x / imageWidth,
      y: y / imageHeight,
      w: w / imageWidth,
      h: h / imageHeight,
    })
  }
  if (maxCoord > 1.05) {
    candidates.push(scaleBox(100), scaleBox(1000))
  }
  candidates.push(scaleBox(1))

  const fits = (box: { x: number; y: number; w: number; h: number }): boolean =>
    box.x + box.w <= 1.02 && box.y + box.h <= 1.02 && box.w >= 0 && box.h >= 0

  let box = scaleBox(1)
  for (const candidate of candidates) {
    if (fits(candidate) && candidate.w * candidate.h >= 0.008) {
      box = candidate
      break
    }
  }

  const nx = Math.min(0.95, Math.max(0, box.x))
  const ny = Math.min(0.95, Math.max(0, box.y))
  const nw = Math.min(1 - nx, Math.max(0, box.w))
  const nh = Math.min(1 - ny, Math.max(0, box.h))

  return {
    x: Math.round(nx * 10_000) / 10_000,
    y: Math.round(ny * 10_000) / 10_000,
    w: Math.round(nw * 10_000) / 10_000,
    h: Math.round(nh * 10_000) / 10_000,
    ...(raw.label?.trim() ? { label: raw.label.trim().slice(0, 80) } : {}),
    ...(raw.confidence !== undefined && Number.isFinite(raw.confidence)
      ? { confidence: Math.min(1, Math.max(0, raw.confidence)) }
      : {}),
  }
}

function bboxArea(box: BoundingBox): number {
  return (
    Math.max(0, Math.min(1, box.x + box.w) - box.x) *
    Math.max(0, Math.min(1, box.y + box.h) - box.y)
  )
}

function bboxIoU(a: BoundingBox, b: BoundingBox): number {
  const left = Math.max(a.x, b.x)
  const top = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.w, b.x + b.w)
  const bottom = Math.min(a.y + a.h, b.y + b.h)
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top)
  const union = bboxArea(a) + bboxArea(b) - intersection
  return union > 0 ? intersection / union : 0
}

/** Sellable crops need enough area and cannot be near-duplicates of an accepted box. */
export function isUsableDetection(box: BoundingBox, accepted: readonly BoundingBox[]): boolean {
  if (box.w < 0.04 || box.h < 0.04) return false
  if (bboxArea(box) < 0.008) return false
  return !accepted.some((other) => bboxIoU(box, other) > 0.9)
}

/**
 * Normalizes a raw detection into the usable subset with bounding boxes in the frame.
 * Shared by the server (which then crops) and the cloud API (which returns JSON).
 *
 * Also drops "objects" that live inside a bigger one: the model sometimes marks what
 * is shown on a laptop screen or inside a picture frame ("Bumper family holiday") as
 * a sellable item. A box mostly contained in another box is part of that object.
 */
export function usableDetections(
  objects: readonly DetectedObject[],
  imageWidth?: number,
  imageHeight?: number,
): Array<DetectedObject & { bbox: BoundingBox }> {
  const acceptedBoxes: BoundingBox[] = []
  const usable: Array<DetectedObject & { bbox: BoundingBox }> = []
  for (const obj of objects) {
    if (!obj || typeof obj.name !== 'string' || !obj.name.trim() || !obj.bbox) continue
    const bbox = normalizeDetectedBoundingBox(obj.bbox, imageWidth, imageHeight)
    if (!isUsableDetection(bbox, acceptedBoxes)) continue
    // Contenido dentro de otro objeto (pantalla, cuadro, foto impresa): no se vende aparte.
    const contained = acceptedBoxes.some((other) => containmentRatio(bbox, other) > 0.7)
    if (contained) continue
    acceptedBoxes.push(bbox)
    usable.push({ ...obj, bbox })
  }
  return usable
}

/** Qué porción de `inner` cae dentro de `outer`. */
function containmentRatio(inner: BoundingBox, outer: BoundingBox): number {
  const left = Math.max(inner.x, outer.x)
  const top = Math.max(inner.y, outer.y)
  const right = Math.min(inner.x + inner.w, outer.x + outer.w)
  const bottom = Math.min(inner.y + inner.h, outer.y + outer.h)
  const overlap = Math.max(0, right - left) * Math.max(0, bottom - top)
  const area = inner.w * inner.h
  return area > 0 ? overlap / area : 0
}

/** Sniffs the magic bytes of a base64 image so the API never trusts `mimeType` blindly. */
export function decodeImageBase64(
  imageBase64: string,
  options: { maxBytes?: number } = {},
): { buffer: Buffer; mimeType: SupportedImageMime } {
  const maxBytes = options.maxBytes ?? 3_000_000
  const trimmed = imageBase64.trim()
  if (!trimmed) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen está vacía.')
  }
  const buffer = Buffer.from(trimmed, 'base64')
  if (buffer.byteLength === 0) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen no es base64 válido.')
  }
  if (buffer.byteLength > maxBytes) {
    throw new AiHttpError(413, 'image_too_large', 'La foto supera el tamaño máximo aceptado.')
  }

  const isJpeg = buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  const isPng =
    buffer.length > 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  const isWebp =
    buffer.length > 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'

  if (!isJpeg && !isPng && !isWebp) {
    throw new AiHttpError(400, 'invalid_image', 'El archivo no es una imagen JPG, PNG o WEBP válida.')
  }

  return { buffer, mimeType: isJpeg ? 'image/jpeg' : isPng ? 'image/png' : 'image/webp' }
}
