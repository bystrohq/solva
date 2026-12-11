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
  detectContactLeaks,
  roundPrice,
  type BlockReason,
  type BuyerQuestion,
  type CountrySite,
  type EvaluationResult,
  type ItemSize,
  type NegotiationTone,
  type PanelEvaluationView,
  type PanelSnapshot,
  type RoomItem,
} from '@vendetodo/shared'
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
  type AgentActionCall,
  type DeskaBridge,
  type DeskaInit,
} from './deska'
import { clamp01, money, round2, sanitizeName, uid } from './format'
import { dataUrlToBase64, fileToDataUrl, imageSize, isImageFile, MAX_IMAGE_BYTES } from './media'
import {
  createSeedSnapshot,
  delistMock,
  detectObjects,
  draftAnswer,
  evaluationFor,
  nextQuestion,
  publishMock,
} from './mock'
import type {
  ActivityEvent,
  AppState,
  DataMode,
  Decision,
  PanelCommands,
  PhotoState,
  Settings,
  Store,
  Tab,
} from './model'
import { priceOf } from './model'

const STORAGE_KEY = 'vendetodo/panel/v2'

interface Persisted {
  version: 2
  snapshot: PanelSnapshot
  evaluations: Record<string, PanelEvaluationView>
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
    updatedAt: result.createdAt,
  }
}

function templateSize(name: string): ItemSize {
  const template = ITEM_TEMPLATES.find((candidate) => candidate.name === name)
  return template?.size ?? 'medium'
}

