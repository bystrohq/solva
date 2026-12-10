/**
 * Las acciones MCP del panel. Misma función pura para el panel abierto y para
 * la copia oculta (`place: "connector"`): recibe el estado, devuelve el estado
 * siguiente y la respuesta. NUNCA toca React ni la red.
 *
 * Se implementan dos familias:
 *  - las 6 acciones del contrato v1 (`packages/shared/src/deska-actions.ts`);
 *  - los 6 verbos de producto del brief (scan_room, price_and_evaluate_item,
 *    publish_listing, list_inventory_status, answer_buyer_question,
 *    delist_item), pendientes de aprobación en el issue `contract-change`.
 */
import {
  ApplyEvaluationInputSchema,
  FocusItemInputSchema,
  PushQuestionInputSchema,
  SetNegotiationPolicyInputSchema,
  StageAnswerInputSchema,
  detectContactLeaks,
  isBoundingBoxInsideFrame,
  roundPrice,
  type BoundingBox,
  type BuyerQuestion,
  type CountrySite,
  type ItemSize,
  type NegotiationPolicy,
  type PanelEvaluationView,
  type RoomItem,
} from '@vendetodo/shared'
import { compareChannels } from './compare'
import type { AgentActionCall } from './deska'
import { money, round2, sanitizeName, uid } from './format'
import { delistMock, evaluationFor, publishMock } from './mock'
import type { AppState, Decision } from './model'
import { stageFor } from './stage'

export interface ActionResult {
  next: AppState | null
  result: unknown
}

type WriteError = 'invalid' | 'conflict' | 'not_found' | 'failed'

function ok(revision: string): { ok: true; revision: string } {
  return { ok: true, revision }
}

function fail(error: WriteError): { ok: false; error: WriteError } {
  return { ok: false, error }
}

