/**
 * IA stateless del API cloud: visión de habitación y tasación con comparables web.
 *
 * Existe porque la Web App de producción no tiene server local: hasta ahora caía a
 * detección TFJS + precios hardcodeados. Estos endpoints usan exactamente el mismo
 * motor (`@solva/ai`) que el server local, así que la misma foto da el mismo
 * resultado en localhost y en app-solva.vercel.app.
 *
 * No persiste nada (no hay tenant ni SQLite): devuelve ítems con `bbox` para que el
 * cliente dibuje los recuadros sobre su propia foto.
 */
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  CountrySiteSchema,
  EvaluationResultSchema,
  IdSchema,
  ItemConditionSchema,
  RoomItemSchema,
  RoomScanResultSchema,
} from '@solva/shared'
import type { CountrySite, EvaluationResult, ItemSize, PriceComp, RoomItem, RoomScanResult } from '@solva/shared'
import {
  AiHttpError,
  createVisionDetector,
  decodeImageBase64,
  evaluateWithComparables,
  identifyWithWebDetection,
  searchUsedComparables,
  usableDetections,
  visionHintFor,
  type ObjectDetectorFn,
  type SearchCompsFn,
} from '@solva/ai'
import { getEffectiveLlmApiKey, getEffectiveSearchApiKey, type Env } from './env.js'

/** Vercel rechaza cuerpos > ~4.5 MB; el cliente comprime antes de mandar. */
export const MAX_CLOUD_IMAGE_BYTES = 3_000_000

const ItemSizeSchema = z.enum(['small', 'medium', 'large'])

export const CloudAiScanRoomInputSchema = z.object({
  imageBase64: z.string().min(32).max(4_500_000),
  roomId: IdSchema.optional(),
  roomName: z.string().max(120).optional(),
  imageWidth: z.number().int().min(1).max(20_000).optional(),
  imageHeight: z.number().int().min(1).max(20_000).optional(),
})
export type CloudAiScanRoomInput = z.infer<typeof CloudAiScanRoomInputSchema>

export const CloudAiEvaluateInputSchema = z.object({
  item: RoomItemSchema,
  site: CountrySiteSchema.optional(),
  /** Precio que cargó la persona. El sugerido sigue saliendo de la mediana. */
  price: z.number().positive().max(1_000_000_000).optional(),
  costBasis: z.number().nonnegative().max(1_000_000_000).optional(),
  size: ItemSizeSchema.optional(),
  packagingCost: z.number().nonnegative().max(1_000_000).optional(),
  condition: ItemConditionSchema.optional(),
})
export type CloudAiEvaluateInput = z.infer<typeof CloudAiEvaluateInputSchema>

export interface CloudAiDeps {
  /** Inyectable en tests: evita llamar al LLM real. */
  detectObjects?: ObjectDetectorFn
  /** Inyectable en tests: evita llamar a Tavily/SerpApi. */
  searchComps?: SearchCompsFn
  now?: () => Date
}

export interface CloudAi {
  scanRoom(input: CloudAiScanRoomInput): Promise<RoomScanResult>
  evaluate(input: CloudAiEvaluateInput): Promise<EvaluationResult>
}

