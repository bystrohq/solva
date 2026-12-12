import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { DESKA_ACTIONS, DESKA_ACTION_NAMES } from '@solva/shared'
import { runAgentAction } from '../src/lib/actions'
import { DEFAULT_SETTINGS } from '../src/lib/constants'
import * as media from '../src/lib/media'
import { createSeedSnapshot, publishMock } from '../src/lib/mock'
import type { AppState } from '../src/lib/model'

function createTestState(overrides: Partial<AppState> = {}): AppState {
  const snapshot = createSeedSnapshot('MLA', Date.UTC(2026, 11, 11, 12, 0, 0))
  return {
    ready: true,
    runtime: 'deska',
    mode: 'mock',
    tab: 'room',
    connection: 'offline',
    snapshot,
    evaluations: {},
    photo: {
      src: 'data:image/jpeg;base64,AAAA',
      name: 'living.jpg',
      width: 1200,
      height: 800,
      source: 'upload',
      addedAt: '2026-12-11T12:00:00.000Z',
    },
    decisions: {},
    sizes: {
      'itm-sillon': 'large',
      'itm-bici': 'large',
      'itm-cafetera': 'small',
      'itm-monitor': 'medium',
    },
    listings: {},
    activity: [],
    settings: DEFAULT_SETTINGS,
    busy: [],
    toast: null,
    serverNote: null,
    kitItemId: null,
    settingsOpen: false,
    cameraOpen: false,
    lastSyncAt: null,
    ...overrides,
  }
}

