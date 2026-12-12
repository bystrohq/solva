/**
 * Las 12 acciones MCP del panel. Misma función pura para el panel abierto y
 * para la copia oculta (`place: "connector"`): recibe el estado, devuelve el
 * estado siguiente y la respuesta. NUNCA toca React ni la red.
 *
 * Cubre las 12 acciones declaradas en `packages/shared/src/deska-actions.ts` y
 * sincronizadas en `panel.json` vía `pnpm --filter @solva/panel sync:actions`:
 *  - las 6 acciones base del contrato v1 (`read_state`, `focus_item`,
 *    `apply_evaluation`, `set_negotiation_policy`, `push_question`,
 *    `stage_answer`);
 *  - los 6 verbos de producto (`scan_room`, `price_and_evaluate_item`,
 *    `publish_listing`, `list_inventory_status`, `answer_buyer_question`,
 *    `delist_item`).
 */
import {
  ApplyEvaluationInputSchema,
  BoundingBoxSchema,
  CountrySiteSchema,
  FocusItemInputSchema,
  IdSchema,
  PUBLISHABLE_STATUSES,
  PushQuestionInputSchema,
  SetNegotiationPolicyInputSchema,
  StageAnswerInputSchema,
  currencyForSite,
  detectAllContactLeaks,
  isBoundingBoxInsideFrame,
  maskPiiForAgent,
  sanitizeAgentDraft,
  roundPrice,
  type BlockReason,
  type BoundingBox,
  type BuyerQuestion,
  type CountrySite,
  type DeskaWriteError,
  type ItemSize,
  type NegotiationPolicy,
  type PanelEvaluationView,
  type RoomItem,
} from '@solva/shared'
import { compareChannels, type Comparison } from './compare'
import type { AgentActionCall, DeskaBridge } from './deska'
import { money, round2, sanitizeName, uid } from './format'
import { dataUrlToBlob, photoFromBlob } from './media'
import { delistMock, publishMock } from './mock'
import type { AppState, Decision, PhotoState } from './model'
import { isClosed, stageFor } from './stage'

export interface ActionResult {
  next: AppState | null
  result: unknown
}

/** Servicios de Deska que la acción puede necesitar (la cola los inyecta). */
export interface AgentActionContext {
  files?: DeskaBridge['files']
}

const SCAN_MAX_ITEMS = 24
const DELIST_REASONS = ['pause', 'sold_elsewhere', 'sold', 'error'] as const

/** Deska rechaza la respuesta si `revision` no es 1..64 de `[A-Za-z0-9._-]`. */
function ok(revision: string): { ok: true; revision: string } {
  return { ok: true, revision: revision.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64) }
}

function fail(error: DeskaWriteError): { ok: false; error: DeskaWriteError } {
  return { ok: false, error }
}

function reject(error: DeskaWriteError): ActionResult {
  return { next: null, result: fail(error) }
}

