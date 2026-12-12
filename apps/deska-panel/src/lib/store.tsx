/**
 * Estado + comandos del panel. Un solo store para que las tres vistas
 * (Cuarto, Mesa de ventas, Bandeja) vean lo mismo.
 *
 * Reglas:
 *  - el snapshot del contrato manda; lo local (foto, decisiones) vive al lado;
 *  - en `mock` nada sale a internet;
 *  - en `live` el SSE sólo invalida: siempre se vuelve a leer `GET /api/state`;
 *  - en Deska carpeta no hay red: todo se persiste en `deska.storage`.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  detectAllContactLeaks,
  type BlockReason,
  type BuyerQuestion,
  type CountrySite,
  type EvaluationResult,
  type ItemSize,
  type NegotiationPolicy,
  type NegotiationTone,
  type PanelEvaluationView,
  type PanelSnapshot,
  type RoomItem,
} from '@solva/shared'
import { createActionQueue, detectRuntime } from './actionQueue'
import {
  ApiError,
  delistItem,
  evaluateItem,
  getState,
  isServerUp,
  mlAuthUrl,
  mlPermalink,
  negotiateQuestion,
  publishItem,
  replyToQuestion,
  savePolicy,
  scanRoom,
  simulateQuestion as postSimulateQuestion,
  subscribeEvents,
} from './api'
import { runAgentAction } from './actions'
import { scaleFallbackPrice, type CameraCaptureResult } from './camera'
import { compareChannels } from './compare'
import {
  DEFAULT_SETTINGS,
  DEMO_PHOTO_URL,
  DEMO_SELLER,
  ITEM_TEMPLATES,
  SITE_OPTIONS,
  siteLabel,
} from './constants'
import {
  MOCK_INIT,
  createMockBridge,
  getBridge,
  readyWithTimeout,
  type DeskaBridge,
  type DeskaInit,
  type DeskaStorageEvent,
} from './deska'
import { clamp01, money, sanitizeName, uid } from './format'
import {
  dataUrlToBase64,
  dataUrlToBlob,
  fileToDataUrl,
  imageSize,
  isImageFile,
  MAX_IMAGE_BYTES,
  photoFromBlob,
} from './media'
import {
  createSeedSnapshot,
  delistMock,
  detectObjects,
  draftAnswer,
  estimateFallbackPrice,
  evaluationFor,
  nextQuestion,
  publishMock,
} from './mock'
import type {
  ActivityEvent,
  AgentPipelineState,
  AppState,
  DataMode,
  Decision,
  EvaluationMeta,
  PanelCommands,
  PhotoState,
  Settings,
  Store,
  Tab,
} from './model'
import { priceOf } from './model'

const STORAGE_KEY = 'solva/panel/v2'

interface Persisted {
  version: 2
  snapshot: PanelSnapshot
  evaluations: Record<string, PanelEvaluationView>
  evalMeta?: Record<string, EvaluationMeta>
  photo: PhotoState | null
  decisions: Record<string, Decision>
  sizes: Record<string, ItemSize>
  listings: Record<string, { url: string; publishedAt: string }>
  activity: ActivityEvent[]
  settings: Settings
  mode: DataMode
  tab: Tab
  lastSyncAt: string | null
}

const BLOCK_LABEL: Record<BlockReason, string> = {
  phone: 'teléfono',
  whatsapp: 'WhatsApp',
  email: 'email',
  url: 'link',
  social: 'red social',
  other_contact: 'contacto',
}

function bootstrap(): AppState {
  return {
    ready: false,
    runtime: 'booting',
    mode: 'mock',
    tab: 'room',
    connection: 'offline',
    snapshot: createSeedSnapshot('MLA'),
    evaluations: {},
    evalMeta: {},
    pipeline: null,
    photo: null,
    decisions: {},
    sizes: {},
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
  }
}

function event(
  kind: ActivityEvent['kind'],
  text: string,
  extra: Partial<ActivityEvent> = {},
): ActivityEvent {
  return { id: uid('evt'), at: new Date().toISOString(), kind, text, ...extra }
}

function evaluationView(result: EvaluationResult): PanelEvaluationView {
  return {
    itemId: result.itemId,
    listPrice: result.net.listPrice,
    suggestedPrice: result.suggestedPrice,
    netPerUnit: result.net.netPerUnit,
    totalFees: result.net.totalFees,
    currency: result.currency,
    confidence: result.confidence,
    rationale: result.rationale,
    comparableCount: result.comparableCount,
    priceRange: result.priceRange,
    fees: result.net.fees,
    ...(result.recommendedChannel ? { recommendedChannel: result.recommendedChannel } : {}),
    ...(result.directNet ? { directNet: result.directNet } : {}),
    ...(result.fbWaKit ? { fbWaKit: result.fbWaKit } : {}),
    updatedAt: result.createdAt,
  }
}

function evaluationMeta(result: EvaluationResult): EvaluationMeta {
  return {
    source: result.source,
    comps: result.comps ?? [],
    mlFeesConfirmed: result.rationale.includes('Costos reales confirmados con Mercado Libre'),
    ...(result.recommendedChannel ? { recommendedChannel: result.recommendedChannel } : {}),
    rationale: result.rationale,
  }
}

function humanizeWarning(warning: string | null | undefined): string | null {
  if (!warning) return null
  const text = warning.trim()
  if (!text) return null
  const lower = text.toLowerCase()
  if (lower.includes('llm_api_key') || lower.includes('api_key')) {
    return 'La detección automática con IA no está disponible ahora. Usamos detección local.'
  }
  if (
    lower.includes('501') ||
    lower.includes('not_implemented') ||
    lower.includes('/api/scan-room') ||
    lower.includes('/api/items/') ||
    lower.includes('post /api/')
  ) {
    return 'Usamos simulación local para completar este paso.'
  }
  if (lower.includes('localhost:3456') || lower.includes('127.0.0.1:3456')) {
    return 'No pudimos conectar con el servicio. Seguimos en simulación.'
  }
  return text.replace(/Backend real/gi, 'Conectado')
}

function templateSize(name: string): ItemSize {
  const template = ITEM_TEMPLATES.find((candidate) => candidate.name === name)
  return template?.size ?? 'medium'
}

function buildPersisted(state: AppState): Persisted {
  return {
    version: 2,
    snapshot: state.snapshot,
    evaluations: state.evaluations,
    evalMeta: state.evalMeta,
    photo: state.photo,
    decisions: state.decisions,
    sizes: state.sizes,
    listings: state.listings,
    activity: state.activity.slice(0, 60),
    settings: state.settings,
    mode: state.mode,
    tab: state.tab,
    lastSyncAt: state.lastSyncAt,
  }
}

function isPersisted(value: unknown): value is Persisted {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const candidate = value as Partial<Persisted>
  return candidate.version === 2 && typeof candidate.snapshot === 'object' && candidate.snapshot !== null
}

function applyPersisted(previous: AppState, saved: Persisted): AppState {
  return {
    ...previous,
    mode: previous.runtime === 'deska' ? 'mock' : saved.mode,
    snapshot: saved.snapshot,
    evaluations: saved.evaluations ?? {},
    evalMeta: saved.evalMeta ?? {},
    photo: saved.photo ?? null,
    decisions: saved.decisions ?? {},
    sizes:
      saved.sizes ??
      Object.fromEntries(saved.snapshot.items.map((item) => [item.id, templateSize(item.name)])),
    listings: saved.listings ?? {},
    activity: saved.activity ?? [],
    settings: { ...DEFAULT_SETTINGS, ...saved.settings },
    tab: saved.tab ?? previous.tab,
    lastSyncAt: saved.lastSyncAt ?? null,
  }
}

async function readPersisted(bridge: DeskaBridge, mock: boolean): Promise<Persisted | null> {
  // El panel arranca siempre con la foto de ejemplo. Una foto subida en una sesión
  // anterior queda como data URL gigante en storage y, al reabrir, aparecía sobre
  // los objetos de ejemplo: imagen real con títulos demo. Si no es la ilustración
  // del paquete, se vuelve a la ilustración.
  const migrate = (persisted: Persisted): Persisted => {
    if (!persisted.photo) return persisted
    if (persisted.photo.src === DEMO_PHOTO_URL) return persisted
    return {
      ...persisted,
      photo: {
        ...persisted.photo,
        src: DEMO_PHOTO_URL,
        source: 'demo',
        name: 'Living de ejemplo (ilustración)',
      },
    }
  }
  try {
    const stored = await bridge.storage.get<Persisted>(STORAGE_KEY)
    if (isPersisted(stored)) return migrate(stored)
  } catch {
    /* storage vacío o panel cerrado */
  }
  if (mock) {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (isPersisted(parsed)) return migrate(parsed)
      }
    } catch {
      /* localStorage bloqueado */
    }
  }
  return null
}