export function createCloudAi(config: Env, deps: CloudAiDeps = {}): CloudAi {
  const now = deps.now ?? (() => new Date())

  const detectObjects: ObjectDetectorFn =
    deps.detectObjects ??
    createVisionDetector({
      LLM_PROVIDER: config.LLM_PROVIDER,
      LLM_MODEL: config.LLM_MODEL,
      LLM_FALLBACK_MODEL: config.LLM_FALLBACK_MODEL,
      apiKey: getEffectiveLlmApiKey(config),
    })

  const searchComps: SearchCompsFn =
    deps.searchComps ??
    ((query) =>
      searchUsedComparables(query, {
        provider: config.SEARCH_PROVIDER,
        apiKey: getEffectiveSearchApiKey(config),
      }))

  return {
    async scanRoom(input) {
      // El server local devuelve objetos demo sin LLM para no romper la demo;
      // en cloud eso sería mentirle a la persona (muebles que no están en su foto).
      // Mejor 503 y el cliente cae a la detección TFJS local.
      if (!deps.detectObjects && !getEffectiveLlmApiKey(config).trim()) {
        throw new AiHttpError(
          503,
          'ai_not_configured',
          'La visión por IA no está configurada en el servidor.',
        )
      }

      const { buffer, mimeType } = decodeImageBase64(input.imageBase64, {
        maxBytes: MAX_CLOUD_IMAGE_BYTES,
      })

      // Google Lens primero: con marca y modelo el nombre deja de ser genérico.
      // Es opcional y nunca bloquea: si falla, el escaneo sigue igual.
      const identification = config.GOOGLE_VISION_API_KEY.trim()
        ? await identifyWithWebDetection(buffer, { apiKey: config.GOOGLE_VISION_API_KEY })
        : null
      const hint = visionHintFor(identification)

      let detection
      try {
        detection = await detectObjects({
          buffer,
          mimeType,
          ...(hint ? { hint } : {}),
          ...(input.roomName?.trim() ? { roomName: input.roomName.trim() } : {}),
          ...(input.imageWidth ? { imageWidth: input.imageWidth } : {}),
          ...(input.imageHeight ? { imageHeight: input.imageHeight } : {}),
        })
      } catch (error) {
        if (error instanceof AiHttpError) throw error
        throw new AiHttpError(
          422,
          'vision_failed',
          'No se pudieron identificar objetos en la foto.',
          error instanceof Error ? { cause: error.message } : undefined,
        )
      }

      const objects = usableDetections(detection.objects ?? [], input.imageWidth, input.imageHeight)
      if (objects.length === 0) {
        throw new AiHttpError(
          422,
          'vision_failed',
          'El modelo de visión no detectó objetos vendibles en la imagen.',
        )
      }

      const createdAt = now().toISOString()
      const roomId =
        input.roomId && IdSchema.safeParse(input.roomId).success
          ? input.roomId
          : `room-${randomUUID().slice(0, 8)}`
      const roomName = input.roomName?.trim().slice(0, 120) || 'Habitación escaneada'

      const items: RoomItem[] = objects.slice(0, 12).map((detected) =>
        RoomItemSchema.parse({
          id: `itm-${randomUUID().slice(0, 8)}`,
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
          bbox: detected.bbox,
          createdAt,
          updatedAt: createdAt,
        }),
      )

      return RoomScanResultSchema.parse({
        roomId,
        capturedAt: createdAt,
        items,
        warnings: (detection.warnings ?? []).map((warning) => warning.slice(0, 300)).slice(0, 20),
      })
    },

    async evaluate(input) {
      const site: CountrySite = input.site ?? config.ML_SITE_ID
      const size: ItemSize | undefined = input.size
      const hasManualPrice =
        typeof input.price === 'number' && Number.isFinite(input.price) && input.price > 0

      let comps: PriceComp[] = []
      let searchWarning: string | null = null
      try {
        comps = await searchComps({
          name: input.item.name,
          ...(input.item.brand ? { brand: input.item.brand } : {}),
          ...(input.item.model ? { model: input.item.model } : {}),
          site,
        })
      } catch (error) {
        if (!hasManualPrice) {
          if (error instanceof AiHttpError) throw error
          throw new AiHttpError(
            502,
            'search_provider_error',
            'No se pudieron consultar comparables web en este momento.',
          )
        }
        comps = []
        searchWarning = 'Los comparables web no estaban disponibles; usamos tu precio manual.'
      }

      const evaluation = evaluateWithComparables({
        item: input.item,
        site,
        comps,
        ...(size ? { size } : {}),
        ...(input.packagingCost !== undefined ? { packagingCost: input.packagingCost } : {}),
        ...(hasManualPrice ? { manualPrice: input.price as number } : {}),
        ...(input.condition ? { condition: input.condition } : {}),
        ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
        now: now().toISOString(),
      })

      if (!searchWarning) return evaluation
      return EvaluationResultSchema.parse({
        ...evaluation,
        rationale: `${evaluation.rationale} ${searchWarning}`.slice(0, 1200),
      })
    },
  }
}
