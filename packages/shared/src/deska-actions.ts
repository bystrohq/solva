/**
 * Solva — Las 6 acciones MCP del panel de Deska (`agent.actions`).
 *
 * Deska valida `panel.json` contra un subconjunto propio de JSON Schema:
 *  - strings SIEMPRE con `maxLength` (1..4000)
 *  - arrays SIEMPRE con `maxItems` (1..100)
 *  - objetos sin `additionalProperties` (o `false`)
 *  - profundidad máxima 4 (raíz = 1)
 *  - nombres de propiedad `[A-Za-z][A-Za-z0-9_]{0,39}`
 *  - `description` de acción: 1..300 chars, sin saltos de línea
 *  - `output` sólo en acciones `read`; un `write` NUNCA devuelve datos
 *
 * Un `write` responde exactamente `{ ok, revision?, error? }`.
 * Un `read` responde lo que declare su `output`.
 *
 * Al cambiar una acción hay que tocar los dos lugares:
 *   1. este archivo (tipos + schemas)
 *   2. apps/deska-panel/panel.json (bloque `agent.actions`)
 * `pnpm check:panel` compara ambos si `packages/shared/dist` existe.
 */
import { z } from 'zod'
import type { BlockReason } from './schemas.js'
import { CurrencySchema, IdSchema } from './schemas.js'

export const DESKA_AGENT_SUMMARY =
  'Lee y actualiza la sala de Solva: ítems, tasación, preguntas de compradores y política de negociación.'

export const DESKA_ACTION_NAMES = [
  'read_state',
  'focus_item',
  'apply_evaluation',
  'set_negotiation_policy',
  'push_question',
  'stage_answer',
  'scan_room',
  'price_and_evaluate_item',
  'publish_listing',
  'list_inventory_status',
  'answer_buyer_question',
  'delist_item',
] as const

export type DeskaActionName = (typeof DESKA_ACTION_NAMES)[number]

export const DeskaWriteErrorSchema = z.enum(['invalid', 'conflict', 'not_found', 'failed'])
export type DeskaWriteError = z.infer<typeof DeskaWriteErrorSchema>

/** Respuesta obligatoria de toda acción `write`. */
export interface DeskaWriteResult {
  ok: boolean
  revision?: string
  error?: DeskaWriteError
}

// ---------------------------------------------------------------------------
// Inputs (zod, para el panel)
// ---------------------------------------------------------------------------

export const ReadStateInputSchema = z.object({
  roomId: IdSchema.optional(),
})
export type ReadStateInput = z.infer<typeof ReadStateInputSchema>

export const FocusItemInputSchema = z.object({
  itemId: IdSchema,
})
export type FocusItemInput = z.infer<typeof FocusItemInputSchema>

export const ApplyEvaluationInputSchema = z.object({
  itemId: IdSchema,
  listPrice: z.number().nonnegative(),
  suggestedPrice: z.number().nonnegative(),
  netPerUnit: z.number(),
  totalFees: z.number().nonnegative(),
  currency: CurrencySchema,
  confidence: z.number().min(0).max(1).optional(),
  rationale: z.string().max(500).optional(),
})
export type ApplyEvaluationInput = z.infer<typeof ApplyEvaluationInputSchema>

export const SetNegotiationPolicyInputSchema = z.object({
  itemId: IdSchema.optional(),
  floorPrice: z.number().nonnegative(),
  targetPrice: z.number().nonnegative(),
  maxAutoDiscountPct: z.number().min(0).max(80).optional(),
  autoReply: z.boolean().optional(),
  tone: z.enum(['friendly', 'firm', 'neutral']).optional(),
})
export type SetNegotiationPolicyInput = z.infer<typeof SetNegotiationPolicyInputSchema>

export const PushQuestionInputSchema = z.object({
  questionId: IdSchema.optional(),
  itemId: IdSchema,
  text: z.string().min(1).max(2000),
  asker: z.string().max(80).optional(),
  receivedAt: z.iso.datetime({ offset: true }).optional(),
})
export type PushQuestionInput = z.infer<typeof PushQuestionInputSchema>

export const StageAnswerInputSchema = z.object({
  questionId: IdSchema,
  answer: z.string().min(1).max(2000),
})
export type StageAnswerInput = z.infer<typeof StageAnswerInputSchema>

// ---------------------------------------------------------------------------
// JSON Schema (subset Deska) — lo que va en panel.json
// ---------------------------------------------------------------------------

