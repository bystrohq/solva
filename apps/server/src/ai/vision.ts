/**
 * Room vision scanner: detects 2-4 sellable objects in a room photo, extracts REAL Sharp
 * crops from the uploaded image (never synthetic/generated images), persists room + items
 * in SQLite, and publishes SSE `item:updated` events.
 */
import { randomUUID } from 'node:crypto'
import { generateObject } from 'ai'
import sharp from 'sharp'
import { z } from 'zod'
import { IdSchema, RoomItemSchema, RoomScanResultSchema, shieldText } from '@solva/shared'
import type { BoundingBox, RoomItem, RoomScanResult } from '@solva/shared'
import type { ScanRoomRequest, ScanRoomService } from '../contracts.js'
import { getEffectiveLlmApiKey } from '../env.js'
import type { Env } from '../env.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import { cropObjectFromRoom, decodeAndValidateImage, saveRoomSourceImage } from './crops.js'
import type { SupportedImageMime } from './crops.js'
import { AiHttpError, isAiHttpError } from './errors.js'
import { createChatModel, withRetiredModelFallback } from './google-model.js'

/**
 * Detection schema is intentionally loose: Gemini sometimes returns a box slightly over
 * 1.0 or below the minimum, and rejecting the whole scan for that loses the demo. Values
 * are clamped later by `cropObjectFromRoom`.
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

export interface ObjectDetectorInput {
  buffer: Buffer
  mimeType: SupportedImageMime
  roomName?: string
  imageWidth?: number
  imageHeight?: number
}

export interface ObjectDetectorResult {
  objects: DetectedObject[]
  warnings?: string[]
}

export type ObjectDetectorFn = (input: ObjectDetectorInput) => Promise<ObjectDetectorResult>

const DEMO_FALLBACK_WARNING =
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

function buildVisionPrompt(roomName?: string, imageWidth?: number, imageHeight?: number): string {
  const safeRoomName = roomName ? shieldText(roomName, { maskMoney: false }).text : undefined
  const roomContext = safeRoomName
    ? `Habitación indicada por la persona: "${safeRoomName}".\n`
    : ''
  const sizeContext =
    imageWidth && imageHeight
      ? `La imagen mide exactamente ${imageWidth}×${imageHeight} píxeles. `
      : ''
  return [
    'Sos el módulo de visión de Solva, un marketplace de consignación de objetos usados.',
    roomContext +
      'Analizá la foto de la habitación y detectá entre 2 y 4 objetos físicos vendibles de mayor valor (muebles, electrónica, electrodomésticos, lámparas, instrumentos, decoración destacada).',
    'Reglas estrictas:',
    '- Todos los nombres, etiquetas y descripciones deben estar en español natural.',
    '- `name` es el título de la publicación en Mercado Libre: máximo 60 caracteres, claro y concreto, incluyendo marca y modelo sólo si son visibles. Ejemplo: "Sillón 3 cuerpos de pana verde".',
    '- `description` es para el comprador: 1 o 2 frases concretas con estado, material y color visibles. Sin inventar defectos ni accesorios que no se vean.',
    '- `condition` siempre debe ser "used".',
    '- `estimatedSize`: "small" si cabe en una caja chica (reloj, celular, vajilla), "medium" si es de mano o se lleva con una persona (lámpara de mesa, microondas, bici), "large" si es un mueble o pesa más de 30 kg.',
    sizeContext +
      (imageWidth && imageHeight
        ? `- \`bbox\` va en PÍXELES ABSOLUTOS de esa imagen: x,y es la esquina superior izquierda y w,h el ancho y alto. Debe cumplir 0 <= x, x + w <= ${imageWidth}, 0 <= y, y + h <= ${imageHeight}. El recorte se usa como foto de publicación, así que encuadrá sólo el objeto, sin piso, pared ni otros objetos.`
        : '- `bbox` debe usar coordenadas normalizadas en [0, 1] con x + w <= 1 y y + h <= 1, encuadrando con precisión el objeto real.'),
    '- No devuelvas dos objetos con la misma `bbox` y no marques objetos que no se vean completos o estén tapados.',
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

function createDefaultObjectDetector(config: Env): ObjectDetectorFn {
  return async ({ buffer, mimeType, roomName, imageWidth, imageHeight }) => {
    const apiKey = getEffectiveLlmApiKey(config)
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
      withRetiredModelFallback(config, async (modelName) =>
        generateObject({
          model: createChatModel(config, apiKey, modelName),
          schema: VisionDetectionOutputSchema,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: buildVisionPrompt(roomName, imageWidth, imageHeight) + promptSuffix,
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

function normalizeRoomId(rawRoomId?: string): string {
  const trimmed = rawRoomId?.trim()
  if (trimmed && IdSchema.safeParse(trimmed).success) {
    return trimmed
  }
  return `room-${randomUUID().slice(0, 8)}`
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
  return Math.max(0, Math.min(1, box.x + box.w) - box.x) * Math.max(0, Math.min(1, box.y + box.h) - box.y)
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
function isUsableDetection(box: BoundingBox, accepted: readonly BoundingBox[]): boolean {
  if (box.w < 0.04 || box.h < 0.04) return false
  if (bboxArea(box) < 0.008) return false
  return !accepted.some((other) => bboxIoU(box, other) > 0.9)
}

export interface VisionServiceDeps {
  store: ServerStore
  config: Env
  detectObjects?: ObjectDetectorFn
}

export function createVisionService(deps: VisionServiceDeps): ScanRoomService {
  const { store, config } = deps
  const detectObjects = deps.detectObjects ?? createDefaultObjectDetector(config)

  return {
    async scanRoom(input: ScanRoomRequest): Promise<RoomScanResult> {
      const { buffer, mimeType } = decodeAndValidateImage(input.imageBase64, input.mimeType)

      let imageWidth: number | undefined
      let imageHeight: number | undefined
      try {
        const metadata = await sharp(buffer).metadata()
        imageWidth = metadata.width
        imageHeight = metadata.height
      } catch {
        // Sharp validation already passed; dimensions are an optimization for bbox units.
      }

      const roomId = normalizeRoomId(input.roomId)
      const roomName = input.roomName?.trim().slice(0, 120) || 'Habitación escaneada'

      let detection: ObjectDetectorResult
      try {
        detection = await detectObjects({ buffer, mimeType, roomName, imageWidth, imageHeight })
      } catch (err) {
        if (isAiHttpError(err)) throw err
        throw new AiHttpError(
          422,
          'vision_failed',
          'No se pudieron identificar objetos en la foto.',
          err instanceof Error ? { cause: err.message } : undefined,
        )
      }

      const acceptedBoxes: BoundingBox[] = []
      const usableObjects: Array<DetectedObject & { bbox: BoundingBox }> = []
      for (const obj of detection.objects ?? []) {
        if (!obj || typeof obj.name !== 'string' || !obj.name.trim() || !obj.bbox) continue
        const bbox = normalizeDetectedBoundingBox(obj.bbox, imageWidth, imageHeight)
        if (!isUsableDetection(bbox, acceptedBoxes)) continue
        acceptedBoxes.push(bbox)
        usableObjects.push({ ...obj, bbox })
      }

      if (usableObjects.length === 0) {
        throw new AiHttpError(
          422,
          'vision_failed',
          'El modelo de visión no detectó objetos vendibles en la imagen.',
        )
      }

      const now = new Date().toISOString()
      const stamp = Date.now().toString(36)

      const sourceImage = await saveRoomSourceImage(buffer, {
        cropsDir: config.CROPS_DIR,
        publicBaseUrl: config.PUBLIC_BASE_URL,
        fileStem: `${roomId}-source-${stamp}`,
      })

      store.upsertRoom({
        id: roomId,
        name: roomName,
        imageUrl: sourceImage.imageUrl,
        createdAt: now,
        updatedAt: now,
      })

      const items: RoomItem[] = []
      const warnings: string[] = [...(detection.warnings ?? [])]

      for (const detected of usableObjects.slice(0, 12)) {
        const itemId = `itm-${randomUUID().slice(0, 8)}`
        const crop = await cropObjectFromRoom(buffer, detected.bbox, {
          cropsDir: config.CROPS_DIR,
          publicBaseUrl: config.PUBLIC_BASE_URL,
          fileStem: itemId,
        })

        const itemCandidate: RoomItem = RoomItemSchema.parse({
          id: itemId,
          roomId,
          name: detected.name.trim().slice(0, 160),
          ...(detected.description?.trim()
            ? { description: detected.description.trim().slice(0, 4000) }
            : {}),
          ...(detected.brand?.trim() ? { brand: detected.brand.trim().slice(0, 80) } : {}),
          ...(detected.model?.trim() ? { model: detected.model.trim().slice(0, 80) } : {}),
          condition: detected.condition ?? 'used',
          quantity: 1,
          status: 'draft',
          bbox: crop.clampedBbox,
          imageUrl: crop.imageUrl,
          createdAt: now,
          updatedAt: now,
        })

        store.upsertItem(itemCandidate)
        publish('item:updated', { item: itemCandidate })
        items.push(itemCandidate)
      }

      return RoomScanResultSchema.parse({
        roomId,
        capturedAt: now,
        sourceImageUrl: sourceImage.imageUrl,
        items,
        warnings: warnings.map((w) => w.slice(0, 300)).slice(0, 20),
      })
    },
  }
}