async function readPersisted(bridge: DeskaBridge, mock: boolean): Promise<Persisted | null> {
  try {
    const stored = await bridge.storage.get<Persisted>(STORAGE_KEY)
    if (stored && stored.version === 2 && stored.snapshot) return stored
  } catch {
    /* storage vacío o panel cerrado */
  }
  if (mock) {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Persisted
        if (parsed.version === 2 && parsed.snapshot) return parsed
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
  const bootedRef = useRef(false)
  const processedRef = useRef(new Set<string>())
  const actionQueueRef = useRef<AgentActionCall[]>([])
  const actionBusyRef = useRef(false)
  const [hostTheme, setHostTheme] = useState<'light' | 'dark'>('light')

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

  // --- Boot: host, storage, servidor, snapshot ----------------------------
  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    const { bridge, mock } = getBridge()
    bridgeRef.current = bridge
    hostMockRef.current = mock

    const offTheme = bridge.on('theme', (payload: { theme?: { mode?: string }; mode?: string }) => {
      const mode = payload?.theme?.mode ?? payload?.mode
      if (mode === 'dark' || mode === 'light') setHostTheme(mode)
    })

    void (async () => {
      let init: DeskaInit | null = null
      try {
        init = await readyWithTimeout(bridge)
        initRef.current = init
        if (init.theme?.mode === 'dark' || init.theme?.mode === 'light') {
          setHostTheme(init.theme.mode)
        }
      } catch {
        initRef.current = null
      }

      const saved = await readPersisted(bridge, mock)
      const serverUp = await isServerUp()
      const runtime = mock ? 'browser' : serverUp ? 'local' : 'deska'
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

      set((previous) => ({
        ...previous,
        ready: true,
        runtime,
        mode,
        connection: serverUp ? 'live' : 'offline',
        snapshot,
        evaluations: saved?.evaluations ?? {},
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
      }))

      void bridge
        .setTitle(
          `${snapshot.items.length} ítems · ${
            snapshot.questions.filter((question) => question.status === 'pending').length
          } preguntas`,
        )
        .catch(() => {})
    })()

    return () => {
      offTheme()
    }
  }, [set])

  // --- Persistencia -------------------------------------------------------
  useEffect(() => {
    if (!state.ready) return
    const timer = setTimeout(() => {
      const payload: Persisted = {
        version: 2,
        snapshot: state.snapshot,
        evaluations: state.evaluations,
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
      void bridgeRef.current.storage.set(STORAGE_KEY, payload).catch(() => {})
      if (hostMockRef.current) {
        try {
          globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(payload))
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

  // --- Acciones MCP (se registran antes de ready) -------------------------
  // Una llamada puede llegar antes de que terminemos de cargar
  // `deska.storage` (panel oculto recién arrancado). Si respondiéramos con el
  // estado semilla, una lectura mentiría y una escritura se pisaría al cargar.
  // Por eso se encolan y se procesan de a una cuando `ready` es true.
  const processActions = useCallback(async () => {
    if (actionBusyRef.current) return
    actionBusyRef.current = true
    try {
      while (actionQueueRef.current.length > 0) {
        const call = actionQueueRef.current.shift()
        if (!call) break
        let result: unknown = { ok: false, error: 'failed' }
        try {
          const outcome = runAgentAction(call, stateRef.current)
          result = outcome.result
          if (outcome.next) {
            stateRef.current = outcome.next
            set(outcome.next)
          }
        } catch {
          result = { ok: false, error: 'failed' }
        }
        try {
          await bridgeRef.current.agent?.respond(call.callId, result)
        } catch {
          /* la llamada expiró (30 s) o el panel se cerró */
        }
      }
    } finally {
      actionBusyRef.current = false
    }
  }, [set])

  useEffect(() => {
    const bridge = bridgeRef.current
    const off = bridge.on('agent.action', (call: AgentActionCall) => {
      actionQueueRef.current.push(call)
      if (stateRef.current.ready) void processActions()
    })
    return off
  }, [processActions])

  useEffect(() => {
    if (state.ready) void processActions()
  }, [state.ready, processActions])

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
  const setTab = useCallback((tab: Tab) => set((previous) => ({ ...previous, tab })), [set])

  const syncPolicyToServer = useCallback(
    (patch: { autoReply?: boolean; tone?: NegotiationTone }) => {
      const current = stateRef.current
      if (current.mode !== 'live' || current.runtime === 'deska') return
      const existing = current.snapshot.policy
      const activeItem =
        current.snapshot.items.find((item) => item.id === current.snapshot.activeItemId) ??
        current.snapshot.items[0]
      const targetPrice = existing?.targetPrice ?? activeItem?.price ?? 100_000
      const floorPrice = Math.min(
        targetPrice,
        existing?.floorPrice ?? Math.round(targetPrice * 0.85),
      )
      void savePolicy({
        itemId: existing?.itemId ?? null,
        floorPrice,
        targetPrice,
        maxAutoDiscountPct: existing?.maxAutoDiscountPct ?? 15,
        minMarginPct: existing?.minMarginPct ?? 20,
        autoReply: patch.autoReply ?? current.settings.autoPilot,
        tone: patch.tone ?? existing?.tone ?? 'friendly',
        blockedTerms: existing?.blockedTerms ?? [],
      }).catch(() => {
        /* sincronización best-effort */
      })
    },
    [],
  )

  const setSettings = useCallback(
    (patch: Partial<Settings>) => {
      set((previous) => ({
        ...previous,
        settings: { ...previous.settings, ...patch },
      }))
      if (patch.autoPilot !== undefined) {
        syncPolicyToServer({ autoReply: patch.autoPilot })
      }
    },
    [set, syncPolicyToServer],
  )

  const setMode = useCallback(
    async (mode: DataMode) => {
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
        pushToast('bad', 'Este panel no tiene red. Abrí la página en localhost para usar el server.')
        return
      }
      const up = await isServerUp()
      if (!up) {
        pushToast('bad', 'No hay servidor en localhost:3456. Seguimos en simulación.')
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
        pushToast('ok', 'Conectado al servidor local.')
      } catch (error) {
        pushToast('bad', error instanceof Error ? error.message : 'No pude leer el estado.')
      }
    },
    [pushToast, set],
  )

  const setSite = useCallback(
    async (site: CountrySite) => {
      const current = stateRef.current
      if (current.snapshot.ml.siteId === site) return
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
      pushToast('info', `País: ${option?.country ?? site}. Precios de ejemplo recalculados.`)
    },
    [pushToast, set],
  )

  const adoptScan = useCallback(
    (
      items: RoomItem[],
      photo: PhotoState,
      note: string | null,
      mode: 'mock' | 'live',
      roomId?: string,
      sizeOverrides?: Record<string, ItemSize>,
    ) => {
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
        decisions: {},
        sizes,
        listings: {},
        serverNote: note,
        activity: [
          event('scan', `${normalized.length} objetos detectados`, {
            detail:
              mode === 'live'
                ? 'POST /api/scan-room'
                : photo.source === 'demo'
                  ? 'Foto de ejemplo (ilustración)'
                  : photo.name,
          }),
          ...previous.activity,
        ].slice(0, 60),
        toast: {
          id: uid('toast'),
          kind: note ? 'info' : 'ok',
          text: note ?? `Detectamos ${normalized.length} objetos. Confirmá los que quieras vender.`,
        },
      }))
    },
    [set],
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
      set((previous) => ({ ...previous, busy: [...previous.busy, 'scan'] }))
      try {
        const dataUrl = await fileToDataUrl(file)
        const size = await imageSize(dataUrl)
        const photo: PhotoState = {
          src: dataUrl,
          name: file.name,
          width: size.width,
          height: size.height,
          source: 'upload',
          addedAt: new Date().toISOString(),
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
            adoptScan(result.items, photo, result.warnings?.[0] ?? null, 'live', result.roomId)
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
              'El servidor todavía no expone /api/scan-room. Usamos detección simulada.',
              'mock',
            )
            return
          }
        }
        adoptScan(
          detectObjects({ site: current.snapshot.ml.siteId, roomId: current.snapshot.roomId }),
          photo,
          null,
          'mock',
        )
      } catch (error) {
        pushToast('bad', error instanceof Error ? error.message : 'No pude leer la foto.')
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== 'scan'),
        }))
      }
    },
    [adoptScan, pushToast, set],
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
      set((previous) => ({
        ...previous,
        cameraOpen: false,
        tab: 'room',
        busy: [...previous.busy, 'scan'],
      }))
      try {
        const now = new Date().toISOString()
        const current = stateRef.current
        const photo: PhotoState = {
          src: capture.dataUrl,
          name: capture.file.name,
          width: capture.width,
          height: capture.height,
          source: 'upload',
          addedAt: now,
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
              adoptScan(result.items, photo, result.warnings[0] ?? null, 'live', result.roomId)
              return
            }
            adoptScan(
              localItems,
              photo,
              'Objetos detectados en cámara. Configurá LLM_API_KEY para identificación completa con IA.',
              'mock',
              undefined,
              localSizes,
            )
            return
          } catch (error) {
            const notReady =
              error instanceof ApiError && (error.notImplemented || error.offline)
            if (!notReady && localItems.length === 0) throw error
          }
        }

        if (localItems.length > 0) {
          adoptScan(localItems, photo, null, 'mock', undefined, localSizes)
        } else {
          adoptScan(
            [],
            photo,
            'Foto capturada. Agregá un objeto o volvé a apuntar la cámara.',
            'mock',
          )
        }
      } catch (error) {
        pushToast('bad', error instanceof Error ? error.message : 'No pude procesar la captura.')
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== 'scan'),
        }))
      }
    },
    [adoptScan, pushToast, set],
  )

  const loadDemoPhoto = useCallback(async () => {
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
  }, [pushToast, set])

  const clearPhoto = useCallback(() => {
    set((previous) => ({ ...previous, photo: null }))
    pushToast('info', 'Foto quitada. Podés subir otra cuando quieras.')
  }, [pushToast, set])

  const rescan = useCallback(async () => {
    const current = stateRef.current
    if (!current.photo) {
      pushToast('info', 'Primero subí una foto del cuarto.')
      return
    }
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
          adoptScan(result.items, current.photo, result.warnings?.[0] ?? null, 'live', result.roomId)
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
      )
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'No pude volver a detectar.')
    } finally {
      set((previous) => ({
        ...previous,
        busy: previous.busy.filter((key) => key !== 'scan'),
      }))
    }
  }, [adoptScan, pushToast, set])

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
        if (priceChanged) delete evaluations[itemId]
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

  const evaluate = useCallback(
    async (itemId: string) => {
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return
      const price = item.price ?? 0
      const isLive = current.mode === 'live' && current.runtime !== 'deska'
      if (!isLive && price <= 0) {
        pushToast('bad', 'Poné un precio estimado antes de tasar.')
        return
      }
      set((previous) => ({ ...previous, busy: [...previous.busy, `evaluate:${itemId}`] }))
      try {
        let view: PanelEvaluationView
        let note: string | null = null
        if (isLive) {
          try {
            const result = await evaluateItem(itemId, {
              ...(price > 0 ? { price } : {}),
              size: current.sizes[itemId] ?? 'medium',
              channel: 'ml',
              condition: item.condition,
              packagingCost: current.settings.packingBySite[current.snapshot.ml.siteId],
            })
            view = evaluationView(result)
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
              pushToast(
                'bad',
                'No encontramos comparables suficientes. Ingresá un precio estimado y volvé a tasar.',
              )
              return
            }
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
            if (price <= 0) {
              pushToast('bad', 'El servidor no respondió. Poné un precio estimado para tasar local.')
              return
            }
            view = evaluationFor({
              site: current.snapshot.ml.siteId,
              itemId,
              price,
              size: current.sizes[itemId] ?? 'medium',
            })
            note = 'El servidor todavía no expone /api/items/:id/evaluate. Tasamos local.'
          }
        } else {
          view = evaluationFor({
            site: current.snapshot.ml.siteId,
            itemId,
            price,
            size: current.sizes[itemId] ?? 'medium',
          })
        }
        set((previous) => ({
          ...previous,
          evaluations: { ...previous.evaluations, [itemId]: view },
          snapshot: {
            ...previous.snapshot,
            evaluation: view,
            activeItemId: itemId,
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
          serverNote: note ?? previous.serverNote,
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
          toast: {
            id: uid('toast'),
            kind: note ? 'info' : 'ok',
            text:
              note ?? `Tasado en ${money(view.suggestedPrice, view.currency)}. Mirá el neto por canal.`,
          },
        }))
      } catch (error) {
        pushToast(
          'bad',
          error instanceof Error ? error.message : 'No pude tasar ese objeto.',
        )
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== `evaluate:${itemId}`),
        }))
      }
    },
    [pushToast, set],
  )

  const publish = useCallback(
    async (itemId: string) => {
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return
      const price = priceOf(item, current.evaluations)
      if (price <= 0) {
        pushToast('bad', 'Primero poné un precio y tasá el objeto.')
        return
      }
      set((previous) => ({ ...previous, busy: [...previous.busy, `publish:${itemId}`] }))
      try {
        let published: { item: RoomItem; url: string; mlItemId: string } | null = null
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
              mlItemId: live.mlItemId ?? '',
            }
          } catch (error) {
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
            published = publishMock(item, current.snapshot.ml.siteId)
            note = 'El servidor todavía no publica (501). Publicación simulada para la demo.'
          }
        } else {
          published = publishMock(item, current.snapshot.ml.siteId)
        }
        if (!published) return

        set((previous) => ({
          ...previous,
          snapshot: {
            ...previous.snapshot,
            activeItemId: itemId,
            items: previous.snapshot.items.map((candidate) =>
              candidate.id === itemId ? published.item : candidate,
            ),
          },
          decisions: { ...previous.decisions, [itemId]: 'sell_ml' },
          listings: {
            ...previous.listings,
            [itemId]: { url: published.url, publishedAt: new Date().toISOString() },
          },
          serverNote: note ?? previous.serverNote,
          activity: [
            event('publish', `${item.name} publicado en Mercado Libre`, {
              itemId,
              detail: published.mlItemId,
            }),
            ...previous.activity,
          ].slice(0, 60),
          toast: {
            id: uid('toast'),
            kind: note ? 'info' : 'ok',
            text: note ?? 'Publicado en Mercado Libre. Ya está en la mesa de ventas.',
          },
        }))

        if (
          initRef.current?.permissions.includes('notify') &&
          !initRef.current.declined.includes('notify')
        ) {
          void bridgeRef.current
            .notify?.({ title: 'VendeTodo', body: `${item.name} está en Mercado Libre.` })
            .catch(() => {})
        }
      } catch (error) {
        pushToast(
          'bad',
          error instanceof Error ? error.message : 'No pude publicar en Mercado Libre.',
        )
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== `publish:${itemId}`),
        }))
      }
    },
    [pushToast, set],
  )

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
            note = 'El servidor todavía no despublica (501). Cambio simulado.'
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
            ? 'Modo carpeta: Mercado Libre queda simulado. En localhost se conecta de verdad.'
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
      if (detectContactLeaks(text).length > 0) {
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

      const leaks = detectContactLeaks(answer)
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
      set((previous) => ({
        ...previous,
        snapshot: previous.snapshot.policy
          ? {
              ...previous.snapshot,
              policy: { ...previous.snapshot.policy, tone, updatedAt: new Date().toISOString() },
            }
          : previous.snapshot,
      }))
      syncPolicyToServer({ tone })
    },
    [set, syncPolicyToServer],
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
      publish,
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
      evaluate,
      generateDraft,
      loadDemoPhoto,
      markSold,
      moveBox,
      openCamera,
      openKit,
      openSettings,
      publish,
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

export { MOCK_INIT, siteLabel }