function nowIso(): string {
  return new Date().toISOString()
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

function siteOf(state: AppState): CountrySite {
  return state.snapshot.ml.siteId
}

function currencyOf(state: AppState): 'ARS' | 'MXN' | 'CLP' {
  return state.snapshot.evaluation?.currency ?? evaluationForCurrency(siteOf(state))
}

function evaluationForCurrency(site: CountrySite): 'ARS' | 'MXN' | 'CLP' {
  return site === 'MLM' ? 'MXN' : site === 'MLC' ? 'CLP' : 'ARS'
}

function validBbox(value: {
  x?: unknown
  y?: unknown
  w?: unknown
  h?: unknown
  label?: unknown
  confidence?: unknown
}): BoundingBox | null {
  const number = (candidate: unknown): number | null =>
    typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null
  const x = number(value.x)
  const y = number(value.y)
  const w = number(value.w)
  const h = number(value.h)
  if (x === null || y === null || w === null || h === null) return null
  if (w <= 0 || h <= 0) return null
  const box: BoundingBox = {
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
    w: Math.min(1, Math.max(0.01, w)),
    h: Math.min(1, Math.max(0.01, h)),
    ...(typeof value.label === 'string' ? { label: value.label.slice(0, 80) } : {}),
    ...(typeof value.confidence === 'number'
      ? { confidence: Math.min(1, Math.max(0, value.confidence)) }
      : {}),
  }
  if (!isBoundingBoxInsideFrame(box, 0.001)) {
    box.w = Math.min(box.w, 1 - box.x)
    box.h = Math.min(box.h, 1 - box.y)
  }
  return box
}

function readState(state: AppState): unknown {
  const pending = state.snapshot.questions.filter(
    (question) => question.status === 'pending' || question.status === 'drafted',
  )
  return {
    roomId: state.snapshot.roomId,
    roomName: state.snapshot.roomName,
    items: state.snapshot.items.map((item) => ({
      id: item.id,
      name: item.name,
      status: item.status,
      condition: item.condition,
      ...(item.price !== undefined ? { price: item.price } : {}),
      ...(item.mlItemId ? { mlItemId: item.mlItemId } : {}),
    })),
    pendingQuestions: pending.map((question) => ({
      id: question.id,
      itemId: question.itemId,
      text: question.text,
      status: question.status,
      ...(question.receivedAt ? { receivedAt: question.receivedAt } : {}),
    })),
    ml: {
      connected: state.snapshot.ml.connected,
      siteId: state.snapshot.ml.siteId,
      ...(state.snapshot.ml.nickname ? { nickname: state.snapshot.ml.nickname } : {}),
      tokenHealth: state.snapshot.ml.tokenHealth,
    },
    updatedAt: state.snapshot.updatedAt,
  }
}

export function runAgentAction(call: AgentActionCall, current: AppState): ActionResult {
  const iso = nowIso()

  switch (call.action) {
    // ---------------------------------------------------------------------
    // Contrato v1
    // ---------------------------------------------------------------------
    case 'read_state':
      return { next: null, result: readState(current) }

    case 'focus_item': {
      const parsed = FocusItemInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: fail('invalid') }
      if (!current.snapshot.items.some((item) => item.id === parsed.data.itemId)) {
        return { next: null, result: fail('not_found') }
      }
      return {
        next: withSnapshot(current, { ...current.snapshot, activeItemId: parsed.data.itemId }),
        result: ok(`focus-${parsed.data.itemId}`),
      }
    }

    case 'apply_evaluation': {
      const parsed = ApplyEvaluationInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: fail('invalid') }
      const input = parsed.data
      if (!current.snapshot.items.some((item) => item.id === input.itemId)) {
        return { next: null, result: fail('not_found') }
      }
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
                  kind: 'commission',
                  channel: 'ml',
                  amount: input.totalFees,
                  currency: input.currency,
                },
              ]
            : [],
        updatedAt: iso,
      }
      const item = current.snapshot.items.find((candidate) => candidate.id === input.itemId)
      const status: RoomItem['status'] =
        item && (item.status === 'published' || item.status === 'sold')
          ? item.status
          : 'evaluated'
      const next = withSnapshot(current, {
        ...current.snapshot,
        activeItemId: input.itemId,
        evaluation,
        items: current.snapshot.items.map((candidate) =>
          candidate.id === input.itemId
            ? { ...candidate, price: input.suggestedPrice, status, updatedAt: iso }
            : candidate,
        ),
      })
      return {
        next: {
          ...next,
          evaluations: { ...next.evaluations, [input.itemId]: evaluation },
          activity: addActivity(next, {
            kind: 'evaluate',
            text: `Tasación aplicada a ${item?.name ?? input.itemId}`,
            itemId: input.itemId,
            detail: money(input.suggestedPrice, input.currency),
          }),
        },
        result: ok(`eval-${input.itemId}-${Math.round(input.suggestedPrice)}`),
      }
    }

    case 'set_negotiation_policy': {
      const parsed = SetNegotiationPolicyInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: fail('invalid') }
      const input = parsed.data
      if (input.floorPrice > input.targetPrice) return { next: null, result: fail('invalid') }
      const policy: NegotiationPolicy = {
        itemId: input.itemId ?? null,
        floorPrice: input.floorPrice,
        targetPrice: input.targetPrice,
        maxAutoDiscountPct:
          input.maxAutoDiscountPct ?? current.snapshot.policy?.maxAutoDiscountPct ?? 15,
        minMarginPct: current.snapshot.policy?.minMarginPct ?? 20,
        autoReply: input.autoReply ?? current.snapshot.policy?.autoReply ?? false,
        tone: input.tone ?? current.snapshot.policy?.tone ?? 'friendly',
        blockedTerms: current.snapshot.policy?.blockedTerms ?? [],
        updatedAt: iso,
      }
      return {
        next: withSnapshot(current, { ...current.snapshot, policy }),
        result: ok(`policy-${policy.floorPrice}-${policy.targetPrice}`),
      }
    }

    case 'push_question': {
      const parsed = PushQuestionInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: fail('invalid') }
      const input = parsed.data
      if (!current.snapshot.items.some((item) => item.id === input.itemId)) {
        return { next: null, result: fail('not_found') }
      }
      const questionId = input.questionId ?? uid('q')
      if (current.snapshot.questions.some((question) => question.id === questionId)) {
        return { next: null, result: fail('conflict') }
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
      if (!parsed.success) return { next: null, result: fail('invalid') }
      const input = parsed.data
      const target = current.snapshot.questions.find(
        (question) => question.id === input.questionId,
      )
      if (!target) return { next: null, result: fail('not_found') }
      if (target.status === 'answered') return { next: null, result: fail('conflict') }

      const leaks = detectContactLeaks(input.answer)
      if (leaks.length > 0) {
        const next = withSnapshot(current, {
          ...current.snapshot,
          questions: current.snapshot.questions.map((question) =>
            question.id === input.questionId
              ? { ...question, status: 'blocked', blockReasons: leaks }
              : question,
          ),
        })
        return {
          next: {
            ...next,
            activity: addActivity(next, {
              kind: 'error',
              text: 'Respuesta bloqueada por datos de contacto',
              itemId: target.itemId,
              detail: leaks.join(', '),
            }),
          },
          result: fail('invalid'),
        }
      }

      const next = withSnapshot(current, {
        ...current.snapshot,
        questions: current.snapshot.questions.map((question) =>
          question.id === input.questionId
            ? {
                ...question,
                status: 'drafted',
                draft: input.answer,
                blockReasons: [],
              }
            : question,
        ),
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
        result: ok(`answer-${input.questionId}`),
      }
    }

    // ---------------------------------------------------------------------
    // Verbos de producto (issue contract-change #3)
    // ---------------------------------------------------------------------
    case 'scan_room': {
      const input = (call.input ?? {}) as {
        roomId?: unknown
        roomName?: unknown
        items?: unknown
      }
      const roomId =
        typeof input.roomId === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(input.roomId)
          ? input.roomId
          : current.snapshot.roomId
      const roomName =
        typeof input.roomName === 'string' && input.roomName.trim()
          ? sanitizeName(input.roomName).slice(0, 120)
          : current.snapshot.roomName
      const rawItems = Array.isArray(input.items) ? input.items.slice(0, 24) : []

      const items: RoomItem[] = []
      for (const [index, raw] of rawItems.entries()) {
        if (!raw || typeof raw !== 'object') continue
        const candidate = raw as Record<string, unknown>
        const name =
          typeof candidate.name === 'string' && candidate.name.trim()
            ? sanitizeName(candidate.name)
            : ''
        const bbox = validBbox(candidate)
        if (!name || !bbox) continue
        const condition = candidate.condition === 'new' ? 'new' : 'used'
        const price =
          typeof candidate.price === 'number' && Number.isFinite(candidate.price)
            ? Math.max(0, candidate.price)
            : 0
        items.push({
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
        })
      }

      if (items.length === 0) return { next: null, result: fail('invalid') }

      const next = withSnapshot(current, {
        ...current.snapshot,
        roomId,
        roomName,
        items,
        activeItemId: items[0]?.id ?? null,
        evaluation: null,
      })
      return {
        next: {
          ...next,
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
        result: ok(`scan-${items.length}-${nowIso()}`),
      }
    }

    case 'price_and_evaluate_item': {
      const input = (call.input ?? {}) as {
        itemId?: unknown
        price?: unknown
        costBasis?: unknown
        size?: unknown
      }
      const itemId = typeof input.itemId === 'string' ? input.itemId : ''
      if (!itemId) return { next: null, result: fail('invalid') }
      if (!current.snapshot.items.some((item) => item.id === itemId)) {
        return { next: null, result: fail('not_found') }
      }
      const price =
        typeof input.price === 'number' && Number.isFinite(input.price) && input.price > 0
          ? input.price
          : current.snapshot.items.find((item) => item.id === itemId)?.price ?? 0
      if (price <= 0) return { next: null, result: fail('invalid') }
      const size: ItemSize =
        input.size === 'small' || input.size === 'large' || input.size === 'medium'
          ? input.size
          : current.sizes[itemId] ?? 'medium'
      const comparison = compareChannels({
        site: siteOf(current),
        price,
        size,
        packing: current.settings.packingBySite[siteOf(current)],
        hagglePct: current.settings.directHagglePct,
        goal: current.settings.goal,
      })
      const recommendation = comparison.winner === 'ml' ? 'mercado_libre' : 'mano_a_mano'
      return {
        next: null,
        result: {
          itemId,
          currency: comparison.currency,
          suggestedPrice: roundPrice(
            price,
            comparison.currency,
          ),
          netMl: comparison.ml.pocket,
          netDirect: comparison.direct.pocket,
          totalFeesMl: comparison.ml.totalFees,
          recommendation,
          summary: `${comparison.headline}. ${comparison.detail}`,
        },
      }
    }

    case 'list_inventory_status': {
      const pending = current.snapshot.questions.filter(
        (question) => question.status === 'pending',
      ).length
      const items = current.snapshot.items.map((item) => {
        const price = current.evaluations[item.id]?.suggestedPrice ?? item.price ?? 0
        const size = current.sizes[item.id] ?? 'medium'
        const comparison = compareChannels({
          site: siteOf(current),
          price,
          size,
          packing: current.settings.packingBySite[siteOf(current)],
          hagglePct: current.settings.directHagglePct,
          goal: current.settings.goal,
        })
        return {
          id: item.id,
          name: item.name,
          stage: stageFor(item, current.snapshot.questions, current.decisions[item.id]),
          price: round2(price),
          netMl: comparison.ml.pocket,
          netDirect: comparison.direct.pocket,
          recommendation: comparison.winner === 'ml' ? 'mercado_libre' : 'mano_a_mano',
          ...(item.mlItemId ? { mlItemId: item.mlItemId } : {}),
        }
      })
      return {
        next: null,
        result: {
          roomId: current.snapshot.roomId,
          roomName: current.snapshot.roomName,
          items,
          pendingQuestions: pending,
          published: current.snapshot.items.filter((item) => item.status === 'published').length,
          sold: current.snapshot.items.filter((item) => item.status === 'sold').length,
          updatedAt: current.snapshot.updatedAt,
        },
      }
    }

    case 'publish_listing': {
      const input = (call.input ?? {}) as {
        itemId?: unknown
        price?: unknown
        categoryId?: unknown
        siteId?: unknown
      }
      const itemId = typeof input.itemId === 'string' ? input.itemId : ''
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return { next: null, result: fail('not_found') }
      if (item.status === 'sold' || item.status === 'delisted') {
        return { next: null, result: fail('conflict') }
      }
      const price =
        typeof input.price === 'number' && Number.isFinite(input.price) && input.price > 0
          ? input.price
          : item.price
      if (price === undefined || price <= 0) return { next: null, result: fail('invalid') }

      const site: CountrySite =
        input.siteId === 'MLM' || input.siteId === 'MLC' || input.siteId === 'MLA'
          ? input.siteId
          : siteOf(current)
      const published = publishMock(item, site, Date.now())
      const next = touchItem(current, itemId, {
        status: 'published',
        price,
        mlItemId: published.mlItemId,
      })
      return {
        next: {
          ...next,
          listings: {
            ...next.listings,
            [itemId]: { url: published.url, publishedAt: iso },
          },
          decisions: { ...next.decisions, [itemId]: 'sell_ml' },
          activity: addActivity(next, {
            kind: 'publish',
            text: `${item.name} publicado en Mercado Libre`,
            itemId,
            detail: published.mlItemId,
          }),
        },
        result: ok(`publish-${itemId}-${published.mlItemId}`),
      }
    }

    case 'answer_buyer_question': {
      const input = (call.input ?? {}) as {
        questionId?: unknown
        text?: unknown
        autoSend?: unknown
      }
      const questionId = typeof input.questionId === 'string' ? input.questionId : ''
      const text = typeof input.text === 'string' ? input.text.trim() : ''
      if (!questionId || !text || text.length > 2000) {
        return { next: null, result: fail('invalid') }
      }
      const target = current.snapshot.questions.find((question) => question.id === questionId)
      if (!target) return { next: null, result: fail('not_found') }
      if (target.status === 'answered') return { next: null, result: fail('conflict') }

      const leaks = detectContactLeaks(text)
      if (leaks.length > 0) {
        const blocked = withSnapshot(current, {
          ...current.snapshot,
          questions: current.snapshot.questions.map((question) =>
            question.id === questionId
              ? { ...question, status: 'blocked', blockReasons: leaks }
              : question,
          ),
        })
        return {
          next: {
            ...blocked,
            activity: addActivity(blocked, {
              kind: 'error',
              text: 'Respuesta del agente bloqueada por contacto',
              itemId: target.itemId,
              detail: leaks.join(', '),
            }),
          },
          result: fail('invalid'),
        }
      }

      const autoSend = input.autoSend === true
      const next = withSnapshot(current, {
        ...current.snapshot,
        questions: current.snapshot.questions.map((question) =>
          question.id === questionId
            ? {
                ...question,
                status: autoSend ? 'answered' : 'drafted',
                draft: text,
                blockReasons: [],
                ...(autoSend ? { answer: text, answeredAt: iso } : {}),
              }
            : question,
        ),
      })
      return {
        next: {
          ...next,
          activity: addActivity(next, {
            kind: 'answer',
            text: autoSend ? 'Respuesta enviada al comprador' : 'Borrador de respuesta listo',
            itemId: target.itemId,
          }),
        },
        result: ok(`answer-${questionId}-${autoSend ? 'sent' : 'draft'}`),
      }
    }

    case 'delist_item': {
      const input = (call.input ?? {}) as { itemId?: unknown; reason?: unknown }
      const itemId = typeof input.itemId === 'string' ? input.itemId : ''
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return { next: null, result: fail('not_found') }
      const reason =
        input.reason === 'pause' ||
        input.reason === 'sold' ||
        input.reason === 'sold_elsewhere' ||
        input.reason === 'error'
          ? input.reason
          : 'pause'
      const updated = delistMock(item, reason, Date.now())
      const next = touchItem(current, itemId, {
        status: updated.status,
      })
      const sold = updated.status === 'sold'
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
              : `${item.name} ${updated.status === 'paused' ? 'pausado' : 'despublicado'}`,
            itemId,
            detail: reason,
          }),
        },
        result: ok(`delist-${itemId}-${reason}`),
      }
    }

    default:
      return { next: null, result: fail('invalid') }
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