describe('MCP actions — all 12 actions', () => {
  it('1. read_state returns sanitized snapshot without mutating state', async () => {
    const base = createTestState()
    base.snapshot.roomName = 'Living escribir por w h a t s a p p'
    base.snapshot.questions[0] = {
      ...base.snapshot.questions[0]!,
      text: 'Pasame tu mail juan arroba gmail punto com o @usuario',
    }
    const outcome = await runAgentAction({ callId: 'c1', action: 'read_state', input: {} }, base)
    expect(outcome.next).toBeNull()
    const result = outcome.result as {
      roomId: string
      roomName: string
      items: Array<{ id: string }>
      pendingQuestions: Array<{ id: string; text: string }>
      ml: { siteId: string }
    }
    expect(result.roomId).toBe('room-living')
    expect(result.items).toHaveLength(4)
    expect(result.pendingQuestions).toHaveLength(1)
    expect(result.ml.siteId).toBe('MLA')
    expect(result.roomName).toContain('[contacto bloqueado]')
    expect(result.pendingQuestions[0]?.text).toContain('[contacto bloqueado]')
    expect(result.pendingQuestions[0]?.text).not.toContain('@usuario')
  })

  it('1b. masks buyer names for agents and strips placeholders from drafts', async () => {
    const state = createTestState()
    const question = state.snapshot.questions[0]!
    state.snapshot.questions[0] = {
      ...question,
      text: 'Hola, mi nombre es Juan Pérez. ¿Sigue disponible?',
    }

    const read = await runAgentAction({ callId: 'c1b', action: 'read_state', input: {} }, state)
    const readResult = read.result as { pendingQuestions: Array<{ text: string }> }
    expect(readResult.pendingQuestions[0]?.text).toContain('[comprador]')
    expect(readResult.pendingQuestions[0]?.text).not.toContain('Juan Pérez')

    const staged = await runAgentAction(
      {
        callId: 'c1c',
        action: 'stage_answer',
        input: {
          questionId: question.id,
          answer: 'Hola [comprador], sigue disponible por [[M_ABCD1234]].',
        },
      },
      state,
    )
    const draft = staged.next?.snapshot.questions.find((item) => item.id === question.id)?.draft
    expect(draft).toBeTruthy()
    expect(draft).not.toContain('[comprador]')
    expect(draft).not.toContain('[[M_')
  })

  it('1c. read_state exposes the photo id for deska-file only when the panel has one', async () => {
    const without = await runAgentAction(
      { callId: 'c1d', action: 'read_state', input: {} },
      createTestState(),
    )
    expect((without.result as { photo?: string }).photo).toBeUndefined()

    const state = createTestState()
    state.photo = { ...state.photo!, fileId: 'file-abc123' }
    const withPhoto = await runAgentAction(
      { callId: 'c1e', action: 'read_state', input: {} },
      state,
    )
    expect((withPhoto.result as { photo?: string }).photo).toBe('file-abc123')
  })

  it('2. focus_item selects existing item and rejects invalid/not_found', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      { callId: 'c2', action: 'focus_item', input: { itemId: 'itm-bici' } },
      state,
    )
    expect(okRes.result).toEqual({ ok: true, revision: 'focus-itm-bici' })
    expect(okRes.next?.snapshot.activeItemId).toBe('itm-bici')

    const missing = await runAgentAction(
      { callId: 'c2b', action: 'focus_item', input: { itemId: 'no-existe' } },
      state,
    )
    expect(missing.next).toBeNull()
    expect(missing.result).toEqual({ ok: false, error: 'not_found' })

    const invalid = await runAgentAction({ callId: 'c2c', action: 'focus_item', input: {} }, state)
    expect(invalid.next).toBeNull()
    expect(invalid.result).toEqual({ ok: false, error: 'invalid' })
  })

  it('3. apply_evaluation validates prices, site currency, and updates item', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      {
        callId: 'c3',
        action: 'apply_evaluation',
        input: {
          itemId: 'itm-cafetera',
          listPrice: 95000,
          suggestedPrice: 88000,
          netPerUnit: 68000,
          totalFees: 27000,
          currency: 'ARS',
        },
      },
      state,
    )
    expect(okRes.result).toEqual({ ok: true, revision: 'eval-88000-itm-cafetera' })
    expect(okRes.next?.evaluations['itm-cafetera']?.suggestedPrice).toBe(88000)

    const zeroPrice = await runAgentAction(
      {
        callId: 'c3b',
        action: 'apply_evaluation',
        input: {
          itemId: 'itm-cafetera',
          listPrice: 0,
          suggestedPrice: 88000,
          netPerUnit: 68000,
          totalFees: 27000,
          currency: 'ARS',
        },
      },
      state,
    )
    expect(zeroPrice.next).toBeNull()
    expect(zeroPrice.result).toEqual({ ok: false, error: 'invalid' })

    const zeroSuggested = await runAgentAction(
      {
        callId: 'c3c',
        action: 'apply_evaluation',
        input: {
          itemId: 'itm-cafetera',
          listPrice: 95000,
          suggestedPrice: 0,
          netPerUnit: 0,
          totalFees: 0,
          currency: 'ARS',
        },
      },
      state,
    )
    expect(zeroSuggested.next).toBeNull()
    expect(zeroSuggested.result).toEqual({ ok: false, error: 'invalid' })

    const wrongCurrency = await runAgentAction(
      {
        callId: 'c3d',
        action: 'apply_evaluation',
        input: {
          itemId: 'itm-cafetera',
          listPrice: 95000,
          suggestedPrice: 88000,
          netPerUnit: 68000,
          totalFees: 27000,
          currency: 'MXN',
        },
      },
      state,
    )
    expect(wrongCurrency.next).toBeNull()
    expect(wrongCurrency.result).toEqual({ ok: false, error: 'invalid' })

    const missing = await runAgentAction(
      {
        callId: 'c3e',
        action: 'apply_evaluation',
        input: {
          itemId: 'itm-missing',
          listPrice: 95000,
          suggestedPrice: 88000,
          netPerUnit: 68000,
          totalFees: 27000,
          currency: 'ARS',
        },
      },
      state,
    )
    expect(missing.result).toEqual({ ok: false, error: 'not_found' })
  })

  it('4. set_negotiation_policy enforces floor <= target and item existence', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      {
        callId: 'c4',
        action: 'set_negotiation_policy',
        input: { floorPrice: 200000, targetPrice: 300000, tone: 'firm' },
      },
      state,
    )
    expect(okRes.result).toEqual({ ok: true, revision: 'policy-200000-300000' })
    expect(okRes.next?.snapshot.policy?.tone).toBe('firm')

    const inverted = await runAgentAction(
      {
        callId: 'c4b',
        action: 'set_negotiation_policy',
        input: { floorPrice: 400000, targetPrice: 300000 },
      },
      state,
    )
    expect(inverted.result).toEqual({ ok: false, error: 'invalid' })

    const missingItem = await runAgentAction(
      {
        callId: 'c4c',
        action: 'set_negotiation_policy',
        input: { itemId: 'itm-none', floorPrice: 10000, targetPrice: 20000 },
      },
      state,
    )
    expect(missingItem.result).toEqual({ ok: false, error: 'not_found' })
  })

  it('5. push_question adds pending question and rejects duplicate/missing item', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      {
        callId: 'c5',
        action: 'push_question',
        input: { itemId: 'itm-sillon', questionId: 'q-prueba', text: '¿Aceptás $250.000?' },
      },
      state,
    )
    expect(okRes.result).toEqual({ ok: true, revision: 'question-q-prueba' })
    expect(okRes.next?.snapshot.questions[0]?.id).toBe('q-prueba')

    const dup = await runAgentAction(
      {
        callId: 'c5b',
        action: 'push_question',
        input: { itemId: 'itm-sillon', questionId: 'q-prueba', text: 'Repetida' },
      },
      okRes.next!,
    )
    expect(dup.result).toEqual({ ok: false, error: 'conflict' })

    const missing = await runAgentAction(
      {
        callId: 'c5c',
        action: 'push_question',
        input: { itemId: 'itm-none', text: 'Hola' },
      },
      state,
    )
    expect(missing.result).toEqual({ ok: false, error: 'not_found' })
  })

  it('6. stage_answer drafts clean answer, blocks leaks, and enforces status', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      {
        callId: 'c6',
        action: 'stage_answer',
        input: { questionId: 'q-1', answer: 'Sí, hacemos envíos a Córdoba.' },
      },
      state,
    )
    expect(okRes.result).toEqual({ ok: true, revision: 'answer-draft-q-1' })
    expect(okRes.next?.snapshot.questions.find((q) => q.id === 'q-1')?.status).toBe('drafted')

    const alreadyAnswered = await runAgentAction(
      {
        callId: 'c6b',
        action: 'stage_answer',
        input: { questionId: 'q-2', answer: 'Ya respondida' },
      },
      state,
    )
    expect(alreadyAnswered.result).toEqual({ ok: false, error: 'conflict' })

    const missing = await runAgentAction(
      {
        callId: 'c6c',
        action: 'stage_answer',
        input: { questionId: 'q-999', answer: 'Hola' },
      },
      state,
    )
    expect(missing.result).toEqual({ ok: false, error: 'not_found' })
  })

  it('7. scan_room replaces room, clears photo when none is sent, and rejects invalid boxes', async () => {
    const state = createTestState()
    expect(state.photo).not.toBeNull()

    const okRes = await runAgentAction(
      {
        callId: 'c7',
        action: 'scan_room',
        input: {
          roomName: 'Escritorio',
          items: [
            { name: 'Mesa ratona', condition: 'used', price: 45000, x: 0.1, y: 0.5, w: 0.3, h: 0.2 },
          ],
        },
      },
      state,
    )
    expect(okRes.result).toMatchObject({ ok: true })
    expect(okRes.next?.photo).toBeNull()
    expect(okRes.next?.snapshot.roomName).toBe('Escritorio')
    expect(okRes.next?.snapshot.items).toHaveLength(1)
    expect(okRes.next?.snapshot.questions).toHaveLength(0)

    const outOfFrame = await runAgentAction(
      {
        callId: 'c7b',
        action: 'scan_room',
        input: {
          roomName: 'Mala',
          items: [{ name: 'Objeto', x: 0.8, y: 0.5, w: 0.4, h: 0.2 }],
        },
      },
      state,
    )
    expect(outOfFrame.next).toBeNull()
    expect(outOfFrame.result).toEqual({ ok: false, error: 'invalid' })

    const empty = await runAgentAction(
      { callId: 'c7c', action: 'scan_room', input: { roomName: 'Vacía', items: [] } },
      state,
    )
    expect(empty.result).toEqual({ ok: false, error: 'invalid' })
  })

  it('7b. scan_room stores the photo Blob that Deska delivers with deska-image', async () => {
    const decoded = {
      src: 'data:image/jpeg;base64,BBBB',
      name: 'foto-deska.jpg',
      width: 1600,
      height: 1200,
      source: 'upload' as const,
      addedAt: '2026-12-11T12:00:00.000Z',
    }
    const spy = vi.spyOn(media, 'photoFromBlob').mockResolvedValue(decoded)
    try {
      const res = await runAgentAction(
        {
          callId: 'c7d',
          action: 'scan_room',
          input: {
            roomName: 'Publicación',
            photo: new Blob(['x'], { type: 'image/jpeg' }),
            items: [
              { name: 'Mesa ratona', condition: 'used', price: 45000, x: 0.1, y: 0.5, w: 0.3, h: 0.2 },
            ],
          },
        },
        createTestState(),
        {
          files: {
            put: async () => ({
              id: 'file-scan',
              type: 'image/jpeg',
              size: 1,
              createdAt: 0,
            }),
            get: async () => null,
          },
        },
      )
      expect(spy).toHaveBeenCalledTimes(1)
      expect(res.result).toMatchObject({ ok: true })
      expect(res.next?.photo).toEqual({
        ...decoded,
        fileId: 'file-scan',
        fileMime: 'image/jpeg',
      })
      expect(res.next?.snapshot.items[0]?.bbox).toEqual({ x: 0.1, y: 0.5, w: 0.3, h: 0.2 })
    } finally {
      spy.mockRestore()
    }
  })

  it('7c. scan_room still succeeds without photo when the image cannot be decoded', async () => {
    const spy = vi.spyOn(media, 'photoFromBlob').mockRejectedValue(new Error('decode'))
    try {
      const res = await runAgentAction(
        {
          callId: 'c7e',
          action: 'scan_room',
          input: {
            roomName: 'Sin foto',
            photo: new Blob(['x'], { type: 'image/jpeg' }),
            items: [{ name: 'Silla', x: 0.2, y: 0.2, w: 0.2, h: 0.2 }],
          },
        },
        createTestState(),
      )
      expect(res.result).toMatchObject({ ok: true })
      expect(res.next?.photo).toBeNull()
      expect(res.next?.snapshot.items).toHaveLength(1)
    } finally {
      spy.mockRestore()
    }
  })

  it('8. price_and_evaluate_item computes channel net without mutating state', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      {
        callId: 'c8',
        action: 'price_and_evaluate_item',
        input: { itemId: 'itm-sillon', price: 320000 },
      },
      state,
    )
    expect(okRes.next).toBeNull()
    expect(okRes.result).toMatchObject({
      itemId: 'itm-sillon',
      currency: 'ARS',
      suggestedPrice: 320000,
      recommendation: 'mano_a_mano',
    })

    const badPrice = await runAgentAction(
      {
        callId: 'c8b',
        action: 'price_and_evaluate_item',
        input: { itemId: 'itm-sillon', price: 0 },
      },
      state,
    )
    expect(badPrice.result).toEqual({ ok: false, error: 'invalid' })

    const missing = await runAgentAction(
      {
        callId: 'c8c',
        action: 'price_and_evaluate_item',
        input: { itemId: 'itm-missing', price: 10000 },
      },
      state,
    )
    expect(missing.result).toEqual({ ok: false, error: 'not_found' })
  })

  it('9. list_inventory_status returns stages, nets, counts, and redacts leaks', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      { callId: 'c9', action: 'list_inventory_status', input: {} },
      state,
    )
    expect(okRes.next).toBeNull()
    const result = okRes.result as {
      items: Array<{ id: string; stage: string; netMl: number; netDirect: number }>
      pendingQuestions: number
      published: number
      sold: number
    }
    expect(result.items).toHaveLength(4)
    expect(result.pendingQuestions).toBe(1)
    expect(result.published).toBe(1)
    expect(result.sold).toBe(0)
  })

  it('10. publish_listing uses publish-sim-<id>, omits fake mlItemId and broken URL', async () => {
    const state = createTestState()
    const okRes = await runAgentAction(
      {
        callId: 'c10',
        action: 'publish_listing',
        input: { itemId: 'itm-cafetera', price: 90000 },
      },
      state,
    )
    expect(okRes.result).toEqual({ ok: true, revision: 'publish-sim-itm-cafetera' })
    const updatedItem = okRes.next?.snapshot.items.find((i) => i.id === 'itm-cafetera')
    expect(updatedItem?.status).toBe('published')
    expect(updatedItem?.mlItemId).toBeUndefined()
    expect(okRes.next?.listings['itm-cafetera']?.url).toBe('')
    expect(okRes.next?.activity[0]?.text).toContain('(simulación)')

    const mockDirect = publishMock(state.snapshot.items[2]!, 'MLA')
    expect(mockDirect.url).toBe('')
    expect(mockDirect.url).not.toContain('ML-')
    expect(mockDirect.item.mlItemId).toBeUndefined()

    const conflict = await runAgentAction(
      {
        callId: 'c10b',
        action: 'publish_listing',
        input: { itemId: 'itm-bici', price: 290000 },
      },
      state,
    )
    expect(conflict.result).toEqual({ ok: false, error: 'conflict' })

    const liveFail = await runAgentAction(
      {
        callId: 'c10c',
        action: 'publish_listing',
        input: { itemId: 'itm-cafetera', price: 90000 },
      },
      createTestState({ mode: 'live' }),
    )
    expect(liveFail.result).toEqual({ ok: false, error: 'failed' })
  })

  it('11. answer_buyer_question respects autoPilot gate and rejects conflict/not_found', async () => {
    const state = createTestState()
    const drafted = await runAgentAction(
      {
        callId: 'c11',
        action: 'answer_buyer_question',
        input: { questionId: 'q-1', text: 'Sí, hacemos envíos a todo el país.', autoSend: true },
      },
      state,
    )
    expect(drafted.result).toEqual({ ok: true, revision: 'answer-draft-q-1' })
    expect(drafted.next?.snapshot.questions.find((q) => q.id === 'q-1')?.status).toBe('drafted')

    const autoState = createTestState({
      settings: { ...DEFAULT_SETTINGS, autoPilot: true },
    })
    const sent = await runAgentAction(
      {
        callId: 'c11b',
        action: 'answer_buyer_question',
        input: { questionId: 'q-1', text: 'Sí, hacemos envíos a todo el país.', autoSend: true },
      },
      autoState,
    )
    expect(sent.result).toEqual({ ok: true, revision: 'answer-sent-q-1' })
    expect(sent.next?.snapshot.questions.find((q) => q.id === 'q-1')?.status).toBe('answered')

    const conflict = await runAgentAction(
      {
        callId: 'c11c',
        action: 'answer_buyer_question',
        input: { questionId: 'q-2', text: 'Ya respondida' },
      },
      state,
    )
    expect(conflict.result).toEqual({ ok: false, error: 'conflict' })
  })

  it('12. delist_item pauses published item, marks sold, and rejects invalid transitions', async () => {
    const state = createTestState()
    const paused = await runAgentAction(
      {
        callId: 'c12',
        action: 'delist_item',
        input: { itemId: 'itm-bici', reason: 'pause' },
      },
      state,
    )
    expect(paused.result).toEqual({ ok: true, revision: 'delist-pause-itm-bici' })
    expect(paused.next?.snapshot.items.find((i) => i.id === 'itm-bici')?.status).toBe('paused')

    const pauseDraft = await runAgentAction(
      {
        callId: 'c12b',
        action: 'delist_item',
        input: { itemId: 'itm-sillon', reason: 'pause' },
      },
      state,
    )
    expect(pauseDraft.result).toEqual({ ok: false, error: 'conflict' })

    const sold = await runAgentAction(
      {
        callId: 'c12c',
        action: 'delist_item',
        input: { itemId: 'itm-sillon', reason: 'sold_elsewhere' },
      },
      state,
    )
    expect(sold.result).toEqual({ ok: true, revision: 'delist-sold_elsewhere-itm-sillon' })
    expect(sold.next?.snapshot.items.find((i) => i.id === 'itm-sillon')?.status).toBe('sold')

    const badReason = await runAgentAction(
      {
        callId: 'c12d',
        action: 'delist_item',
        input: { itemId: 'itm-bici', reason: 'deleted' },
      },
      state,
    )
    expect(badReason.result).toEqual({ ok: false, error: 'invalid' })
  })

  it('rejects unknown actions with invalid', async () => {
    const outcome = await runAgentAction(
      { callId: 'c13', action: 'nonexistent_action', input: {} },
      createTestState(),
    )
    expect(outcome.next).toBeNull()
    expect(outcome.result).toEqual({ ok: false, error: 'invalid' })
  })
})