type JsonSchemaScalar = 'string' | 'number' | 'boolean' | 'object' | 'array'

export interface JsonSchemaNode {
  type: JsonSchemaScalar
  description?: string
  maxLength?: number
  maxItems?: number
  minimum?: number
  maximum?: number
  enum?: string[]
  /**
   * Extensión de Deska: un string con `format` llega a la página como `Blob`.
   * `deska-image` = PNG/JPEG/WebP hasta 10 MB desde el task folder del agente.
   * No se combina con `enum`.
   */
  format?: 'deska-image' | 'deska-file'
  items?: JsonSchemaNode
  properties?: Record<string, JsonSchemaNode>
  required?: string[]
}

export interface DeskaAction {
  name: DeskaActionName
  description: string
  kind: 'read' | 'write'
  input: JsonSchemaNode
  output?: JsonSchemaNode
}

const itemId = (description: string): JsonSchemaNode => ({
  type: 'string',
  maxLength: 64,
  description,
})

export const DESKA_ACTIONS: readonly DeskaAction[] = [
  {
    name: 'read_state',
    kind: 'read',
    description:
      'Lee el estado de la sala: ítems con su estado y precio, preguntas pendientes, conexión con Mercado Libre y la foto actual si la hay.',
    input: {
      type: 'object',
      properties: {
        roomId: itemId('Sala a leer. Si se omite, la sala activa.'),
      },
    },
    output: {
      type: 'object',
      properties: {
        roomId: { type: 'string', maxLength: 64 },
        roomName: { type: 'string', maxLength: 120 },
        items: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', maxLength: 64 },
              name: { type: 'string', maxLength: 160 },
              status: { type: 'string', maxLength: 20 },
              condition: { type: 'string', maxLength: 10 },
              price: { type: 'number', minimum: 0 },
              mlItemId: { type: 'string', maxLength: 32 },
            },
            required: ['id', 'name', 'status', 'condition'],
          },
        },
        pendingQuestions: {
          type: 'array',
          maxItems: 50,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', maxLength: 64 },
              itemId: { type: 'string', maxLength: 64 },
              text: { type: 'string', maxLength: 2000 },
              status: { type: 'string', maxLength: 10 },
              receivedAt: { type: 'string', maxLength: 40 },
            },
            required: ['id', 'itemId', 'text', 'status'],
          },
        },
        ml: {
          type: 'object',
          properties: {
            connected: { type: 'boolean' },
            siteId: { type: 'string', maxLength: 3 },
            nickname: { type: 'string', maxLength: 80 },
            tokenHealth: { type: 'string', maxLength: 10 },
          },
          required: ['connected', 'siteId', 'tokenHealth'],
        },
        photo: {
          type: 'string',
          maxLength: 1000,
          format: 'deska-file',
          description:
            'Id en deska.files de la foto actual. Deska la entrega al agente como imagen.',
        },
        updatedAt: { type: 'string', maxLength: 40 },
      },
      required: ['roomId', 'roomName', 'items', 'pendingQuestions', 'ml', 'updatedAt'],
    },
  },
  {
    name: 'focus_item',
    kind: 'write',
    description: 'Selecciona un ítem en el panel para que la persona vea su tasación y sus preguntas.',
    input: {
      type: 'object',
      properties: {
        itemId: itemId('Ítem a enfocar.'),
      },
      required: ['itemId'],
    },
  },
  {
    name: 'apply_evaluation',
    kind: 'write',
    description:
      'Aplica una tasación a un ítem y muestra el desglose de costos y el neto estimado en el panel.',
    input: {
      type: 'object',
      properties: {
        itemId: itemId('Ítem tasado.'),
        listPrice: { type: 'number', minimum: 0, description: 'Precio de lista propuesto.' },
        suggestedPrice: { type: 'number', minimum: 0, description: 'Precio sugerido por el modelo.' },
        netPerUnit: { type: 'number', description: 'Neto estimado por unidad.' },
        totalFees: { type: 'number', minimum: 0, description: 'Suma de comisión, envío e impuestos.' },
        currency: {
          type: 'string',
          maxLength: 3,
          enum: ['ARS', 'MXN', 'CLP'],
          description: 'Moneda del sitio.',
        },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
        rationale: { type: 'string', maxLength: 500 },
      },
      required: ['itemId', 'listPrice', 'suggestedPrice', 'netPerUnit', 'totalFees', 'currency'],
    },
  },
  {
    name: 'set_negotiation_policy',
    kind: 'write',
    description:
      'Define piso, objetivo, descuento máximo y si se responde automáticamente dentro del margen.',
    input: {
      type: 'object',
      properties: {
        itemId: itemId('Ítem. Si se omite, aplica a toda la sala.'),
        floorPrice: { type: 'number', minimum: 0 },
        targetPrice: { type: 'number', minimum: 0 },
        maxAutoDiscountPct: { type: 'number', minimum: 0, maximum: 80 },
        autoReply: { type: 'boolean' },
        tone: { type: 'string', maxLength: 10, enum: ['friendly', 'firm', 'neutral'] },
      },
      required: ['floorPrice', 'targetPrice'],
    },
  },
  {
    name: 'push_question',
    kind: 'write',
    description:
      'Agrega una pregunta de comprador a la bandeja del panel para que la persona la vea o la responda.',
    input: {
      type: 'object',
      properties: {
        questionId: itemId('Id de la pregunta en nuestro sistema.'),
        itemId: itemId('Ítem al que refiere.'),
        text: { type: 'string', maxLength: 2000, description: 'Texto de la pregunta.' },
        asker: { type: 'string', maxLength: 80 },
        receivedAt: { type: 'string', maxLength: 40 },
      },
      required: ['itemId', 'text'],
    },
  },
  {
    name: 'stage_answer',
    kind: 'write',
    description:
      'Prepara una respuesta para una pregunta. El panel la bloquea si incluye teléfono, email, URL o red social.',
    input: {
      type: 'object',
      properties: {
        questionId: itemId('Pregunta a responder.'),
        answer: { type: 'string', maxLength: 2000, description: 'Texto propuesto para el comprador.' },
      },
      required: ['questionId', 'answer'],
    },
  },
  {
    name: 'scan_room',
    kind: 'write',
    description:
      'Recibe la foto real y los objetos detectados en ella, con sus cajas, y los carga en el panel como borradores para confirmar.',
    input: {
      type: 'object',
      properties: {
        roomId: { type: 'string', maxLength: 64 },
        roomName: { type: 'string', maxLength: 120 },
        imageUrl: { type: 'string', maxLength: 2048 },
        photo: {
          type: 'string',
          maxLength: 1000,
          format: 'deska-image',
          description:
            'Foto real del objeto para la publicación. El agente pasa un archivo de su task folder; Deska la entrega como imagen.',
        },
        items: {
          type: 'array',
          maxItems: 24,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: 160 },
              condition: { type: 'string', maxLength: 10, enum: ['new', 'used'] },
              price: { type: 'number', minimum: 0 },
              x: { type: 'number', minimum: 0, maximum: 1 },
              y: { type: 'number', minimum: 0, maximum: 1 },
              w: { type: 'number', minimum: 0, maximum: 1 },
              h: { type: 'number', minimum: 0, maximum: 1 },
              label: { type: 'string', maxLength: 80 },
            },
            required: ['name', 'x', 'y', 'w', 'h'],
          },
        },
      },
    },
  },
  {
    name: 'price_and_evaluate_item',
    kind: 'read',
    description:
      'Calcula el neto del ítem en Mercado Libre y mano a mano con las tablas de costos del contrato, y recomienda el canal.',
    input: {
      type: 'object',
      properties: {
        itemId: { type: 'string', maxLength: 64 },
        price: { type: 'number', minimum: 0 },
        costBasis: { type: 'number', minimum: 0 },
        size: { type: 'string', maxLength: 10, enum: ['small', 'medium', 'large'] },
        channel: { type: 'string', maxLength: 4, enum: ['ml', 'fb', 'wa'] },
      },
      required: ['itemId', 'price'],
    },
    output: {
      type: 'object',
      properties: {
        itemId: { type: 'string', maxLength: 64 },
        currency: { type: 'string', maxLength: 3 },
        suggestedPrice: { type: 'number', minimum: 0 },
        netMl: { type: 'number' },
        netDirect: { type: 'number' },
        totalFeesMl: { type: 'number', minimum: 0 },
        recommendation: {
          type: 'string',
          maxLength: 20,
          enum: ['mercado_libre', 'mano_a_mano'],
        },
        summary: { type: 'string', maxLength: 500 },
      },
      required: [
        'itemId',
        'currency',
        'suggestedPrice',
        'netMl',
        'netDirect',
        'totalFeesMl',
        'recommendation',
        'summary',
      ],
    },
  },
  {
    name: 'publish_listing',
    kind: 'write',
    description:
      'Publica un ítem en Mercado Libre desde el panel. En modo carpeta queda marcado como listo y el agente completa la publicación.',
    input: {
      type: 'object',
      properties: {
        itemId: { type: 'string', maxLength: 64 },
        price: { type: 'number', minimum: 0 },
        categoryId: { type: 'string', maxLength: 64 },
        siteId: { type: 'string', maxLength: 3, enum: ['MLA', 'MLM', 'MLC'] },
      },
      required: ['itemId', 'price'],
    },
  },
  {
    name: 'list_inventory_status',
    kind: 'read',
    description:
      'Devuelve el inventario con su etapa de venta, el neto en cada canal y la recomendación, para que otro agente decida.',
    input: {
      type: 'object',
      properties: {
        roomId: { type: 'string', maxLength: 64 },
      },
    },
    output: {
      type: 'object',
      properties: {
        roomId: { type: 'string', maxLength: 64 },
        roomName: { type: 'string', maxLength: 120 },
        items: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', maxLength: 64 },
              name: { type: 'string', maxLength: 160 },
              stage: { type: 'string', maxLength: 20 },
              price: { type: 'number', minimum: 0 },
              netMl: { type: 'number' },
              netDirect: { type: 'number' },
              recommendation: {
                type: 'string',
                maxLength: 20,
                enum: ['mercado_libre', 'mano_a_mano'],
              },
              mlItemId: { type: 'string', maxLength: 32 },
            },
            required: ['id', 'name', 'stage', 'price', 'netMl', 'netDirect', 'recommendation'],
          },
        },
        pendingQuestions: { type: 'number', minimum: 0 },
        published: { type: 'number', minimum: 0 },
        sold: { type: 'number', minimum: 0 },
        updatedAt: { type: 'string', maxLength: 40 },
      },
      required: ['roomId', 'roomName', 'items', 'pendingQuestions', 'published', 'sold', 'updatedAt'],
    },
  },
  {
    name: 'answer_buyer_question',
    kind: 'write',
    description:
      'Prepara o envía una respuesta a un comprador. Aplica el filtro anti-ban antes de tocar Mercado Libre.',
    input: {
      type: 'object',
      properties: {
        questionId: { type: 'string', maxLength: 64 },
        text: { type: 'string', maxLength: 2000 },
        autoSend: { type: 'boolean' },
      },
      required: ['questionId', 'text'],
    },
  },
  {
    name: 'delist_item',
    kind: 'write',
    description:
      'Pausa o cierra la publicación de un ítem en Mercado Libre y lo marca vendido o despublicado en el panel.',
    input: {
      type: 'object',
      properties: {
        itemId: { type: 'string', maxLength: 64 },
        reason: {
          type: 'string',
          maxLength: 16,
          enum: ['pause', 'sold_elsewhere', 'sold', 'error'],
        },
      },
      required: ['itemId', 'reason'],
    },
  },
]