const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore() fuera de <StoreProvider>')
  return store
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(bootstrap)
  const stateRef = useRef(state)
  const bridgeRef = useRef<DeskaBridge>(createMockBridge())
  const hostMockRef = useRef(true)
  const initRef = useRef<DeskaInit | null>(null)
  const processedRef = useRef(new Set<string>())
  const lastPersistedJsonRef = useRef<string | null>(null)
  const skipNextSaveRef = useRef(false)
  const pipelineRunRef = useRef(0)
  const pipelineAbortRef = useRef<AbortController | null>(null)
  const [hostTheme, setHostTheme] = useState<'light' | 'dark'>('light')

  useEffect(() => {
    return () => {
      pipelineRunRef.current += 1
      pipelineAbortRef.current?.abort()
      pipelineAbortRef.current = null
    }
  }, [])

  const set = useCallback((updater: AppState | ((previous: AppState) => AppState)) => {
    setState((previous) => {
      const next = typeof updater === 'function' ? updater(previous) : updater
      stateRef.current = next
      return next
    })
  }, [])

  const pushToast = useCallback(
    (kind: 'ok' | 'bad' | 'info', text: string) => {
      set((previous) => ({ ...previous, toast: { id: uid('toast'), kind, text } }))
    },
    [set],
  )

  /**
   * Guarda la foto como JPEG en `deska.files` para que `read_state` la entregue
   * al agente con `format: "deska-file"`. Deska convierte a PNG con `nativeImage`
   * y no decodifica WebP, por eso nunca se guarda el archivo original tal cual.
   * Fuera de Deska no hay `files`: la foto igual se muestra y se persiste.
   */
  const keepPhotoFile = useCallback(async (file: Blob): Promise<string | null> => {
    const files = bridgeRef.current.files
    if (!files) return null
    try {
      const kept = await files.put(file)
      return kept.id
    } catch {
      return null
    }
  }, [])

  // --- Tema ---------------------------------------------------------------
  useEffect(() => {
    let mode: 'light' | 'dark' = hostTheme
    if (state.settings.theme !== 'auto') mode = state.settings.theme
    else if (state.runtime === 'browser') {
      const prefersDark =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
      if (!initRef.current) mode = prefersDark ? 'dark' : 'light'
    }
    document.documentElement.dataset.theme = mode
  }, [state.settings.theme, state.runtime, hostTheme])

  // --- Boot: listeners ANTES de ready(), host, storage, servidor, snapshot -
  useEffect(() => {
    let disposed = false
    const { bridge, mock } = getBridge()
    bridgeRef.current = bridge
    hostMockRef.current = mock

    let resolveReady!: () => void
    const whenReady = new Promise<void>((resolve) => {
      resolveReady = resolve
    })

    const persistState = async (next: AppState): Promise<boolean> => {
      const payload = buildPersisted(next)
      const serialized = JSON.stringify(payload)
      lastPersistedJsonRef.current = serialized
      skipNextSaveRef.current = true
      const written = await bridge.storage.set(STORAGE_KEY, payload)
      if (mock) {
        try {
          globalThis.localStorage?.setItem(STORAGE_KEY, serialized)
        } catch {
          /* cuota llena o localStorage bloqueado */
        }
      }
      return written !== false
    }

    const queue = createActionQueue<AppState>({
      whenReady,
      getState: () => stateRef.current,
      applyState: (next) => {
        stateRef.current = next
        if (!disposed) set(next)
      },
      execute: (call, current) =>
        runAgentAction(call, current, { files: bridgeRef.current.files }),
      persist: persistState,
      respond: async (callId, result) => bridge.agent?.respond(callId, result),
    })

    // Regla del SDK de Deska: registrar listeners ANTES de ready().
    const offTheme = bridge.on('theme', (payload) => {
      const mode = payload?.theme?.mode ?? payload?.mode
      if (mode === 'dark' || mode === 'light') setHostTheme(mode)
    })

    const offAction = bridge.on('agent.action', (call) => {
      void queue.enqueue(call)
    })

    const offStorage = bridge.on('storage', (evt: DeskaStorageEvent) => {
      if (disposed || !stateRef.current.ready) return
      if (evt?.key && evt.key !== STORAGE_KEY) return
      if (evt?.keys && !evt.keys.includes(STORAGE_KEY)) return
      if (evt?.removed) return

      void (async () => {
        const saved = isPersisted(evt?.value)
          ? evt.value
          : await readPersisted(bridge, mock)
        if (disposed || !saved) return
        const incomingJson = JSON.stringify(saved)
        if (incomingJson === lastPersistedJsonRef.current) return
        lastPersistedJsonRef.current = incomingJson
        skipNextSaveRef.current = true
        set((previous) => applyPersisted(previous, saved))
      })()
    })

    void (async () => {
      let init: DeskaInit | null = null
      try {
        init = await readyWithTimeout(bridge)
        if (disposed) return
        initRef.current = init
        if (init.theme?.mode === 'dark' || init.theme?.mode === 'light') {
          setHostTheme(init.theme.mode)
        }
      } catch {
        if (disposed) return
        initRef.current = null
      }

      const saved = await readPersisted(bridge, mock)
      if (disposed) return

      const runtime = detectRuntime(
        mock,
        init,
        typeof window !== 'undefined' ? window.location : null,
      )
      // En connector / modo carpeta no hay red: saltear isServerUp() ahorra ~1,8 s.
      const skipServerCheck = init?.place === 'connector' || runtime === 'deska'
      const serverUp = skipServerCheck ? false : await isServerUp()
      if (disposed) return

      const mode: DataMode =
        runtime === 'deska' ? 'mock' : saved?.mode ?? (serverUp ? 'live' : 'mock')

      let snapshot = saved?.snapshot ?? createSeedSnapshot('MLA')
      if (mode === 'live' && serverUp) {
        try {
          snapshot = await getState()
        } catch {
          /* el SSE reintenta */
        }
      }
      if (disposed) return

      const bootedState: AppState = {
        ...stateRef.current,
        ready: true,
        runtime,
        mode,
        connection: serverUp ? 'live' : 'offline',
        snapshot,
        evaluations: saved?.evaluations ?? {},
        evalMeta: saved?.evalMeta ?? {},
        pipeline: null,
        photo: saved?.photo ?? null,
        decisions: saved?.decisions ?? {},
        sizes:
          saved?.sizes ??
          Object.fromEntries(snapshot.items.map((item) => [item.id, templateSize(item.name)])),
        listings: saved?.listings ?? {},
        activity: saved?.activity ?? [],
        settings: { ...DEFAULT_SETTINGS, ...saved?.settings },
        tab: saved?.tab ?? 'room',
        lastSyncAt: saved?.lastSyncAt ?? null,
        serverNote:
          runtime === 'deska'
            ? 'Modo carpeta: sin red. Los datos viven acá y las acciones MCP son la entrada.'
            : null,
      }

      lastPersistedJsonRef.current = JSON.stringify(buildPersisted(bootedState))
      skipNextSaveRef.current = true
      stateRef.current = bootedState
      set(bootedState)
      resolveReady()

      void bridge
        .setTitle(
          `${snapshot.items.length} ítems · ${
            snapshot.questions.filter((question) => question.status === 'pending').length
          } preguntas`,
        )
        .catch(() => {})
    })()

    return () => {
      disposed = true
      offTheme()
      offAction()
      offStorage()
    }
  }, [set])

  // --- Persistencia -------------------------------------------------------
  useEffect(() => {
    if (!state.ready) return
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false
      return
    }
    const timer = setTimeout(() => {
      const payload = buildPersisted(state)
      const serialized = JSON.stringify(payload)
      if (serialized === lastPersistedJsonRef.current) return
      lastPersistedJsonRef.current = serialized
      void bridgeRef.current.storage.set(STORAGE_KEY, payload).catch(() => {})
      if (hostMockRef.current) {
        try {
          globalThis.localStorage?.setItem(STORAGE_KEY, serialized)
        } catch {
          /* cuota llena o localStorage bloqueado */
        }
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [
    state.ready,
    state.snapshot,
    state.evaluations,
    state.evalMeta,
    state.photo,
    state.decisions,
    state.sizes,
    state.listings,
    state.activity,
    state.settings,
    state.mode,
    state.tab,
    state.lastSyncAt,
  ])

  // --- Título del canvas --------------------------------------------------
  useEffect(() => {
    if (!state.ready) return
    const pending = state.snapshot.questions.filter(
      (question) => question.status === 'pending' || question.status === 'drafted',
    ).length
    void bridgeRef.current
      .setTitle(`${state.snapshot.items.length} ítems · ${pending} preguntas`)
      .catch(() => {})
  }, [state.ready, state.snapshot.items.length, state.snapshot.questions])

  // --- Toast autodestructivo ---------------------------------------------
  useEffect(() => {
    if (!state.toast) return
    const timer = setTimeout(() => set((previous) => ({ ...previous, toast: null })), 4200)
    return () => clearTimeout(timer)
  }, [state.toast, set])

  // --- SSE: invalidación del snapshot + eventos en vivo -------------------
  useEffect(() => {
    if (!state.ready || state.mode !== 'live' || state.runtime === 'deska') return
    let alive = true

    const commitServer = (live: PanelSnapshot) => {
      if (!alive) return
      set((previous) => ({
        ...previous,
        snapshot: live,
        connection: 'live',
        lastSyncAt: live.updatedAt,
      }))
    }

    const refresh = async () => {
      try {
        commitServer(await getState())
      } catch {
        if (alive) set((previous) => ({ ...previous, connection: 'offline' }))
      }
    }

    const stop = subscribeEvents({
      onStatus: (status) => {
        if (!alive) return
        set((previous) => ({ ...previous, connection: status }))
      },
      onEvent: (name, data) => {
        if (name === 'question:received') {
          const question = (data as { question?: BuyerQuestion } | null)?.question
          if (question) {
            if (!processedRef.current.has(question.id)) {
              processedRef.current.add(question.id)
              set((previous) => ({
                ...previous,
                activity: [
                  event('question', `Pregunta de ${question.asker ?? 'un comprador'}`, {
                    itemId: question.itemId,
                    detail: question.text,
                  }),
                  ...previous.activity,
                ].slice(0, 60),
                toast: { id: uid('toast'), kind: 'info', text: 'Llegó una pregunta nueva.' },
              }))
              if (question.status === 'pending') {
                if (stateRef.current.settings.autoPilot) {
                  setTimeout(() => void autoAnswer(question.id), 1_400)
                } else {
                  // El broker siempre propone: aunque no esté en automático, deja el
                  // borrador listo para aprobar. Nunca envía solo.
                  setTimeout(() => void generateDraft(question.id), 700)
                }
              }
            }
          }
        }
        if (name === 'item:sold') {
          const payload = data as { itemId?: string } | null
          set((previous) => ({
            ...previous,
            activity: [
              event('sold', 'Un ítem se vendió', {
                itemId: payload?.itemId,
              }),
              ...previous.activity,
            ].slice(0, 60),
          }))
        }
        void refresh()
      },
    })

    void refresh()
    return () => {
      alive = false
      stop()
    }
    // `autoAnswer` es estable en la práctica: lee el estado por ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ready, state.mode, state.runtime, set])

  // --- Comandos -----------------------------------------------------------
  const setTab = useCallback(
    (tab: Tab) => set((previous) => ({ ...previous, tab, settingsOpen: false })),
    [set],
  )

  const cancelPipeline = useCallback(
    (clearUi = true) => {
      pipelineRunRef.current += 1
      pipelineAbortRef.current?.abort()
      pipelineAbortRef.current = null
      if (clearUi) {
        set((previous) => (previous.pipeline ? { ...previous, pipeline: null } : previous))
      }
    },
    [set],
  )

  const dismissPipeline = useCallback(() => {
    cancelPipeline(true)
  }, [cancelPipeline])

  const startVisionPipeline = useCallback((): string => {
    cancelPipeline(false)
    const runId = uid('pipe')
    const initial: AgentPipelineState = {
      runId,
      active: true,
      total: 0,
      completed: 0,
      failed: 0,
      steps: {
        vision: 'active',
        comps: 'pending',
        channels: 'pending',
        ready: 'pending',
      },
    }
    set((previous) => ({ ...previous, pipeline: initial }))
    return runId
  }, [cancelPipeline, set])

  const persistPolicy = useCallback(
    async (
      patch: {
        floorPrice?: number
        targetPrice?: number
        maxAutoDiscountPct?: number
        tone?: NegotiationTone
        autoReply?: boolean
      },
      options?: { silent?: boolean },
    ): Promise<boolean> => {
      const current = stateRef.current
      const existing = current.snapshot.policy
      const focus =
        current.snapshot.items.find((item) => item.id === current.snapshot.activeItemId) ??
        current.snapshot.items[0]
      const fallbackTarget = existing?.targetPrice ?? focus?.price ?? 100_000
      const fallbackFloor = existing?.floorPrice ?? Math.round(fallbackTarget * 0.85)
      const floorPrice = patch.floorPrice ?? fallbackFloor
      const targetPrice = patch.targetPrice ?? fallbackTarget
      const maxAutoDiscountPct = patch.maxAutoDiscountPct ?? existing?.maxAutoDiscountPct ?? 15
      const tone = patch.tone ?? existing?.tone ?? 'friendly'
      const autoReply = patch.autoReply ?? existing?.autoReply ?? current.settings.autoPilot

      if (
        !Number.isFinite(floorPrice) ||
        floorPrice < 0 ||
        !Number.isFinite(targetPrice) ||
        targetPrice < floorPrice ||
        !Number.isFinite(maxAutoDiscountPct) ||
        maxAutoDiscountPct < 0 ||
        maxAutoDiscountPct > 80
      ) {
        if (!options?.silent) {
          pushToast(
            'bad',
            'Revisá las reglas: el piso no puede superar el objetivo y el descuento va de 0 a 80%.',
          )
        }
        return false
      }

      const payload = {
        itemId: existing?.itemId ?? null,
        floorPrice: Math.round(floorPrice),
        targetPrice: Math.round(targetPrice),
        maxAutoDiscountPct: Math.round(maxAutoDiscountPct),
        minMarginPct: existing?.minMarginPct ?? 20,
        autoReply,
        tone,
        blockedTerms: existing?.blockedTerms ?? [],
      }

      let savedPolicy: NegotiationPolicy = {
        ...payload,
        updatedAt: new Date().toISOString(),
      }

      if (current.mode === 'live' && current.runtime !== 'deska') {
        try {
          savedPolicy = await savePolicy(payload)
        } catch (error) {
          if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
            if (!options?.silent) {
              pushToast(
                'bad',
                error instanceof Error ? error.message : 'No pude guardar las reglas de negociación.',
              )
            }
            return false
          }
        }
      }

      set((previous) => ({
        ...previous,
        snapshot: {
          ...previous.snapshot,
          policy: savedPolicy,
          updatedAt: savedPolicy.updatedAt,
        },
        activity: options?.silent
          ? previous.activity
          : [
              event('system', 'Reglas de negociación actualizadas', {
                detail: `Descuento máximo ${savedPolicy.maxAutoDiscountPct}%`,
              }),
              ...previous.activity,
            ].slice(0, 60),
      }))

      if (!options?.silent) {
        pushToast('ok', 'Reglas de negociación guardadas.')
      }
      return true
    },
    [pushToast, set],
  )

  const updatePolicy = useCallback(
    (patch: {
      floorPrice?: number
      targetPrice?: number
      maxAutoDiscountPct?: number
      tone?: NegotiationTone
      autoReply?: boolean
    }): Promise<boolean> => persistPolicy(patch),
    [persistPolicy],
  )

  const setSettings = useCallback(
    (patch: Partial<Settings>) => {
      set((previous) => ({
        ...previous,
        settings: { ...previous.settings, ...patch },
      }))
      if (patch.autoPilot !== undefined) {
        void persistPolicy({ autoReply: patch.autoPilot }, { silent: true })
      }
    },
    [persistPolicy, set],
  )

  const setMode = useCallback(
    async (mode: DataMode) => {
      cancelPipeline(true)
      if (mode === 'mock') {
        set((previous) => ({
          ...previous,
          mode: 'mock',
          connection: 'offline',
          serverNote: null,
        }))
        pushToast('info', 'Simulación local: nada sale a internet.')
        return
      }
      if (stateRef.current.runtime === 'deska') {
        pushToast(
          'bad',
          'En modo carpeta este panel no tiene conexión externa. Usá la versión conectada en el navegador.',
        )
        return
      }
      const up = await isServerUp()
      if (!up) {
        pushToast('bad', 'No pudimos conectar con el servicio. Seguimos en simulación.')
        set((previous) => ({ ...previous, mode: 'mock', connection: 'offline' }))
        return
      }
      set((previous) => ({ ...previous, mode: 'live', connection: 'connecting', serverNote: null }))
      try {
        const live = await getState()
        set((previous) => ({
          ...previous,
          snapshot: live,
          connection: 'live',
          lastSyncAt: live.updatedAt,
        }))
        pushToast('ok', 'Conectado al servicio.')
      } catch (error) {
        pushToast('bad', error instanceof Error ? error.message : 'No pude leer el estado.')
      }
    },
    [cancelPipeline, pushToast, set],
  )

  const setSite = useCallback(
    async (site: CountrySite) => {
      const current = stateRef.current
      if (current.snapshot.ml.siteId === site) return
      cancelPipeline(true)
      const option = SITE_OPTIONS.find((candidate) => candidate.site === site)
      const base = current.photo
        ? {
            ...current.snapshot,
            items: detectObjects({
              site,
              roomId: current.snapshot.roomId,
              now: Date.now(),
            }),
            evaluation: null,
          }
        : createSeedSnapshot(site)
      set((previous) => ({
        ...previous,
        snapshot: {
          ...base,
          roomName: previous.snapshot.roomName,
          ml: { ...base.ml, siteId: site },
        },
        evaluations: {},
        evalMeta: {},
        decisions: {},
        sizes: {},
        listings: {},
        activity: [
          event('system', `País cambiado a ${option?.country ?? site}`, {
            detail: `Moneda ${option?.currency ?? ''}`,
          }),
          ...previous.activity,
        ].slice(0, 60),
      }))
    },
    [cancelPipeline, set],
  )

  const evaluateInternal = useCallback(
    async (
      itemId: string,
      options?: { silent?: boolean; signal?: AbortSignal },
    ): Promise<boolean> => {
      if (options?.signal?.aborted) return false
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return false
      const price = item.price ?? 0
      const size = current.sizes[itemId] ?? 'medium'
      const site = current.snapshot.ml.siteId
      const isLive = current.mode === 'live' && current.runtime !== 'deska'

      set((previous) => ({ ...previous, busy: [...previous.busy, `evaluate:${itemId}`] }))
      try {
        let view: PanelEvaluationView
        let meta: EvaluationMeta
        let note: string | null = null

        if (isLive) {
          try {
            const result = await evaluateItem(itemId, {
              ...(price > 0 ? { price } : {}),
              size,
              channel: 'ml',
              condition: item.condition,
              packagingCost: current.settings.packingBySite[site],
            })
            if (options?.signal?.aborted) return false
            view = evaluationView(result)
            meta = evaluationMeta(result)
          } catch (error) {
            if (options?.signal?.aborted) return false
            if (error instanceof ApiError && error.status === 409) {
              if (!options?.silent) {
                pushToast(
                  'bad',
                  'No encontramos comparables suficientes. Ingresá un precio de referencia y volvé a tasar.',
                )
                if (typeof document !== 'undefined') {
                  document.getElementById('room-price-input')?.focus()
                }
              }
              return false
            }
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
            const fallbackPrice = price > 0 ? price : estimateFallbackPrice(item.name, size, site)
            view = evaluationFor({
              site,
              itemId,
              price: fallbackPrice,
              size,
            })
            meta = {
              source: 'model',
              comps: [],
              mlFeesConfirmed: false,
              rationale: view.rationale,
            }
            note = 'Tasación calculada de forma local.'
          }
        } else {
          const effectivePrice = price > 0 ? price : estimateFallbackPrice(item.name, size, site)
          view = evaluationFor({
            site,
            itemId,
            price: effectivePrice,
            size,
          })
          meta = {
            source: 'model',
            comps: [],
            mlFeesConfirmed: false,
            rationale: view.rationale,
          }
        }

        if (options?.signal?.aborted) return false
        const cleanNote = humanizeWarning(note)

        set((previous) => ({
          ...previous,
          evaluations: { ...previous.evaluations, [itemId]: view },
          evalMeta: { ...previous.evalMeta, [itemId]: meta },
          snapshot: {
            ...previous.snapshot,
            evaluation:
              !options?.silent || previous.snapshot.activeItemId === itemId
                ? view
                : previous.snapshot.evaluation,
            activeItemId: options?.silent ? previous.snapshot.activeItemId : itemId,
            items: previous.snapshot.items.map((candidate) =>
              candidate.id === itemId
                ? {
                    ...candidate,
                    status: candidate.status === 'draft' ? 'evaluated' : candidate.status,
                    price: view.suggestedPrice,
                    updatedAt: new Date().toISOString(),
                  }
                : candidate,
            ),
          },
          serverNote: cleanNote ?? previous.serverNote,
          activity: [
            event('evaluate', `Tasado: ${item.name}`, {
              itemId,
              detail: `${money(view.suggestedPrice, view.currency)} · neto ML ${money(
                view.netPerUnit,
                view.currency,
              )}`,
            }),
            ...previous.activity,
          ].slice(0, 60),
          ...(options?.silent
            ? {}
            : {
                toast: {
                  id: uid('toast'),
                  kind: cleanNote ? 'info' : 'ok',
                  text:
                    cleanNote ??
                    `Tasado en ${money(view.suggestedPrice, view.currency)}. Mirá el neto por canal.`,
                },
              }),
        }))
        return true
      } catch (error) {
        if (!options?.silent && !options?.signal?.aborted) {
          pushToast(
            'bad',
            humanizeWarning(error instanceof Error ? error.message : null) ??
              'No pude tasar ese objeto.',
          )
        }
        return false
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== `evaluate:${itemId}`),
        }))
      }
    },
    [pushToast, set],
  )

  const evaluate = useCallback(
    async (itemId: string, options?: { silent?: boolean; signal?: AbortSignal }) => {
      await evaluateInternal(itemId, options)
    },
    [evaluateInternal],
  )

  const runAutoPipeline = useCallback(
    async (items: RoomItem[], runId: string) => {
      if (items.length === 0) {
        set((previous) =>
          previous.pipeline?.runId === runId ? { ...previous, pipeline: null } : previous,
        )
        return
      }
      const targets = items.slice(0, 4)
      const token = ++pipelineRunRef.current
      pipelineAbortRef.current?.abort()
      const controller = new AbortController()
      pipelineAbortRef.current = controller

      const isCurrent = () => pipelineRunRef.current === token && !controller.signal.aborted

      set((previous) => ({
        ...previous,
        pipeline: {
          runId,
          active: true,
          total: targets.length,
          completed: 0,
          failed: 0,
          steps: {
            vision: 'done',
            comps: 'active',
            channels: 'pending',
            ready: 'pending',
          },
        },
      }))

      let cursor = 0
      let completed = 0
      let failed = 0

      const worker = async () => {
        while (isCurrent()) {
          const nextItem = targets[cursor]
          cursor += 1
          if (!nextItem) return
          const ok = await evaluateInternal(nextItem.id, {
            silent: true,
            signal: controller.signal,
          })
          if (!isCurrent()) return
          if (ok) completed += 1
          else failed += 1
          const processed = completed + failed
          set((previous) => {
            if (!previous.pipeline || previous.pipeline.runId !== runId) return previous
            return {
              ...previous,
              pipeline: {
                ...previous.pipeline,
                completed,
                failed,
                steps: {
                  vision: 'done',
                  comps:
                    processed < targets.length
                      ? 'active'
                      : failed === targets.length
                        ? 'error'
                        : 'done',
                  channels:
                    processed > 0 ? (processed < targets.length ? 'active' : 'done') : 'pending',
                  ready: 'pending',
                },
              },
            }
          })
        }
      }

      const concurrency = Math.min(2, targets.length)
      await Promise.all(Array.from({ length: concurrency }, () => worker()))
      if (!isCurrent()) return

      const allFailed = completed === 0 && failed > 0
      set((previous) => {
        if (!previous.pipeline || previous.pipeline.runId !== runId) return previous
        return {
          ...previous,
          pipeline: {
            ...previous.pipeline,
            active: false,
            completed,
            failed,
            steps: {
              vision: 'done',
              comps: allFailed ? 'error' : 'done',
              channels: allFailed ? 'error' : 'done',
              ready: allFailed ? 'error' : 'done',
            },
          },
        }
      })

      if (completed > 0 && failed === 0) {
        pushToast(
          'ok',
          completed === 1
            ? '1 objeto tasado y comparado. Ya podés publicar.'
            : `${completed} objetos tasados y comparados. Ya podés publicar.`,
        )
      } else if (completed > 0 && failed > 0) {
        pushToast(
          'info',
          `${completed} de ${targets.length} objetos tasados. Revisá el resto en el Cuarto.`,
        )
      } else {
        pushToast('info', 'Escaneo listo. Ingresá un precio de referencia para tasar.')
      }
    },
    [evaluateInternal, pushToast, set],
  )

  const adoptScan = useCallback(
    (
      items: RoomItem[],
      photo: PhotoState,
      note: string | null,
      mode: 'mock' | 'live',
      roomId?: string,
      sizeOverrides?: Record<string, ItemSize>,
      pipelineRunId?: string,
    ): RoomItem[] => {
      const now = new Date().toISOString()
      const normalized = items.map((item) => ({
        ...item,
        status: 'draft' as const,
        updatedAt: now,
      }))
      const sizes: Record<string, ItemSize> = {}
      for (const item of normalized) {
        sizes[item.id] = sizeOverrides?.[item.id] ?? templateSize(item.name)
      }
      const cleanNote = humanizeWarning(note)
      set((previous) => ({
        ...previous,
        photo,
        snapshot: {
          ...previous.snapshot,
          ...(roomId ? { roomId } : {}),
          items: normalized,
          activeItemId: normalized[0]?.id ?? null,
          evaluation: null,
          updatedAt: now,
        },
        evaluations: {},
        evalMeta: {},
        decisions: {},
        sizes,
        listings: {},
        serverNote: cleanNote,
        activity: [
          event('scan', `${normalized.length} objetos detectados`, {
            detail:
              mode === 'live'
                ? 'Visión con IA'
                : photo.source === 'demo'
                  ? 'Foto de ejemplo (ilustración)'
                  : photo.name,
          }),
          ...previous.activity,
        ].slice(0, 60),
        toast:
          pipelineRunId && normalized.length > 0 && !cleanNote
            ? previous.toast
            : {
                id: uid('toast'),
                kind: cleanNote ? 'info' : 'ok',
                text:
                  cleanNote ??
                  `Detectamos ${normalized.length} objetos. Confirmá los que quieras vender.`,
              },
      }))
      if (pipelineRunId) {
        void runAutoPipeline(normalized, pipelineRunId)
      }
      return normalized
    },
    [runAutoPipeline, set],
  )

  const uploadPhoto = useCallback(
    async (file: File) => {
      if (!isImageFile(file)) {
        pushToast('bad', 'Ese archivo no es una imagen. Probá con JPG, PNG o WEBP.')
        return
      }
      if (file.size > MAX_IMAGE_BYTES) {
        pushToast('bad', 'La foto supera los 8 MB. Achicala un poco y volvé a probar.')
        return
      }
      const runId = startVisionPipeline()
      set((previous) => ({ ...previous, busy: [...previous.busy, 'scan'] }))
      try {
        const dataUrl = await fileToDataUrl(file)
        const size = await imageSize(dataUrl)
        // Deska no decodifica WebP para `deska-file`: se guarda siempre JPEG.
        const jpeg = await photoFromBlob(file)
        const fileId = jpeg ? await keepPhotoFile(dataUrlToBlob(jpeg.src)) : null
        const photo: PhotoState = {
          src: dataUrl,
          name: file.name,
          width: size.width,
          height: size.height,
          source: 'upload',
          addedAt: new Date().toISOString(),
          ...(fileId ? { fileId, fileMime: 'image/jpeg' } : {}),
        }
        const current = stateRef.current
        if (current.mode === 'live' && current.runtime !== 'deska') {
          try {
            const result = await scanRoom({
              roomId: current.snapshot.roomId,
              roomName: current.snapshot.roomName,
              imageBase64: dataUrlToBase64(dataUrl),
              mimeType: file.type,
            })
            adoptScan(
              result.items,
              photo,
              result.warnings?.[0] ?? null,
              'live',
              result.roomId,
              undefined,
              runId,
            )
            return
          } catch (error) {
            const notReady =
              error instanceof ApiError && (error.notImplemented || error.offline)
            if (!notReady) throw error
            adoptScan(
              detectObjects({
                site: current.snapshot.ml.siteId,
                roomId: current.snapshot.roomId,
              }),
              photo,
              'No pudimos conectar con el servicio de visión. Usamos detección local.',
              'mock',
              undefined,
              undefined,
              runId,
            )
            return
          }
        }
        adoptScan(
          detectObjects({ site: current.snapshot.ml.siteId, roomId: current.snapshot.roomId }),
          photo,
          null,
          'mock',
          undefined,
          undefined,
          runId,
        )
      } catch (error) {
        set((previous) =>
          previous.pipeline?.runId === runId
            ? {
                ...previous,
                pipeline: {
                  ...previous.pipeline,
                  active: false,
                  steps: {
                    vision: 'error',
                    comps: 'pending',
                    channels: 'pending',
                    ready: 'pending',
                  },
                },
              }
            : previous,
        )
        pushToast(
          'bad',
          humanizeWarning(error instanceof Error ? error.message : null) ??
            'No pude leer la foto.',
        )
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== 'scan'),
        }))
      }
    },
    [adoptScan, pushToast, set, startVisionPipeline],
  )

  const openCamera = useCallback(
    () => set((previous) => ({ ...previous, cameraOpen: true })),
    [set],
  )
  const closeCamera = useCallback(
    () => set((previous) => ({ ...previous, cameraOpen: false })),
    [set],
  )

  const captureFromCamera = useCallback(
    async (capture: CameraCaptureResult) => {
      const runId = startVisionPipeline()
      set((previous) => ({
        ...previous,
        cameraOpen: false,
        tab: 'room',
        busy: [...previous.busy, 'scan'],
      }))
      try {
        const now = new Date().toISOString()
        const current = stateRef.current
        // La captura ya es JPEG; se guarda tal cual en deska.files.
        const fileId = await keepPhotoFile(dataUrlToBlob(capture.dataUrl))
        const photo: PhotoState = {
          src: capture.dataUrl,
          name: capture.file.name,
          width: capture.width,
          height: capture.height,
          source: 'upload',
          addedAt: now,
          ...(fileId ? { fileId, fileMime: 'image/jpeg' } : {}),
        }

        const localSizes: Record<string, ItemSize> = {}
        const localItems: RoomItem[] = capture.detections.map((det) => {
          const id = uid('itm')
          localSizes[id] = det.size
          return {
            id,
            roomId: current.snapshot.roomId,
            name: det.label,
            condition: 'used',
            quantity: 1,
            status: 'draft',
            price: scaleFallbackPrice(det.fallbackPriceArs, current.snapshot.ml.siteId),
            bbox: det.bbox,
            createdAt: now,
            updatedAt: now,
          }
        })

        if (current.mode === 'live' && current.runtime !== 'deska') {
          try {
            const result = await scanRoom({
              roomId: current.snapshot.roomId,
              roomName: current.snapshot.roomName,
              imageBase64: dataUrlToBase64(capture.dataUrl),
              mimeType: 'image/jpeg',
            })
            const isDemoFallback = result.warnings.some((w) =>
              w.toLowerCase().includes('llm_api_key no configurada'),
            )
            if (!isDemoFallback || localItems.length === 0) {
              adoptScan(
                result.items,
                photo,
                result.warnings[0] ?? null,
                'live',
                result.roomId,
                undefined,
                runId,
              )
              return
            }
            adoptScan(
              localItems,
              photo,
              'Objetos detectados con la cámara del dispositivo.',
              'mock',
              undefined,
              localSizes,
              runId,
            )
            return
          } catch (error) {
            const notReady =
              error instanceof ApiError && (error.notImplemented || error.offline)
            if (!notReady && localItems.length === 0) throw error
          }
        }

        if (localItems.length > 0) {
          adoptScan(localItems, photo, null, 'mock', undefined, localSizes, runId)
        } else {
          adoptScan(
            [],
            photo,
            'Foto capturada. Agregá un objeto o volvé a apuntar la cámara.',
            'mock',
            undefined,
            undefined,
            runId,
          )
        }
      } catch (error) {
        set((previous) =>
          previous.pipeline?.runId === runId
            ? {
                ...previous,
                pipeline: {
                  ...previous.pipeline,
                  active: false,
                  steps: {
                    vision: 'error',
                    comps: 'pending',
                    channels: 'pending',
                    ready: 'pending',
                  },
                },
              }
            : previous,
        )
        pushToast(
          'bad',
          humanizeWarning(error instanceof Error ? error.message : null) ??
            'No pude procesar la captura.',
        )
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== 'scan'),
        }))
      }
    },
    [adoptScan, pushToast, set, startVisionPipeline],
  )

  const loadDemoPhoto = useCallback(async () => {
    cancelPipeline(true)
    try {
      const size = await imageSize(DEMO_PHOTO_URL)
      const photo: PhotoState = {
        src: DEMO_PHOTO_URL,
        name: 'Living de ejemplo (ilustración)',
        width: size.width,
        height: size.height,
        source: 'demo',
        addedAt: new Date().toISOString(),
      }
      const current = stateRef.current
      const items = detectObjects({
        site: current.snapshot.ml.siteId,
        roomId: current.snapshot.roomId,
      }).map((item) => {
        if (item.id === 'itm-sillon' || item.id === 'itm-cafetera') {
          return { ...item, status: 'evaluated' as const }
        }
        if (item.id === 'itm-bici') {
          return { ...item, status: 'published' as const, mlItemId: 'MLA1234567890' }
        }
        return item
      })
      const evaluation = (() => {
        const sillon = items.find((item) => item.id === 'itm-sillon')
        return sillon?.price
          ? evaluationFor({
              site: current.snapshot.ml.siteId,
              itemId: sillon.id,
              price: sillon.price,
              size: 'large',
            })
          : null
      })()
      set((previous) => ({
        ...previous,
        photo,
        snapshot: {
          ...previous.snapshot,
          items,
          activeItemId: 'itm-sillon',
          evaluation,
        },
        evaluations: evaluation ? { [evaluation.itemId]: evaluation } : {},
        evalMeta: {},
        decisions: {},
        sizes: Object.fromEntries(items.map((item) => [item.id, templateSize(item.name)])),
        listings: {},
        activity: [
          event('scan', 'Foto de ejemplo cargada', {
            detail: 'Ilustración incluida en el panel, no una foto generada por IA.',
          }),
          ...previous.activity,
        ].slice(0, 60),
        toast: {
          id: uid('toast'),
          kind: 'info',
          text: 'Foto de ejemplo: los recortes reales salen de la foto que subas.',
        },
      }))
    } catch {
      pushToast('bad', 'No pude cargar la foto de ejemplo.')
    }
  }, [cancelPipeline, pushToast, set])

  const clearPhoto = useCallback(() => {
    cancelPipeline(true)
    set((previous) => ({ ...previous, photo: null }))
    pushToast('info', 'Foto quitada. Podés subir otra cuando quieras.')
  }, [cancelPipeline, pushToast, set])

  // `?demo=1` abre con la foto de ejemplo ya cargada. Sirve para las capturas del
  // marketplace y para mostrar el panel sin depender de subir un archivo.
  useEffect(() => {
    if (!state.ready) return
    if (typeof window === 'undefined') return
    if (!new URLSearchParams(window.location.search).has('demo')) return
    if (state.photo) return
    void loadDemoPhoto()
  }, [state.ready, state.photo, loadDemoPhoto])

  const rescan = useCallback(async () => {
    const current = stateRef.current
    if (!current.photo) {
      pushToast('info', 'Primero subí una foto del cuarto.')
      return
    }
    const runId = startVisionPipeline()
    set((previous) => ({ ...previous, busy: [...previous.busy, 'scan'] }))
    try {
      if (
        current.mode === 'live' &&
        current.runtime !== 'deska' &&
        current.photo.source === 'upload'
      ) {
        try {
          const result = await scanRoom({
            roomId: current.snapshot.roomId,
            roomName: current.snapshot.roomName,
            imageBase64: dataUrlToBase64(current.photo.src),
            mimeType: 'image/jpeg',
          })
          adoptScan(
            result.items,
            current.photo,
            result.warnings?.[0] ?? null,
            'live',
            result.roomId,
            undefined,
            runId,
          )
          return
        } catch (error) {
          if (!(error instanceof ApiError && (error.notImplemented || error.offline))) throw error
        }
      }
      adoptScan(
        detectObjects({
          site: current.snapshot.ml.siteId,
          roomId: current.snapshot.roomId,
        }),
        current.photo,
        null,
        'mock',
        undefined,
        undefined,
        runId,
      )
    } catch (error) {
      set((previous) =>
        previous.pipeline?.runId === runId
          ? {
              ...previous,
              pipeline: {
                ...previous.pipeline,
                active: false,
                steps: {
                  vision: 'error',
                  comps: 'pending',
                  channels: 'pending',
                  ready: 'pending',
                },
              },
            }
          : previous,
      )
      pushToast(
        'bad',
        humanizeWarning(error instanceof Error ? error.message : null) ??
          'No pude volver a detectar.',
      )
    } finally {
      set((previous) => ({
        ...previous,
        busy: previous.busy.filter((key) => key !== 'scan'),
      }))
    }
  }, [adoptScan, pushToast, set, startVisionPipeline])

  const selectItem = useCallback(
    (itemId: string | null) =>
      set((previous) => ({
        ...previous,
        snapshot: { ...previous.snapshot, activeItemId: itemId },
        kitItemId: previous.kitItemId === itemId ? previous.kitItemId : previous.kitItemId,
      })),
    [set],
  )

  const updateItem = useCallback(
    (
      itemId: string,
      patch: Partial<Pick<RoomItem, 'name' | 'condition' | 'price' | 'brand' | 'notes'>>,
    ) => {
      set((previous) => {
        const priceChanged = patch.price !== undefined
        const evaluations = { ...previous.evaluations }
        const evalMeta = { ...previous.evalMeta }
        if (priceChanged) {
          delete evaluations[itemId]
          delete evalMeta[itemId]
        }
        return {
          ...previous,
          snapshot: {
            ...previous.snapshot,
            evaluation:
              priceChanged && previous.snapshot.evaluation?.itemId === itemId
                ? null
                : previous.snapshot.evaluation,
            items: previous.snapshot.items.map((item) => {
              if (item.id !== itemId) return item
              const next = { ...item, ...patch }
              if (patch.name !== undefined) next.name = sanitizeName(patch.name) || item.name
              if (patch.price !== undefined) {
                next.price = Math.max(0, Number.isFinite(patch.price) ? patch.price : 0)
              }
              return { ...next, updatedAt: new Date().toISOString() }
            }),
          },
          evaluations,
          evalMeta,
        }
      })
    },
    [set],
  )

  const moveBox = useCallback(
    (itemId: string, bbox: RoomItem['bbox']) => {
      if (!bbox) return
      const w = Math.max(0.03, Math.min(1, bbox.w))
      const h = Math.max(0.03, Math.min(1, bbox.h))
      const x = Math.min(clamp01(bbox.x), 1 - w)
      const y = Math.min(clamp01(bbox.y), 1 - h)
      set((previous) => ({
        ...previous,
        snapshot: {
          ...previous.snapshot,
          items: previous.snapshot.items.map((item) =>
            item.id === itemId
              ? { ...item, bbox: { ...bbox, x, y, w, h }, updatedAt: new Date().toISOString() }
              : item,
          ),
        },
      }))
    },
    [set],
  )

  const addItem = useCallback(() => {
    const current = stateRef.current
    const index = current.snapshot.items.length + 1
    const now = new Date().toISOString()
    const id = uid('itm')
    const item: RoomItem = {
      id,
      roomId: current.snapshot.roomId,
      name: `Objeto ${index}`,
      condition: 'used',
      quantity: 1,
      status: 'draft',
      price: 0,
      bbox: { x: 0.36, y: 0.36, w: 0.24, h: 0.2, label: 'objeto', confidence: 1 },
      createdAt: now,
      updatedAt: now,
    }
    set((previous) => ({
      ...previous,
      snapshot: {
        ...previous.snapshot,
        items: [...previous.snapshot.items, item],
        activeItemId: id,
      },
      sizes: { ...previous.sizes, [id]: 'medium' },
      toast: {
        id: uid('toast'),
        kind: 'info',
        text: 'Agregá el nombre y el precio piso del objeto nuevo.',
      },
    }))
  }, [set])

  const removeItem = useCallback(
    (itemId: string) => {
      set((previous) => {
        const items = previous.snapshot.items.filter((item) => item.id !== itemId)
        const evaluations = { ...previous.evaluations }
        delete evaluations[itemId]
        const evalMeta = { ...previous.evalMeta }
        delete evalMeta[itemId]
        const decisions = { ...previous.decisions }
        delete decisions[itemId]
        const sizes = { ...previous.sizes }
        delete sizes[itemId]
        return {
          ...previous,
          snapshot: {
            ...previous.snapshot,
            items,
            activeItemId:
              previous.snapshot.activeItemId === itemId
                ? items[0]?.id ?? null
                : previous.snapshot.activeItemId,
            evaluation:
              previous.snapshot.evaluation?.itemId === itemId
                ? null
                : previous.snapshot.evaluation,
          },
          evaluations,
          evalMeta,
          decisions,
          sizes,
          kitItemId: previous.kitItemId === itemId ? null : previous.kitItemId,
        }
      })
    },
    [set],
  )

  const decide = useCallback(
    (itemId: string, decision: Decision) =>
      set((previous) => ({
        ...previous,
        decisions: { ...previous.decisions, [itemId]: decision },
        snapshot: { ...previous.snapshot, activeItemId: itemId },
      })),
    [set],
  )

  const setSize = useCallback(
    (itemId: string, size: ItemSize) =>
      set((previous) => ({
        ...previous,
        sizes: { ...previous.sizes, [itemId]: size },
      })),
    [set],
  )

  const publishSingle = useCallback(
    async (itemId: string, options?: { silent?: boolean }): Promise<boolean> => {
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return false
      const price = priceOf(item, current.evaluations)
      if (price <= 0) {
        if (!options?.silent) pushToast('bad', 'Primero poné un precio y tasá el objeto.')
        return false
      }
      set((previous) => ({ ...previous, busy: [...previous.busy, `publish:${itemId}`] }))
      try {
        let published: { item: RoomItem; url: string; mlItemId?: string } | null = null
        let note: string | null = null
        if (current.mode === 'live' && current.runtime !== 'deska') {
          try {
            const description = item.notes?.trim() || item.description?.trim()
            const live = await publishItem(itemId, {
              price,
              ...(description ? { description } : {}),
            })
            const url =
              current.listings[itemId]?.url ??
              (live.mlItemId ? mlPermalink(live.mlItemId, current.snapshot.ml.siteId) : '')
            published = {
              item: live,
              url,
              ...(live.mlItemId ? { mlItemId: live.mlItemId } : {}),
            }
          } catch (error) {
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
            published = publishMock(item, current.snapshot.ml.siteId)
            note = 'Publicación guardada en simulación local.'
          }
        } else {
          published = publishMock(item, current.snapshot.ml.siteId)
        }
        if (!published) return false
        const cleanNote = humanizeWarning(note)

        set((previous) => ({
          ...previous,
          snapshot: {
            ...previous.snapshot,
            activeItemId: options?.silent ? previous.snapshot.activeItemId : itemId,
            items: previous.snapshot.items.map((candidate) =>
              candidate.id === itemId ? published.item : candidate,
            ),
          },
          decisions: { ...previous.decisions, [itemId]: 'sell_ml' },
          listings: {
            ...previous.listings,
            [itemId]: { url: published.url, publishedAt: new Date().toISOString() },
          },
          serverNote: cleanNote ?? previous.serverNote,
          activity: options?.silent
            ? previous.activity
            : [
                event(
                  'publish',
                  `${item.name} publicado en Mercado Libre${published.mlItemId ? '' : ' (simulación)'}`,
                  {
                    itemId,
                    detail: published.mlItemId ?? 'Simulación local',
                  },
                ),
                ...previous.activity,
              ].slice(0, 60),
          ...(options?.silent
            ? {}
            : {
                toast: {
                  id: uid('toast'),
                  kind: cleanNote ? 'info' : 'ok',
                  text: cleanNote ?? 'Publicado en Mercado Libre. Ya está en la mesa de ventas.',
                },
              }),
        }))

        if (
          !options?.silent &&
          initRef.current?.permissions.includes('notify') &&
          !initRef.current.declined.includes('notify')
        ) {
          void bridgeRef.current
            .notify?.({ title: 'Solva', body: `${item.name} está en Mercado Libre.` })
            .catch(() => {})
        }
        return true
      } catch (error) {
        if (!options?.silent) {
          pushToast(
            'bad',
            humanizeWarning(error instanceof Error ? error.message : null) ??
              'No pude publicar en Mercado Libre.',
          )
        }
        return false
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== `publish:${itemId}`),
        }))
      }
    },
    [pushToast, set],
  )

  const publish = useCallback(
    async (itemId: string) => {
      await publishSingle(itemId)
    },
    [publishSingle],
  )

  const publishRecommended = useCallback(async () => {
    if (stateRef.current.busy.includes('publish:batch')) return
    const targets = recommendedMlItems(stateRef.current)
    if (targets.length === 0) {
      pushToast('info', 'No hay objetos recomendados pendientes para publicar en ML.')
      return
    }
    set((previous) => ({ ...previous, busy: [...previous.busy, 'publish:batch'] }))
    let publishedCount = 0
    let failedCount = 0
    try {
      for (const item of targets) {
        const ok = await publishSingle(item.id, { silent: true })
        if (ok) publishedCount += 1
        else failedCount += 1
      }
      if (publishedCount > 0) {
        set((previous) => ({
          ...previous,
          activity: [
            event(
              'publish',
              publishedCount === 1
                ? '1 objeto recomendado publicado en Mercado Libre'
                : `${publishedCount} objetos recomendados publicados en Mercado Libre`,
              {
                detail:
                  failedCount > 0
                    ? `${publishedCount} publicados · ${failedCount} pendientes`
                    : 'Publicación en lote',
              },
            ),
            ...previous.activity,
          ].slice(0, 60),
        }))
      }
      if (publishedCount > 0 && failedCount === 0) {
        pushToast(
          'ok',
          publishedCount === 1
            ? '1 objeto publicado en Mercado Libre.'
            : `${publishedCount} objetos publicados en Mercado Libre.`,
        )
      } else if (publishedCount > 0 && failedCount > 0) {
        pushToast(
          'info',
          `Publicamos ${publishedCount} de ${targets.length} objetos en Mercado Libre.`,
        )
      } else {
        pushToast('bad', 'No pude publicar los objetos recomendados.')
      }
    } finally {
      set((previous) => ({
        ...previous,
        busy: previous.busy.filter((key) => key !== 'publish:batch'),
      }))
    }
  }, [publishSingle, pushToast, set])

  const delist = useCallback(
    async (itemId: string, reason: 'pause' | 'sold_elsewhere' | 'sold' | 'error') => {
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return
      set((previous) => ({ ...previous, busy: [...previous.busy, `delist:${itemId}`] }))
      try {
        let updated: RoomItem
        let note: string | null = null
        if (current.mode === 'live' && current.runtime !== 'deska') {
          try {
            updated = await delistItem(itemId, reason)
          } catch (error) {
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
            updated = delistMock(item, reason)
            note = 'Cambio aplicado en simulación local.'
          }
        } else {
          updated = delistMock(item, reason)
        }
        const sold = updated.status === 'sold'
        set((previous) => ({
          ...previous,
          snapshot: {
            ...previous.snapshot,
            items: previous.snapshot.items.map((candidate) =>
              candidate.id === itemId ? updated : candidate,
            ),
          },
          decisions: sold
            ? { ...previous.decisions, [itemId]: 'sell_direct' }
            : previous.decisions,
          serverNote: note ?? previous.serverNote,
          activity: [
            event(sold ? 'sold' : 'delist', sold ? `${item.name} vendido` : `${item.name} dado de baja`, {
              itemId,
              detail: reason,
            }),
            ...previous.activity,
          ].slice(0, 60),
          toast: {
            id: uid('toast'),
            kind: 'ok',
            text: sold
              ? note ?? 'Vendido. Lo sacamos de Mercado Libre.'
              : note ?? 'Publicación desactivada.',
          },
        }))
      } catch (error) {
        pushToast('bad', error instanceof Error ? error.message : 'No pude despublicar.')
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== `delist:${itemId}`),
        }))
      }
    },
    [pushToast, set],
  )

  const markSold = useCallback((itemId: string) => delist(itemId, 'sold'), [delist])

  const connectMl = useCallback(async () => {
    const current = stateRef.current
    if (current.mode === 'live' && current.runtime !== 'deska') {
      try {
        window.open(mlAuthUrl(current.snapshot.ml.siteId), '_blank', 'noopener')
        pushToast('info', 'Terminá el login de Mercado Libre en la pestaña nueva.')
      } catch {
        pushToast('info', `Abrí ${mlAuthUrl(current.snapshot.ml.siteId)} en tu navegador.`)
      }
      return
    }
    set((previous) => ({
      ...previous,
      snapshot: {
        ...previous.snapshot,
        ml: {
          ...previous.snapshot.ml,
          connected: true,
          nickname: DEMO_SELLER,
          tokenHealth: 'ok',
          lastSyncAt: new Date().toISOString(),
        },
      },
      activity: [
        event('system', 'Mercado Libre conectado', { detail: 'Cuenta de demostración' }),
        ...previous.activity,
      ].slice(0, 60),
      toast: {
        id: uid('toast'),
        kind: 'ok',
        text:
          current.runtime === 'deska'
            ? 'Modo carpeta: Mercado Libre queda simulado. En la versión conectada se vincula tu cuenta real.'
            : 'Mercado Libre conectado (simulación local).',
      },
    }))
  }, [pushToast, set])

  const simulateQuestion = useCallback(
    async (itemId?: string) => {
      const current = stateRef.current
      if (current.mode === 'live' && current.runtime !== 'deska') {
        try {
          const question = await postSimulateQuestion(
            itemId
              ? { itemId, text: undefined }
              : { text: '¿Sigue disponible? ¿Aceptás una oferta?' },
          )
          processedRef.current.add(question.id)
          set((previous) => ({
            ...previous,
            snapshot: {
              ...previous.snapshot,
              questions: [question, ...previous.snapshot.questions].slice(0, 200),
            },
            activity: [
              event('question', `Pregunta de ${question.asker ?? 'un comprador'}`, {
                itemId: question.itemId,
                detail: question.text,
              }),
              ...previous.activity,
            ].slice(0, 60),
            toast: { id: uid('toast'), kind: 'info', text: 'Llegó una pregunta nueva.' },
          }))
          if (stateRef.current.settings.autoPilot) {
            setTimeout(() => void autoAnswer(question.id), 1_400)
          } else {
            setTimeout(() => void generateDraft(question.id), 700)
          }
          return
        } catch (error) {
          if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
            pushToast('bad', error instanceof Error ? error.message : 'No pude simular.')
            return
          }
        }
      }
      const question = nextQuestion({
        items: stateRef.current.snapshot.items,
        site: stateRef.current.snapshot.ml.siteId,
        index: stateRef.current.snapshot.questions.length,
        itemId: itemId ?? stateRef.current.snapshot.activeItemId ?? undefined,
      })
      if (!question) {
        pushToast('bad', 'No hay ítems disponibles para recibir preguntas.')
        return
      }
      processedRef.current.add(question.id)
      set((previous) => ({
        ...previous,
        snapshot: {
          ...previous.snapshot,
          questions: [question, ...previous.snapshot.questions].slice(0, 200),
          activeItemId: itemId ?? question.itemId,
        },
        activity: [
          event('question', `Pregunta de ${question.asker ?? 'un comprador'}`, {
            itemId: question.itemId,
            detail: question.text,
          }),
          ...previous.activity,
        ].slice(0, 60),
        toast: {
          id: uid('toast'),
          kind: 'info',
          text: 'Llegó una pregunta nueva. Miralá en la bandeja.',
        },
      }))
      if (stateRef.current.settings.autoPilot) {
        setTimeout(() => void autoAnswer(question.id), 1_400)
      } else {
        setTimeout(() => void generateDraft(question.id), 700)
      }
    },
    [pushToast, set],
  )

  const generateDraft = useCallback(
    async (questionId: string): Promise<string> => {
      const current = stateRef.current
      const question = current.snapshot.questions.find(
        (candidate) => candidate.id === questionId,
      )
      if (!question) return ''

      if (current.mode === 'live' && current.runtime !== 'deska') {
        try {
          const negotiated = await negotiateQuestion(questionId)
          set((previous) => ({
            ...previous,
            snapshot: {
              ...previous.snapshot,
              questions: previous.snapshot.questions.map((candidate) =>
                candidate.id === questionId ? negotiated : candidate,
              ),
            },
          }))
          return negotiated.answer ?? negotiated.draft ?? ''
        } catch (error) {
          if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
            /* cae al borrador local si falla */
          }
        }
      }

      const item =
        current.snapshot.items.find((candidate) => candidate.id === question.itemId) ?? null
      const rawPolicy = current.snapshot.policy
      const policy =
        rawPolicy && (rawPolicy.itemId === null || rawPolicy.itemId === question.itemId)
          ? rawPolicy
          : null
      let text = draftAnswer({
        question,
        item,
        policy,
        site: current.snapshot.ml.siteId,
      })
      if (detectAllContactLeaks(text).length > 0) {
        text = 'Sí, sigue disponible. Contame qué necesitás y lo coordinamos por acá.'
      }
      set((previous) => ({
        ...previous,
        snapshot: {
          ...previous.snapshot,
          questions: previous.snapshot.questions.map((candidate) =>
            candidate.id === questionId
              ? {
                  ...candidate,
                  status: candidate.status === 'answered' ? candidate.status : 'drafted',
                  draft: text,
                  blockReasons: [],
                }
              : candidate,
          ),
        },
      }))
      return text
    },
    [set],
  )

  const sendReply = useCallback(
    async (questionId: string, text: string): Promise<boolean> => {
      const current = stateRef.current
      const question = current.snapshot.questions.find(
        (candidate) => candidate.id === questionId,
      )
      if (!question) return false
      const answer = text.trim().slice(0, 2000)
      if (!answer) return false

      const leaks = detectAllContactLeaks(answer)
      if (leaks.length > 0) {
        set((previous) => ({
          ...previous,
          snapshot: {
            ...previous.snapshot,
            questions: previous.snapshot.questions.map((candidate) =>
              candidate.id === questionId
                ? { ...candidate, status: 'blocked', blockReasons: leaks }
                : candidate,
            ),
          },
          activity: [
            event('error', 'Respuesta bloqueada por datos de contacto', {
              itemId: question.itemId,
              detail: leaks.map((reason) => BLOCK_LABEL[reason]).join(', '),
            }),
            ...previous.activity,
          ].slice(0, 60),
          toast: {
            id: uid('toast'),
            kind: 'bad',
            text: `Bloqueado (${leaks.map((reason) => BLOCK_LABEL[reason]).join(', ')}). Mercado Libre prohíbe sacar la conversación.`,
          },
        }))
        return false
      }

      try {
        let updated: BuyerQuestion | null = null
        if (current.mode === 'live' && current.runtime !== 'deska') {
          try {
            updated = await replyToQuestion(questionId, answer)
          } catch (error) {
            if (error instanceof ApiError && error.status === 422) {
              const reasons =
                (error.details as { reasons?: BlockReason[] } | undefined)?.reasons ?? []
              set((previous) => ({
                ...previous,
                snapshot: {
                  ...previous.snapshot,
                  questions: previous.snapshot.questions.map((candidate) =>
                    candidate.id === questionId
                      ? { ...candidate, status: 'blocked', blockReasons: reasons }
                      : candidate,
                  ),
                },
                toast: {
                  id: uid('toast'),
                  kind: 'bad',
                  text: 'El servidor bloqueó la respuesta: datos de contacto.',
                },
              }))
              return false
            }
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
          }
        }

        const now = new Date().toISOString()
        set((previous) => ({
          ...previous,
          snapshot: {
            ...previous.snapshot,
            questions: previous.snapshot.questions.map((candidate) =>
              candidate.id === questionId
                ? {
                    ...candidate,
                    status: 'answered',
                    answer,
                    draft: answer,
                    answeredAt: now,
                    blockReasons: [],
                  }
                : candidate,
            ),
          },
          activity: [
            event('answer', 'Respuesta enviada al comprador', {
              itemId: question.itemId,
              detail: answer,
            }),
            ...previous.activity,
          ].slice(0, 60),
          toast: {
            id: uid('toast'),
            kind: 'ok',
            text: updated ? 'Respuesta enviada a Mercado Libre.' : 'Respuesta enviada.',
          },
        }))
        return true
      } catch (error) {
        pushToast(
          'bad',
          error instanceof Error ? error.message : 'No pude enviar la respuesta.',
        )
        return false
      }
    },
    [pushToast, set],
  )

  const approveDraft = useCallback(
    async (questionId: string): Promise<boolean> => {
      const question = stateRef.current.snapshot.questions.find(
        (candidate) => candidate.id === questionId,
      )
      if (!question) return false
      const text = question.draft ?? (await generateDraft(questionId))
      if (!text) return false
      return sendReply(questionId, text)
    },
    [generateDraft, sendReply],
  )

  const autoAnswer = useCallback(
    async (questionId: string) => {
      if (!stateRef.current.settings.autoPilot) return
      const text = await generateDraft(questionId)
      const latest = stateRef.current.snapshot.questions.find(
        (candidate) => candidate.id === questionId,
      )
      if (!latest || latest.status === 'answered' || latest.status === 'blocked') return
      if (text) await sendReply(questionId, text)
    },
    [generateDraft, sendReply],
  )

  const openKit = useCallback(
    (itemId: string) =>
      set((previous) => ({
        ...previous,
        kitItemId: itemId,
        snapshot: { ...previous.snapshot, activeItemId: itemId },
      })),
    [set],
  )
  const closeKit = useCallback(
    () => set((previous) => ({ ...previous, kitItemId: null })),
    [set],
  )
  const openSettings = useCallback(
    () => set((previous) => ({ ...previous, settingsOpen: true })),
    [set],
  )
  const closeSettings = useCallback(
    () => set((previous) => ({ ...previous, settingsOpen: false })),
    [set],
  )

  const copy = useCallback(
    async (text: string, label = 'Texto') => {
      let copied = false
      try {
        copied = (await bridgeRef.current.clipboard?.write(text)) ?? false
      } catch {
        copied = false
      }
      if (!copied && typeof navigator !== 'undefined' && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(text)
          copied = true
        } catch {
          copied = false
        }
      }
      if (!copied) {
        try {
          const textarea = document.createElement('textarea')
          textarea.value = text
          textarea.style.position = 'fixed'
          textarea.style.opacity = '0'
          document.body.appendChild(textarea)
          textarea.select()
          copied = document.execCommand('copy')
          document.body.removeChild(textarea)
        } catch {
          copied = false
        }
      }
      pushToast(copied ? 'ok' : 'bad', copied ? `${label} copiado.` : 'No pude copiar.')
    },
    [pushToast],
  )

  const setTone = useCallback(
    (tone: NegotiationTone) => {
      void updatePolicy({ tone })
    },
    [updatePolicy],
  )

  const commands = useMemo<PanelCommands>(
    () => ({
      setTab,
      setMode,
      setSettings,
      setSite,
      toast: pushToast,
      uploadPhoto,
      captureFromCamera,
      openCamera,
      closeCamera,
      loadDemoPhoto,
      clearPhoto,
      rescan,
      selectItem,
      updateItem,
      moveBox,
      addItem,
      removeItem,
      decide,
      setSize,
      evaluate,
      dismissPipeline,
      publish,
      publishRecommended,
      delist,
      markSold,
      connectMl,
      simulateQuestion,
      generateDraft,
      sendReply,
      approveDraft,
      openKit,
      closeKit,
      openSettings,
      closeSettings,
      copy,
      setTone,
      updatePolicy,
    }),
    [
      addItem,
      approveDraft,
      captureFromCamera,
      clearPhoto,
      closeCamera,
      closeKit,
      closeSettings,
      connectMl,
      copy,
      decide,
      delist,
      dismissPipeline,
      evaluate,
      generateDraft,
      loadDemoPhoto,
      markSold,
      moveBox,
      openCamera,
      openKit,
      openSettings,
      publish,
      publishRecommended,
      pushToast,
      removeItem,
      rescan,
      selectItem,
      sendReply,
      setMode,
      setSettings,
      setSite,
      setSize,
      setTone,
      setTab,
      simulateQuestion,
      updateItem,
      updatePolicy,
      uploadPhoto,
    ],
  )

  const store = useMemo<Store>(() => ({ state, commands }), [state, commands])
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

