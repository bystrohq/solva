/**
 * Room vision scanner (server local): detects 2-4 sellable objects in a room photo,
 * extracts REAL Sharp crops from the uploaded image (never synthetic/generated images),
 * persists room + items in SQLite and publishes SSE `item:updated` events.
 *
 * The detector prompt and bbox normalization live in `@solva/ai` so the cloud API
 * returns exactly the same detections.
 */
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { IdSchema, RoomItemSchema, RoomScanResultSchema } from '@solva/shared'
import type { RoomItem, RoomScanResult } from '@solva/shared'
import {
  DetectedBoundingBoxSchema,
  DetectedObjectSchema,
  VisionDetectionOutputSchema,
  createVisionDetector,
  normalizeDetectedBoundingBox,
  usableDetections,
  type DetectedObject,
  type ObjectDetectorFn,
  type ObjectDetectorInput,
  type ObjectDetectorResult,
} from '@solva/ai'
import type { ScanRoomRequest, ScanRoomService } from '../contracts.js'
import { getEffectiveLlmApiKey } from '../env.js'
import type { Env } from '../env.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import { cropObjectFromRoom, decodeAndValidateImage, saveRoomSourceImage } from './crops.js'
import { AiHttpError, isAiHttpError } from './errors.js'

export {
  DetectedBoundingBoxSchema,
  DetectedObjectSchema,
  VisionDetectionOutputSchema,
  normalizeDetectedBoundingBox,
}
export type { DetectedObject, ObjectDetectorInput, ObjectDetectorResult, ObjectDetectorFn }

export interface VisionServiceDeps {
  store: ServerStore
  config: Env
  detectObjects?: ObjectDetectorFn
}

function createDefaultObjectDetector(config: Env): ObjectDetectorFn {
  return createVisionDetector({
    LLM_PROVIDER: config.LLM_PROVIDER,
    LLM_MODEL: config.LLM_MODEL,
    LLM_FALLBACK_MODEL: config.LLM_FALLBACK_MODEL,
    apiKey: getEffectiveLlmApiKey(config),
  })
}

function normalizeRoomId(rawRoomId?: string): string {
  const trimmed = rawRoomId?.trim()
  if (trimmed && IdSchema.safeParse(trimmed).success) {
    return trimmed
  }
  return `room-${randomUUID().slice(0, 8)}`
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

      const usableObjects = usableDetections(detection.objects ?? [], imageWidth, imageHeight)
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

      // La foto nueva reemplaza los objetos de la anterior. Sin esto la sala
      // acumula bbox de fotos viejas y dibuja recuadros donde no hay nada.
      // No hay evento `item:removed` en el contrato: el cliente se resincroniza
      // con el siguiente `item:updated`.
      store.deleteStaleScanItems(roomId)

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