function nowIso(): string {
  return new Date().toISOString()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldsOf(input: unknown): Record<string, unknown> {
  return isRecord(input) ? input : {}
}

function parseId(value: unknown): string | null {
  const parsed = IdSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * Lo que sale por un `read` lo lee un agente que después le contesta al
 * comprador. Los contactos y los nombres se enmascaran de forma irreversible:
 * el agente no necesita el dato real para responder.
 */
function publicText(text: string, maxLength: number): string {
  return maskPiiForAgent(text).slice(0, maxLength)
}

function nextEvaluation(itemId: string, price: number, currency: 'ARS' | 'MXN' | 'CLP'): PanelEvaluationView {
  const iso = nowIso()
  return {
    itemId,
    listPrice: round2(price),
    suggestedPrice: round2(price),
    netPerUnit: round2(price),
    totalFees: 0,
    currency,
    confidence: 0.5,
    rationale: 'Tasación aplicada por un agente de Deska.',
    fees: [],
    updatedAt: iso,
  }
}

function addActivity(
  state: AppState,
  event: Omit<AppState['activity'][number], 'id' | 'at'>,
): AppState['activity'] {
  return [
    { id: uid('evt'), at: nowIso(), ...event },
    ...state.activity,
  ].slice(0, 80)
}

function withSnapshot(state: AppState, snapshot: AppState['snapshot']): AppState {
  return { ...state, snapshot: { ...snapshot, updatedAt: nowIso() } }
}

function touchItem(state: AppState, itemId: string, patch: Partial<RoomItem>): AppState {
  const iso = nowIso()
  return withSnapshot(state, {
    ...state.snapshot,
    items: state.snapshot.items.map((item) =>
      item.id === itemId ? { ...item, ...patch, updatedAt: iso } : item,
    ),
  })
}

function findItem(state: AppState, itemId: string): RoomItem | undefined {
  return state.snapshot.items.find((item) => item.id === itemId)
}

function patchQuestion(
  state: AppState,
  questionId: string,
  patch: Partial<BuyerQuestion>,
): AppState {
  return withSnapshot(state, {
    ...state.snapshot,
    questions: state.snapshot.questions.map((question) =>
      question.id === questionId ? { ...question, ...patch } : question,
    ),
  })
}

function isOpenQuestion(question: BuyerQuestion): boolean {
  return question.status !== 'answered' && question.status !== 'expired'
}

/** Anti-ban: la pregunta queda `blocked` y el texto con contacto no se guarda. */
function blockAnswer(
  state: AppState,
  question: BuyerQuestion,
  reasons: BlockReason[],
): ActionResult {
  const next = patchQuestion(state, question.id, { status: 'blocked', blockReasons: reasons })
  return {
    next: {
      ...next,
      activity: addActivity(next, {
        kind: 'error',
        text: 'Respuesta bloqueada por datos de contacto',
        itemId: question.itemId,
        detail: reasons.join(', '),
      }),
    },
    result: fail('invalid'),
  }
}

function compareFor(state: AppState, price: number, size: ItemSize): Comparison {
  const site = state.snapshot.ml.siteId
  return compareChannels({
    site,
    price,
    size,
    packing: state.settings.packingBySite[site],
    hagglePct: state.settings.directHagglePct,
    goal: state.settings.goal,
  })
}

function recommendationOf(comparison: Comparison): 'mercado_libre' | 'mano_a_mano' {
  return comparison.winner === 'ml' ? 'mercado_libre' : 'mano_a_mano'
}

function scannedBox(raw: Record<string, unknown>): BoundingBox | null {
  const parsed = BoundingBoxSchema.safeParse({
    x: raw.x,
    y: raw.y,
    w: raw.w,
    h: raw.h,
    label: raw.label,
    confidence: raw.confidence,
  })
  if (!parsed.success) return null
  const box = parsed.data
  if (box.w <= 0 || box.h <= 0) return null
  return isBoundingBoxInsideFrame(box, 0.001) ? box : null
}

function scannedItem(raw: unknown, index: number, roomId: string, iso: string): RoomItem | null {
  if (!isRecord(raw)) return null
  const name = typeof raw.name === 'string' ? sanitizeName(raw.name) : ''
  const bbox = scannedBox(raw)
  const { condition = 'used', price = 0 } = raw
  if (!name || !bbox) return null
  if (condition !== 'new' && condition !== 'used') return null
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return null
  return {
    id: uid(`itm${index}`),
    roomId,
    name,
    condition,
    quantity: 1,
    status: 'draft',
    bbox,
    ...(price > 0 ? { price } : {}),
    createdAt: iso,
    updatedAt: iso,
  }
}

function readState(state: AppState): unknown {
  const pending = state.snapshot.questions.filter(
    (question) => question.status === 'pending' || question.status === 'drafted',
  )
  const { ml } = state.snapshot
  return {
    roomId: state.snapshot.roomId,
    roomName: publicText(state.snapshot.roomName, 120),
    items: state.snapshot.items.slice(0, 100).map((item) => ({
      id: item.id,
      name: publicText(item.name, 160),
      status: item.status,
      condition: item.condition,
      ...(item.price !== undefined ? { price: item.price } : {}),
      ...(item.mlItemId ? { mlItemId: item.mlItemId } : {}),
    })),
    pendingQuestions: pending.slice(0, 50).map((question) => ({
      id: question.id,
      itemId: question.itemId,
      text: publicText(question.text, 2000),
      status: question.status,
      ...(question.receivedAt ? { receivedAt: question.receivedAt } : {}),
    })),
    ml: {
      connected: ml.connected,
      siteId: ml.siteId,
      ...(ml.nickname ? { nickname: publicText(ml.nickname, 80) } : {}),
      tokenHealth: ml.tokenHealth,
    },
    ...(state.photo?.fileId ? { photo: state.photo.fileId } : {}),
    updatedAt: state.snapshot.updatedAt,
  }
}

function listInventory(state: AppState): unknown {
  const { snapshot } = state
  const items = snapshot.items.slice(0, 100).map((item) => {
    const price = state.evaluations[item.id]?.suggestedPrice ?? item.price ?? 0
    const comparison = compareFor(state, price, state.sizes[item.id] ?? 'medium')
    return {
      id: item.id,
      name: publicText(item.name, 160),
      stage: stageFor(item, snapshot.questions, state.decisions[item.id]),
      price: round2(price),
      netMl: comparison.ml.pocket,
      netDirect: comparison.direct.pocket,
      recommendation: recommendationOf(comparison),
      ...(item.mlItemId ? { mlItemId: item.mlItemId } : {}),
    }
  })
  return {
    roomId: snapshot.roomId,
    roomName: publicText(snapshot.roomName, 120),
    items,
    pendingQuestions: snapshot.questions.filter((question) => question.status === 'pending').length,
    published: snapshot.items.filter((item) => item.status === 'published').length,
    sold: snapshot.items.filter((item) => item.status === 'sold').length,
    updatedAt: snapshot.updatedAt,
  }
}

/**
 * Deska entrega un `Blob` donde el agente mandó un path (`format: "deska-image"`).
 * Se guarda el original en `deska.files` para que `read_state` lo pueda devolver
 * como `deska-file`; si algo falla, la acción sigue sin foto.
 */
async function receivedPhoto(
  value: unknown,
  files?: DeskaBridge['files'],
): Promise<PhotoState | null> {
  if (typeof Blob === 'undefined' || !(value instanceof Blob)) return null
  try {
    const photo = await photoFromBlob(value)
    if (!photo) return null
    if (files) {
      try {
        // La foto ya está decodificada como JPEG: WebP no sirve para `deska-file`.
        const kept = await files.put(dataUrlToBlob(photo.src))
        return { ...photo, fileId: kept.id, fileMime: kept.type }
      } catch {
        /* sin deska.files la foto se muestra igual */
      }
    }
    return photo
  } catch {
    return null
  }
}

export async function runAgentAction(
  call: AgentActionCall,
  current: AppState,
  context: AgentActionContext = {},
): Promise<ActionResult> {
  const iso = nowIso()

  switch (call.action) {
    // ---------------------------------------------------------------------
    // Contrato v1
    // ---------------------------------------------------------------------
    case 'read_state':
      return { next: null, result: readState(current) }

    case 'focus_item': {
      const parsed = FocusItemInputSchema.safeParse(call.input)
      if (!parsed.success) return reject('invalid')
      const { itemId } = parsed.data
      if (!findItem(current, itemId)) return reject('not_found')
      return {
        next: withSnapshot(current, { ...current.snapshot, activeItemId: itemId }),
        result: ok(`focus-${itemId}`),
      }
    }

    case 'apply_evaluation': {
      const parsed = ApplyEvaluationInputSchema.safeParse(call.input)
      if (!parsed.success) return reject('invalid')
      const input = parsed.data
      if (
        input.listPrice <= 0 ||
        input.suggestedPrice <= 0 ||
        input.currency !== currencyForSite(current.snapshot.ml.siteId)
      ) {
        return reject('invalid')
      }
      const item = findItem(current, input.itemId)
      if (!item) return reject('not_found')
      const evaluation: PanelEvaluationView = {
        itemId: input.itemId,
        listPrice: input.listPrice,
        suggestedPrice: input.suggestedPrice,
        netPerUnit: input.netPerUnit,
        totalFees: input.totalFees,
        currency: input.currency,
        confidence: input.confidence ?? 0.6,
        rationale: input.rationale ?? 'Tasación aplicada por el agente.',
        fees:
          input.totalFees > 0
            ? [
                {
                  id: 'costs',
                  label: 'Comisión, envío e impuestos',
                  kind: 'other',
                  channel: 'ml',
                  amount: input.totalFees,
                  currency: input.currency,
                },
              ]
            : [],
        updatedAt: iso,
      }
      // Una tasación no revive ni despublica: sólo avanza ítems aún sin publicar.
      const status: RoomItem['status'] =
        item.status === 'draft' || item.status === 'scanning' || item.status === 'error'
          ? 'evaluated'
          : item.status
      const next = touchItem(current, input.itemId, { price: input.suggestedPrice, status })
      return {
        next: {
          ...next,
          snapshot: { ...next.snapshot, activeItemId: input.itemId, evaluation },
          evaluations: { ...next.evaluations, [input.itemId]: evaluation },
          activity: addActivity(next, {
            kind: 'evaluate',
            text: `Tasación aplicada a ${item.name}`,
            itemId: input.itemId,
            detail: money(input.suggestedPrice, input.currency),
          }),
        },
        result: ok(`eval-${Math.round(input.suggestedPrice)}-${input.itemId}`),
      }
    }

    case 'set_negotiation_policy': {
      const parsed = SetNegotiationPolicyInputSchema.safeParse(call.input)
      if (!parsed.success) return reject('invalid')
      const input = parsed.data
      if (input.floorPrice > input.targetPrice) return reject('invalid')
      if (input.itemId && !findItem(current, input.itemId)) return reject('not_found')
      const previous = current.snapshot.policy
      const policy: NegotiationPolicy = {
        itemId: input.itemId ?? null,
        floorPrice: input.floorPrice,
        targetPrice: input.targetPrice,
        maxAutoDiscountPct: input.maxAutoDiscountPct ?? previous?.maxAutoDiscountPct ?? 15,
        minMarginPct: previous?.minMarginPct ?? 20,
        autoReply: input.autoReply ?? previous?.autoReply ?? false,
        tone: input.tone ?? previous?.tone ?? 'friendly',
        blockedTerms: previous?.blockedTerms ?? [],
        updatedAt: iso,
      }
      return {
        next: withSnapshot(current, { ...current.snapshot, policy }),
        result: ok(`policy-${policy.floorPrice}-${policy.targetPrice}`),
      }
    }

    case 'push_question': {
      const parsed = PushQuestionInputSchema.safeParse(call.input)
      if (!parsed.success) return reject('invalid')
      const input = parsed.data
      if (!findItem(current, input.itemId)) return reject('not_found')
      const questionId = input.questionId ?? uid('q')
      if (current.snapshot.questions.some((question) => question.id === questionId)) {
        return reject('conflict')
      }
      const question: BuyerQuestion = {
        id: questionId,
        itemId: input.itemId,
        text: input.text,
        ...(input.asker ? { asker: input.asker } : {}),
        status: 'pending',
        receivedAt: input.receivedAt ?? iso,
        blockReasons: [],
      }
      const next = withSnapshot(current, {
        ...current.snapshot,
        questions: [question, ...current.snapshot.questions].slice(0, 200),
        activeItemId: input.itemId,
      })
      return {
        next: {
          ...next,
          activity: addActivity(next, {
            kind: 'question',
            text: `Pregunta de ${question.asker ?? 'un comprador'}`,
            itemId: question.itemId,
            detail: question.text,
          }),
        },
        result: ok(`question-${question.id}`),
      }
    }

    case 'stage_answer': {
      const parsed = StageAnswerInputSchema.safeParse(call.input)
      if (!parsed.success) return reject('invalid')
      const { questionId } = parsed.data
      const answer = sanitizeAgentDraft(parsed.data.answer)
      if (!answer) return reject('invalid')
      const target = current.snapshot.questions.find((question) => question.id === questionId)
      if (!target) return reject('not_found')
      if (!isOpenQuestion(target)) return reject('conflict')

      const leaks = detectAllContactLeaks(answer)
      if (leaks.length > 0) return blockAnswer(current, target, leaks)

      const next = patchQuestion(current, questionId, {
        status: 'drafted',
        draft: answer,
        blockReasons: [],
      })
      return {
        next: {
          ...next,
          activity: addActivity(next, {
            kind: 'answer',
            text: 'Borrador de respuesta listo para aprobar',
            itemId: target.itemId,
          }),
        },
        result: ok(`answer-draft-${questionId}`),
      }
    }

    // ---------------------------------------------------------------------
    // Verbos de producto (issue contract-change #3)
    // ---------------------------------------------------------------------
    case 'scan_room': {
      const input = fieldsOf(call.input)
      const roomId = input.roomId === undefined ? current.snapshot.roomId : parseId(input.roomId)
      const roomName =
        input.roomName === undefined
          ? current.snapshot.roomName
          : typeof input.roomName === 'string'
            ? sanitizeName(input.roomName).slice(0, 120)
            : ''
      const rawItems: unknown[] = Array.isArray(input.items) ? input.items : []
      if (!roomId || !roomName || rawItems.length === 0 || rawItems.length > SCAN_MAX_ITEMS) {
        return reject('invalid')
      }

      // Todo o nada: un write no puede avisarle al agente qué objeto se descartó.
      const items: RoomItem[] = []
      for (const [index, raw] of rawItems.entries()) {
        const item = scannedItem(raw, index, roomId, iso)
        if (!item) return reject('invalid')
        items.push(item)
      }

      // Si la foto no se puede procesar, la acción sigue igual y sin foto.
      const photo = await receivedPhoto(input.photo, context.files)

      const next = withSnapshot(current, {
        ...current.snapshot,
        roomId,
        roomName,
        items,
        questions: [],
        activeItemId: items[0]?.id ?? null,
        evaluation: null,
        policy: current.snapshot.policy?.itemId ? null : current.snapshot.policy,
      })
      return {
        next: {
          ...next,
          photo,
          evaluations: {},
          decisions: {},
          sizes: {},
          listings: {},
          activity: addActivity(next, {
            kind: 'scan',
            text: `Escaneo recibido: ${items.length} objetos`,
            detail: roomName,
          }),
        },
        result: ok(`scan-${items.length}-${Date.now().toString(36)}`),
      }
    }

    case 'price_and_evaluate_item': {
      const input = fieldsOf(call.input)
      const itemId = parseId(input.itemId)
      if (!itemId) return reject('invalid')
      const item = findItem(current, itemId)
      if (!item) return reject('not_found')
      const price = input.price ?? item.price
      if (!isPositive(price)) return reject('invalid')
      const size: ItemSize =
        input.size === 'small' || input.size === 'large' || input.size === 'medium'
          ? input.size
          : current.sizes[itemId] ?? 'medium'
      const comparison = compareFor(current, price, size)
      return {
        next: null,
        result: {
          itemId,
          currency: comparison.currency,
          suggestedPrice: roundPrice(price, comparison.currency),
          netMl: comparison.ml.pocket,
          netDirect: comparison.direct.pocket,
          totalFeesMl: comparison.ml.totalFees,
          recommendation: recommendationOf(comparison),
          summary: `${comparison.headline}. ${comparison.detail}`.slice(0, 500),
        },
      }
    }

    case 'list_inventory_status':
      return { next: null, result: listInventory(current) }

    case 'publish_listing': {
      const input = fieldsOf(call.input)
      const itemId = parseId(input.itemId)
      if (!itemId) return reject('invalid')
      const item = findItem(current, itemId)
      if (!item) return reject('not_found')
      // En modo real no hay forma de publicar sin red, y simularlo ensuciaría
      // los datos del servidor.
      if (current.mode === 'live') return reject('failed')
      // El contrato permite re-publicar `delisted` por HTTP; para un agente es terminal.
      if (isClosed(item) || !PUBLISHABLE_STATUSES.includes(item.status)) return reject('conflict')
      const price = input.price ?? item.price
      if (!isPositive(price)) return reject('invalid')

      let site: CountrySite = current.snapshot.ml.siteId
      if (input.siteId !== undefined) {
        const parsedSite = CountrySiteSchema.safeParse(input.siteId)
        if (!parsedSite.success) return reject('invalid')
        site = parsedSite.data
      }

      const published = publishMock(item, site)
      const baseNext = touchItem(current, itemId, {
        status: 'published',
        price,
      })
      const next = withSnapshot(baseNext, {
        ...baseNext.snapshot,
        items: baseNext.snapshot.items.map((candidate) => {
          if (candidate.id !== itemId) return candidate
          const { mlItemId: _removed, ...rest } = candidate
          void _removed
          return rest
        }),
      })
      const evaluations = { ...next.evaluations }
      const stale = evaluations[itemId] && evaluations[itemId].suggestedPrice !== price
      if (stale) delete evaluations[itemId]
      return {
        next: {
          ...next,
          snapshot: {
            ...next.snapshot,
            evaluation:
              stale && next.snapshot.evaluation?.itemId === itemId
                ? null
                : next.snapshot.evaluation,
          },
          evaluations,
          listings: {
            ...next.listings,
            [itemId]: { url: published.url, publishedAt: iso },
          },
          decisions: { ...next.decisions, [itemId]: 'sell_ml' },
          activity: addActivity(next, {
            kind: 'publish',
            text: `${item.name} publicado en Mercado Libre (simulación)`,
            itemId,
            detail: `Simulación local (${site})`,
          }),
        },
        result: ok(`publish-sim-${itemId}`),
      }
    }

    case 'answer_buyer_question': {
      const input = fieldsOf(call.input)
      const questionId = parseId(input.questionId)
      const text =
        typeof input.text === 'string' ? sanitizeAgentDraft(input.text) : ''
      if (!questionId || !text || text.length > 2000) return reject('invalid')
      const target = current.snapshot.questions.find((question) => question.id === questionId)
      if (!target) return reject('not_found')
      if (!isOpenQuestion(target)) return reject('conflict')

      const leaks = detectAllContactLeaks(text)
      if (leaks.length > 0) return blockAnswer(current, target, leaks)

      // Sin aprobación humana no se envía: `autoSend` sólo vale con el piloto
      // automático que prende la persona (no `policy.autoReply`, que un agente
      // puede cambiar solo).
      const send = input.autoSend === true && current.settings.autoPilot && current.mode === 'mock'
      const next = patchQuestion(current, questionId, {
        status: send ? 'answered' : 'drafted',
        draft: text,
        blockReasons: [],
        ...(send ? { answer: text, answeredAt: iso } : {}),
      })
      return {
        next: {
          ...next,
          activity: addActivity(next, {
            kind: 'answer',
            text: send
              ? 'Respuesta enviada al comprador (simulación)'
              : 'Borrador de respuesta listo para aprobar',
            itemId: target.itemId,
          }),
        },
        result: ok(`answer-${send ? 'sent' : 'draft'}-${questionId}`),
      }
    }

    case 'delist_item': {
      const input = fieldsOf(call.input)
      const itemId = parseId(input.itemId)
      const reason = DELIST_REASONS.find((candidate) => candidate === input.reason)
      if (!itemId || !reason) return reject('invalid')
      const item = findItem(current, itemId)
      if (!item) return reject('not_found')
      if (current.mode === 'live') return reject('failed')
      if (isClosed(item)) return reject('conflict')
      if (reason === 'pause' && item.status !== 'published') return reject('conflict')

      const { status } = delistMock(item, reason)
      const next = touchItem(current, itemId, { status })
      const sold = status === 'sold'
      return {
        next: {
          ...next,
          decisions: sold
            ? { ...next.decisions, [itemId]: 'sell_direct' }
            : next.decisions,
          activity: addActivity(next, {
            kind: sold ? 'sold' : 'delist',
            text: sold
              ? `${item.name} marcado como vendido`
              : status === 'paused'
                ? `${item.name} pausado`
                : `${item.name} marcado con error`,
            itemId,
            detail: reason,
          }),
        },
        result: ok(`delist-${reason}-${itemId}`),
      }
    }

    default:
      return reject('invalid')
  }
}

/** Etiqueta corta de la decisión local, para el output de lectura. */
export function decisionLabel(decision: Decision | undefined): string {
  switch (decision) {
    case 'sell_ml':
      return 'Publicar en ML'
    case 'sell_direct':
      return 'Mano a mano'
    case 'discarded':
      return 'Descartado'
    default:
      return 'Sin decidir'
  }
}

export { nextEvaluation }
