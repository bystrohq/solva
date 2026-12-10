/**
 * Room vision scanner: detects 2-4 sellable objects in a room photo, extracts REAL Sharp
 * crops from the uploaded image (never synthetic/generated images), persists room + items
 * in SQLite, and publishes SSE `item:updated` events.
 */
import { randomUUID } from 'node:crypto'
import { generateObject } from 'ai'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { z } from 'zod'
import { IdSchema, RoomItemSchema, RoomScanResultSchema } from '@vendetodo/shared'
import type { RoomItem, RoomScanResult } from '@vendetodo/shared'
import type { ScanRoomRequest, ScanRoomService } from '../contracts.js'
import { getEffectiveLlmApiKey } from '../env.js'
import type { Env } from '../env.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import { cropObjectFromRoom, decodeAndValidateImage, saveRoomSourceImage } from './crops.js'
import type { SupportedImageMime } from './crops.js'
import { AiHttpError, isAiHttpError } from './errors.js'

export const DetectedBoundingBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.02).max(1),
  h: z.number().min(0.02).max(1),
  label: z.string().min(1).max(80),
  confidence: z.number().min(0).max(1),
})

export const DetectedObjectSchema = z.object({
  name: z.string().min(1).max(160),
  description: z.string().max(1000).optional(),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  condition: z.enum(['used']).default('used'),
  estimatedSize: z.enum(['small', 'medium', 'large']).default('medium'),
  bbox: DetectedBoundingBoxSchema,
})

export const VisionDetectionOutputSchema = z.object({
  objects: z.array(DetectedObjectSchema).min(2).max(4),
})

export type DetectedObject = z.infer<typeof DetectedObjectSchema>

export interface ObjectDetectorInput {
  buffer: Buffer
  mimeType: SupportedImageMime
  roomName?: string
}

export interface ObjectDetectorResult {
  objects: DetectedObject[]
  warnings?: string[]
}

export type ObjectDetectorFn = (input: ObjectDetectorInput) => Promise<ObjectDetectorResult>

const DEMO_FALLBACK_WARNING =
  'LLM_API_KEY no configurada: detección en modo demo local con recortes reales.'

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

function createLanguageModel(config: Env, apiKey: string) {
  if (config.LLM_PROVIDER === 'openai') {
    const openai = createOpenAI({ apiKey })
    return openai(config.LLM_MODEL)
  }
  const google = createGoogleGenerativeAI({ apiKey })
  return google(config.LLM_MODEL)
}

function buildVisionPrompt(roomName?: string): string {
  const roomContext = roomName ? `Habitación indicada por la persona: "${roomName}".\n` : ''
  return [
    'Sos el módulo de visión de VendeTodo, un marketplace de consignación de objetos usados.',
    roomContext +
      'Analizá la foto de la habitación y detectá entre 2 y 4 objetos físicos vendibles de mayor valor (muebles, electrónica, electrodomésticos, lámparas, instrumentos, decoración destacada).',
    'Reglas estrictas:',
    '- Todos los nombres, etiquetas y descripciones deben estar en español natural.',
    '- `condition` siempre debe ser "used".',
    '- `estimatedSize` debe ser "small" (cabe en caja chica), "medium" (mediano) o "large" (mueble/grande).',
    '- `bbox` debe usar coordenadas normalizadas en [0, 1] con x + w <= 1 y y + h <= 1, encuadrando con precisión el objeto real en la foto.',
    '- Incluí `brand` y `model` únicamente si son claramente visibles o identificables; si no, omitilos.',
  ].join('\n')
}

function createDefaultObjectDetector(config: Env): ObjectDetectorFn {
  return async ({ buffer, mimeType, roomName }) => {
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

    const model = createLanguageModel(config, apiKey)
    const result = await generateObject({
      model,
      schema: VisionDetectionOutputSchema,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: buildVisionPrompt(roomName) },
            { type: 'image', image: buffer, mediaType: mimeType },
          ],
        },
      ],
    })

    return { objects: result.object.objects }
  }
}

function normalizeRoomId(rawRoomId?: string): string {
  const trimmed = rawRoomId?.trim()
  if (trimmed && IdSchema.safeParse(trimmed).success) {
    return trimmed
  }
  return `room-${randomUUID().slice(0, 8)}`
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

      const roomId = normalizeRoomId(input.roomId)
      const roomName = input.roomName?.trim().slice(0, 120) || 'Habitación escaneada'

      let detection: ObjectDetectorResult
      try {
        detection = await detectObjects({ buffer, mimeType, roomName })
      } catch (err) {
        if (isAiHttpError(err)) throw err
        throw new AiHttpError(
          422,
          'vision_failed',
          'No se pudieron identificar objetos en la foto.',
          err instanceof Error ? { cause: err.message } : undefined,
        )
      }

      const usableObjects = (detection.objects ?? []).filter(
        (obj) =>
          typeof obj.name === 'string' &&
          obj.name.trim().length > 0 &&
          obj.bbox &&
          Number.isFinite(obj.bbox.x) &&
          Number.isFinite(obj.bbox.y) &&
          Number.isFinite(obj.bbox.w) &&
          Number.isFinite(obj.bbox.h),
      )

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