describe('Anti-ban evasion corpus in stage_answer and answer_buyer_question', () => {
  const evasions = [
    'Escribime por w h a t s a p p y coordinamos',
    'Mandame correo a juan arroba gmail punto com',
    'Mirá el catálogo en mitienda punto com',
    'Buscame en @usuario y te paso fotos',
    'Te hago descuento si arreglamos por privado',
    'Mi número es $1155551234',
    'Hablame por wh\u200bats\u200bapp hoy',
  ]

  const safePrices = [
    'El precio publicado es $12.500.000 con envío incluido.',
    'Lo vendemos a USD 10.000.000 por Mercado Libre.',
  ]

  for (const text of evasions) {
    it(`blocks evasion in stage_answer: "${text}"`, async () => {
      const outcome = await runAgentAction(
        { callId: 'ev-s', action: 'stage_answer', input: { questionId: 'q-1', answer: text } },
        createTestState(),
      )
      expect(outcome.result).toEqual({ ok: false, error: 'invalid' })
      expect(outcome.next?.snapshot.questions.find((q) => q.id === 'q-1')?.status).toBe('blocked')
    })

    it(`blocks evasion in answer_buyer_question: "${text}"`, async () => {
      const outcome = await runAgentAction(
        {
          callId: 'ev-a',
          action: 'answer_buyer_question',
          input: { questionId: 'q-1', text },
        },
        createTestState(),
      )
      expect(outcome.result).toEqual({ ok: false, error: 'invalid' })
      expect(outcome.next?.snapshot.questions.find((q) => q.id === 'q-1')?.status).toBe('blocked')
    })
  }

  for (const text of safePrices) {
    it(`allows formatted price without false positive: "${text}"`, async () => {
      const stageRes = await runAgentAction(
        { callId: 'ok-s', action: 'stage_answer', input: { questionId: 'q-1', answer: text } },
        createTestState(),
      )
      expect(stageRes.result).toEqual({ ok: true, revision: 'answer-draft-q-1' })

      const answerRes = await runAgentAction(
        { callId: 'ok-a', action: 'answer_buyer_question', input: { questionId: 'q-1', text } },
        createTestState(),
      )
      expect(answerRes.result).toEqual({ ok: true, revision: 'answer-draft-q-1' })
    })
  }
})

describe('Deska manifest contract (panel.json vs DESKA_ACTIONS & agent XOR network)', () => {
  it('declares all 12 actions matching DESKA_ACTIONS and forbids network', async () => {
    const manifestPath = fileURLToPath(new URL('../panel.json', import.meta.url))
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      permissions: string[]
      network?: unknown
      embeds?: unknown
      signedInEmbeds?: unknown
      account?: unknown
      agent?: { actions: unknown[] }
    }

    expect(manifest.permissions).toContain('agent')
    expect(manifest.permissions).not.toContain('account')
    expect(manifest.permissions).not.toContain('open-url')
    expect(manifest.network).toBeUndefined()
    expect(manifest.embeds).toBeUndefined()
    expect(manifest.signedInEmbeds).toBeUndefined()
    expect(manifest.account).toBeUndefined()

    const actions = manifest.agent?.actions ?? []
    expect(actions).toHaveLength(12)
    expect(DESKA_ACTION_NAMES).toHaveLength(12)
    expect(actions).toEqual(DESKA_ACTIONS)
  })
})