/** Comparador para la UI: precio del ítem + ajustes de la persona. */
export function comparisonFor(
  state: AppState,
  item: RoomItem,
): ReturnType<typeof compareChannels> {
  const price = priceOf(item, state.evaluations) || item.price || 0
  return compareChannels({
    site: state.snapshot.ml.siteId,
    price,
    size: state.sizes[item.id] ?? 'medium',
    packing: state.settings.packingBySite[state.snapshot.ml.siteId],
    hagglePct: state.settings.directHagglePct,
    goal: state.settings.goal,
  })
}

/** Ítems pendientes de publicación donde Mercado Libre es el canal recomendado o elegido. */
export function recommendedMlItems(state: AppState): RoomItem[] {
  return state.snapshot.items.filter((item) => {
    if (
      item.status === 'published' ||
      item.status === 'publishing' ||
      item.status === 'sold'
    ) {
      return false
    }
    const decision = state.decisions[item.id]
    if (decision === 'discarded' || decision === 'sell_direct') return false
    const price = priceOf(item, state.evaluations)
    if (price <= 0) return false
    if (decision === 'sell_ml') return true
    const serverRec = state.evalMeta[item.id]?.recommendedChannel
    if (serverRec === 'mercadolibre') return true
    return comparisonFor(state, item).winner === 'ml'
  })
}

export { MOCK_INIT, siteLabel }