/** Bloque listo para pegar en `panel.json` (`agent`). No editar a mano. */
export function buildAgentManifest(): {
  summary: string
  actions: DeskaAction[]
} {
  return { summary: DESKA_AGENT_SUMMARY, actions: DESKA_ACTIONS.map((a) => ({ ...a })) }
}

/**
 * Regla anti-ban de Mercado Libre: una respuesta no puede intentar sacar la
 * conversación del marketplace. Se aplica en el servidor Y en el panel (defensa
 * en profundidad); si el panel bloquea, el write responde `{ ok: false, error: 'invalid' }`.
 */
export const CONTACT_BLOCK_PATTERNS: readonly { reason: BlockReason; re: RegExp }[] = [
  { reason: 'email', re: /[\w.+-]+@[\w-]+\.[\w.]{2,}/i },
  { reason: 'url', re: /\b(?:https?:\/\/|www\.)\S+/i },
  { reason: 'whatsapp', re: /\b(?:whats?\s?app|wsp|wa\.me)\b/i },
  // Teléfonos: 8+ dígitos seguidos, tolerando separadores.
  { reason: 'phone', re: /(?:\+?\d[\s().-]?){8,}/ },
  {
    reason: 'social',
    re: /\b(?:instagram|ig|facebook|fb|tiktok|telegram|twitter|x\.com)\b/i,
  },
]

/** Devuelve los motivos de bloqueo detectados (vacío = se puede enviar). */
export function detectContactLeaks(text: string): BlockReason[] {
  return CONTACT_BLOCK_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.reason)
}

export function isAnswerSafe(text: string): boolean {
  return detectContactLeaks(text).length === 0
}
