/**
 * Estado + comandos de la app. Un solo store para que las tres vistas
 * (Cuarto, Mesa de ventas, Bandeja) vean lo mismo.
 *
 * Es el mismo store del panel de Deska (`apps/deska-panel/src/lib/store.tsx`)
 * con dos diferencias: la persistencia del host es `localStorage` (ver
 * `host.ts`) y no hay acciones MCP que atender.
 *
 * Reglas:
 *  - el snapshot del contrato manda; lo local (foto, decisiones) vive al lado;
 *  - en `mock` nada sale a internet;
 *  - en `live` el SSE sólo invalida: siempre se vuelve a leer `GET /api/state`.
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
import {
  detectObjectsInImage,
  scaleFallbackPrice,
  type CameraCaptureResult,
} from './camera'
import { compareChannels } from './compare'
import {
  DEFAULT_SETTINGS,
  DEMO_PHOTO_URL,
  DEMO_SELLER,
  ITEM_TEMPLATES,
  SITE_OPTIONS,
  siteLabel,
} from './constants'
import { getHost, type HostBridge } from './host'
import { clamp01, money, sanitizeName, uid } from './format'
import { dataUrlToBase64, fileToDataUrl, imageSize, isImageFile, MAX_IMAGE_BYTES, compressImageDataUrl } from './media'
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
import { cloudEvaluateItem, cloudScanRoom, isCloudAiAvailable } from './cloudAi'

const STORAGE_KEY = 'solva/web/v1'

interface Persisted {
  version: 2
  snapshot: PanelSnapshot
  evaluations: Record<string, PanelEvaluationView>
  evalMeta?: Record<string, EvaluationMeta>
  photo: PhotoState | null
  photoItemIds?: string[]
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
    photoItemIds: [],
    decisions: {},
    sizes: {},
    listings: {},
    activity: [],
    settings: DEFAULT_SETTINGS,
    busy: [],
    toast: null,
    serverNote: null,
    kitItemId: null,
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

function evaluationMetaFrom(result: EvaluationResult): EvaluationMeta {
  const rationaleLower = result.rationale.toLowerCase()
  const mlFeesConfirmed =
    result.source === 'ml-comps' ||
    rationaleLower.includes('costos reales confirmados con mercado libre')
  return {
    source: result.source,
    comps: result.comps ?? [],
    mlFeesConfirmed,
    ...(result.recommendedChannel ? { recommendedChannel: result.recommendedChannel } : {}),
    ...(result.rationale ? { rationale: result.rationale } : {}),
  }
}

/** Traduce avisos técnicos del servidor a español claro para la persona. */
function humanizeWarning(warning: string | null | undefined): string | null {
  const trimmed = warning?.trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  if (lower.includes('llm_api_key')) {
    return 'Usamos detección local para marcar tus objetos. Podés editar nombres y precios antes de tasar.'
  }
  if (lower.includes('501') || lower.includes('not_implemented')) {
    return 'Esta función todavía se está ejecutando en modo local.'
  }
  if (
    lower.includes('localhost:3456') ||
    lower.includes('/api/scan-room') ||
    lower.includes('/api/items/') ||
    lower.includes('backend real')
  ) {
    return 'Trabajamos con estimación local mientras el servicio remoto no está disponible.'
  }
  return trimmed
}

/** ¿Esta instalación puede usar la IA stateless del API cloud como respaldo? */
function cloudAiEnabled(state: AppState): boolean {
  return state.settings.cloudAi !== false && isCloudAiAvailable()
}

/**
 * Un escaneo puede fallar por un hipo del modelo y no por falta de servicio.
 * En ese caso conviene probar el siguiente camino (cloud, después el modelo
 * local del navegador) antes de dejar a la persona sin objetos.
 */
function isScanRecoverable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.notImplemented || error.offline) return true
  return error.status === 409 || error.status === 422 || error.status === 429 || error.status >= 500
}

/**
 * Copia comprimida de la foto para los endpoints cloud. El bbox que devuelve el
 * modelo viene normalizado 0..1, así que la resolución no afecta el recuadro.
 */
async function cloudImagePayload(dataUrl: string): Promise<{
  imageBase64: string
  imageWidth?: number
  imageHeight?: number
}> {
  const compressed = await compressImageDataUrl(dataUrl)
  const size = await imageSize(compressed)
  return {
    imageBase64: dataUrlToBase64(compressed),
    imageWidth: size.width,
    imageHeight: size.height,
  }
}

function manualFallbackItem(roomId: string): {
  items: RoomItem[]
  sizes: Record<string, ItemSize>
  notice: string
} {
  const now = new Date().toISOString()
  const id = uid('itm')
  return {
    items: [
      {
        id,
        roomId,
        name: 'Objeto principal',
        condition: 'used',
        quantity: 1,
        status: 'draft',
        price: 0,
        bbox: { x: 0.22, y: 0.18, w: 0.56, h: 0.62, label: 'objeto', confidence: 1 },
        createdAt: now,
        updatedAt: now,
      },
    ],
    sizes: { [id]: 'medium' },
    notice: 'Foto cargada. Acomodá el recuadro, poné el nombre y tocá Tasar con IA.',
  }
}

function templateSize(name: string): ItemSize {
  const template = ITEM_TEMPLATES.find((candidate) => candidate.name === name)
  return template?.size ?? 'medium'
}

async function readPersisted(host: HostBridge): Promise<Persisted | null> {
  try {
    const stored = await host.storage.get<Persisted>(STORAGE_KEY)
    if (stored && stored.version === 2 && stored.snapshot) return stored
  } catch {
    /* storage vacío o app cerrada */
  }
  return null
}

/** `?tab=inbox` desde un acceso directo de la PWA. */
function tabFromLocation(): Tab | null {
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(window.location.search).get('tab')
  return value === 'room' || value === 'sales' || value === 'inbox' ? value : null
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
  const hostRef = useRef<HostBridge>(getHost())
  const bootedRef = useRef(false)
  const processedRef = useRef(new Set<string>())
  const pipelineRunRef = useRef<string | null>(null)
  const pipelineAbortRef = useRef<AbortController | null>(null)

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

  const cancelPipeline = useCallback(
    (clear = true) => {
      pipelineRunRef.current = null
      pipelineAbortRef.current?.abort()
      pipelineAbortRef.current = null
      if (clear) {
        set((previous) => (previous.pipeline ? { ...previous, pipeline: null } : previous))
      }
    },
    [set],
  )

  const dismissPipeline = useCallback(() => {
    cancelPipeline(true)
  }, [cancelPipeline])

  const startVisionPipeline = useCallback((): { runId: string; controller: AbortController } => {
    pipelineAbortRef.current?.abort()
    const runId = uid('pipe')
    const controller = new AbortController()
    pipelineRunRef.current = runId
    pipelineAbortRef.current = controller
    const nextPipeline: AgentPipelineState = {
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
    set((previous) => ({ ...previous, pipeline: nextPipeline }))
    return { runId, controller }
  }, [set])

  useEffect(() => {
    return () => {
      pipelineAbortRef.current?.abort()
      pipelineRunRef.current = null
    }
  }, [])

  // --- Tema: `auto` sigue al sistema y reacciona si cambia en vivo --------
  useEffect(() => {
    const preference = state.settings.theme
    const system = window.matchMedia('(prefers-color-scheme: dark)')

    const apply = () => {
      const mode =
        preference === 'auto' ? (system.matches ? 'dark' : 'light') : preference
      document.documentElement.dataset.theme = mode
    }

    apply()
    if (preference !== 'auto') return
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [state.settings.theme])

  // --- Boot: storage, servidor, snapshot ----------------------------------
  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    const host = getHost()
    hostRef.current = host

    void (async () => {
      const saved = await readPersisted(host)
      const serverUp = await isServerUp()
      const runtime = serverUp ? 'local' : 'browser'
      const mode: DataMode = saved?.mode ?? (serverUp ? 'live' : 'mock')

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
        evalMeta: saved?.evalMeta ?? {},
        pipeline: null,
        photo: saved?.photo ?? null,
        photoItemIds:
          saved?.photoItemIds ??
          (saved?.photo
            ? (saved?.snapshot.items ?? []).filter((item) => item.bbox).map((item) => item.id)
            : []),
        decisions: saved?.decisions ?? {},
        sizes:
          saved?.sizes ??
          Object.fromEntries(snapshot.items.map((item) => [item.id, templateSize(item.name)])),
        listings: saved?.listings ?? {},
        activity: saved?.activity ?? [],
        settings: { ...DEFAULT_SETTINGS, ...saved?.settings, cloudAi: true },
        tab: tabFromLocation() ?? saved?.tab ?? 'room',
        lastSyncAt: saved?.lastSyncAt ?? null,
      }))

      void host
        .setTitle(
          `${snapshot.items.length} ítems · ${
            snapshot.questions.filter((question) => question.status === 'pending').length
          } preguntas`,
        )
        .catch(() => {})
    })()
  }, [set])

  // --- Persistencia -------------------------------------------------------
  useEffect(() => {
    if (!state.ready) return
    const timer = setTimeout(() => {
      // `cloudAi` vive en la sesión: si se elige simulación, vale hasta recargar.
      // Persistirlo dejaba a un visitante de producción sin IA para siempre.
      const { cloudAi: _sessionOnly, ...persistedSettings } = state.settings
      const payload: Persisted = {
        version: 2,
        snapshot: state.snapshot,
        evaluations: state.evaluations,
        evalMeta: state.evalMeta,
        photo: state.photo,
        photoItemIds: state.photoItemIds,
        decisions: state.decisions,
        sizes: state.sizes,
        listings: state.listings,
        activity: state.activity.slice(0, 60),
        settings: persistedSettings as Settings,
        mode: state.mode,
        tab: state.tab,
        lastSyncAt: state.lastSyncAt,
      }
      void hostRef.current.storage.set(STORAGE_KEY, payload).catch(() => {})
    }, 350)
    return () => clearTimeout(timer)
  }, [
    state.ready,
    state.snapshot,
    state.evaluations,
    state.evalMeta,
    state.photo,
    state.photoItemIds,
    state.decisions,
    state.sizes,
    state.listings,
    state.activity,
    state.settings,
    state.mode,
    state.tab,
    state.lastSyncAt,
  ])

  // --- Título de la pestaña / ventana de la PWA ---------------------------
  useEffect(() => {
    if (!state.ready) return
    const pending = state.snapshot.questions.filter(
      (question) => question.status === 'pending' || question.status === 'drafted',
    ).length
    void hostRef.current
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
    if (!state.ready || state.mode !== 'live') return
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

  const updatePolicy = useCallback(
    async (patch: {
      floorPrice?: number
      targetPrice?: number
      maxAutoDiscountPct?: number
      tone?: NegotiationTone
      autoReply?: boolean
    }): Promise<boolean> => {
      const current = stateRef.current
      const existing = current.snapshot.policy
      const active =
        current.snapshot.items.find((item) => item.id === current.snapshot.activeItemId) ??
        current.snapshot.items[0]
      const fallbackTarget = existing?.targetPrice ?? (active?.price && active.price > 0 ? active.price : 100_000)
      const fallbackFloor = existing?.floorPrice ?? Math.round(fallbackTarget * 0.75)

      const floorPrice = patch.floorPrice ?? fallbackFloor
      const targetPrice = patch.targetPrice ?? fallbackTarget
      const maxAutoDiscountPct = patch.maxAutoDiscountPct ?? existing?.maxAutoDiscountPct ?? 15
      const tone = patch.tone ?? existing?.tone ?? 'friendly'
      const autoReply = patch.autoReply ?? existing?.autoReply ?? current.settings.autoPilot

      if (!Number.isFinite(floorPrice) || floorPrice < 0) {
        pushToast('bad', 'El precio mínimo no puede ser negativo.')
        return false
      }
      if (!Number.isFinite(targetPrice) || targetPrice < floorPrice) {
        pushToast('bad', 'El precio objetivo tiene que ser igual o mayor al mínimo.')
        return false
      }
      if (
        !Number.isFinite(maxAutoDiscountPct) ||
        maxAutoDiscountPct < 0 ||
        maxAutoDiscountPct > 80
      ) {
        pushToast('bad', 'El descuento máximo tiene que estar entre 0% y 80%.')
        return false
      }

      const nextLocal: NegotiationPolicy = {
        itemId: existing?.itemId ?? null,
        floorPrice,
        targetPrice,
        maxAutoDiscountPct: Math.round(maxAutoDiscountPct),
        minMarginPct: existing?.minMarginPct ?? 20,
        autoReply,
        tone,
        blockedTerms: existing?.blockedTerms ?? [],
        updatedAt: new Date().toISOString(),
      }

      let committed = nextLocal
      if (current.mode === 'live') {
        try {
          committed = await savePolicy({
            itemId: nextLocal.itemId,
            floorPrice: nextLocal.floorPrice,
            targetPrice: nextLocal.targetPrice,
            maxAutoDiscountPct: nextLocal.maxAutoDiscountPct,
            minMarginPct: nextLocal.minMarginPct,
            autoReply: nextLocal.autoReply,
            tone: nextLocal.tone,
            blockedTerms: nextLocal.blockedTerms,
          })
        } catch (error) {
          if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
            pushToast(
              'bad',
              error instanceof Error ? error.message : 'No pude guardar las reglas de negociación.',
            )
            return false
          }
        }
      }

      set((previous) => ({
        ...previous,
        snapshot: {
          ...previous.snapshot,
          policy: committed,
        },
        settings:
          patch.autoReply !== undefined
            ? { ...previous.settings, autoPilot: committed.autoReply }
            : previous.settings,
      }))
      return true
    },
    [pushToast, set],
  )

  const setSettings = useCallback(
    (patch: Partial<Settings>) => {
      set((previous) => ({
        ...previous,
        settings: { ...previous.settings, ...patch },
      }))
      if (patch.autoPilot !== undefined) {
        void updatePolicy({ autoReply: patch.autoPilot })
      }
    },
    [set, updatePolicy],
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
          // Simulación elegida a mano = cero red, como promete el panel.
          settings: { ...previous.settings, cloudAi: false },
        }))
        pushToast('info', 'Simulación local: nada sale a internet.')
        return
      }
      const up = await isServerUp()
      if (!up) {
        pushToast('bad', 'No pudimos conectar con el servicio. Seguimos en modo simulación.')
        set((previous) => ({ ...previous, mode: 'mock', connection: 'offline' }))
        return
      }
      set((previous) => ({
        ...previous,
        mode: 'live',
        connection: 'connecting',
        serverNote: null,
        settings: { ...previous.settings, cloudAi: true },
      }))
      try {
        const live = await getState()
        set((previous) => ({
          ...previous,
          snapshot: live,
          connection: 'live',
          lastSyncAt: live.updatedAt,
        }))
        pushToast('ok', 'Conectado en vivo.')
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

  const evaluateOne = useCallback(
    async (
      itemId: string,
      options?: { silent?: boolean; signal?: AbortSignal; item?: RoomItem },
    ): Promise<'ok' | 'error' | 'aborted'> => {
      if (options?.signal?.aborted) return 'aborted'
      const current = stateRef.current
      // Recién escaneado: el ítem todavía no está en el estado commitido.
      const item =
        current.snapshot.items.find((candidate) => candidate.id === itemId) ?? options?.item
      if (!item) return 'error'
      const price = item.price ?? 0
      const isLive = current.mode === 'live'
      const site = current.snapshot.ml.siteId
      const size = current.sizes[itemId] ?? 'medium'

      set((previous) => ({
        ...previous,
        busy: previous.busy.includes(`evaluate:${itemId}`)
          ? previous.busy
          : [...previous.busy, `evaluate:${itemId}`],
      }))
      try {
        let committed: {
          view: PanelEvaluationView
          meta: EvaluationMeta
          note: string | null
        } | null = null

        if (isLive) {
          try {
            const result = await evaluateItem(itemId, {
              ...(price > 0 ? { price } : {}),
              size,
              channel: 'ml',
              condition: item.condition,
              packagingCost: current.settings.packingBySite[site],
            })
            if (options?.signal?.aborted) return 'aborted'
            committed = {
              view: evaluationView(result),
              meta: evaluationMetaFrom(result),
              note: null,
            }
          } catch (error) {
            if (options?.signal?.aborted) return 'aborted'
            if (error instanceof ApiError && error.status === 409) {
              if (!options?.silent) {
                pushToast(
                  'bad',
                  'No encontramos comparables suficientes. Ingresá un precio estimado y volvé a tasar.',
                )
                document.getElementById('room-price-input')?.focus()
              }
              return 'error'
            }
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
          }
        }

        // Producción sin server local: la IA del cloud hace comparables reales
        // con el mismo motor de fees que localhost.
        if (!committed && cloudAiEnabled(current)) {
          try {
            const result = await cloudEvaluateItem({
              item,
              site,
              size,
              ...(price > 0 ? { price } : {}),
              packagingCost: current.settings.packingBySite[site],
            })
            if (options?.signal?.aborted) return 'aborted'
            committed = {
              view: evaluationView(result),
              meta: evaluationMetaFrom(result),
              note: null,
            }
          } catch (error) {
            if (options?.signal?.aborted) return 'aborted'
            // 409/429/502/503: mejor una estimación honesta que un error muerto.
            if (!(error instanceof ApiError)) throw error
          }
        }

        if (!committed) {
          const effectivePrice =
            price > 0 ? price : estimateFallbackPrice(item.name, size, site)
          const view = evaluationFor({
            site,
            itemId,
            price: effectivePrice,
            size,
          })
          committed = {
            view,
            meta: {
              source: 'model',
              comps: [],
              mlFeesConfirmed: false,
              rationale: view.rationale,
            },
            note: isLive
              ? 'Tasación calculada con tabla oficial de Mercado Libre en modo local.'
              : 'Estimación local: la búsqueda web de la IA no está disponible.',
          }
        }

        if (options?.signal?.aborted) return 'aborted'
        const { view, meta, note } = committed

        set((previous) => {
          const keepSelection = Boolean(options?.silent)
          const nextActiveId = keepSelection ? previous.snapshot.activeItemId : itemId
          const nextSnapshotEval =
            nextActiveId === itemId ? view : previous.snapshot.evaluation
          return {
            ...previous,
            evaluations: { ...previous.evaluations, [itemId]: view },
            evalMeta: { ...previous.evalMeta, [itemId]: meta },
            snapshot: {
              ...previous.snapshot,
              evaluation: nextSnapshotEval,
              activeItemId: nextActiveId,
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
            ...(options?.silent
              ? {}
              : {
                  toast: {
                    id: uid('toast'),
                    kind: note ? 'info' : 'ok',
                    text:
                      note ??
                      `Tasado en ${money(view.suggestedPrice, view.currency)}. Mirá el neto por canal.`,
                  },
                }),
          }
        })
        return 'ok'
      } catch (error) {
        if (!options?.silent && !options?.signal?.aborted) {
          pushToast(
            'bad',
            error instanceof Error ? error.message : 'No pude tasar ese objeto.',
          )
        }
        return options?.signal?.aborted ? 'aborted' : 'error'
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
      await evaluateOne(itemId, options)
    },
    [evaluateOne],
  )

  const runPostScanPipeline = useCallback(
    async (runId: string, controller: AbortController, refs: Array<RoomItem | string>) => {
      // El escaneo cloud devuelve los ítems completos: evaluarlos ya, sin esperar
      // a que React commitee el estado nuevo.
      const targets = refs.slice(0, 4).map((ref) =>
        typeof ref === 'string' ? { id: ref, item: undefined as RoomItem | undefined } : { id: ref.id, item: ref },
      )
      if (targets.length === 0) {
        if (pipelineRunRef.current === runId) cancelPipeline(true)
        return
      }
      if (pipelineRunRef.current !== runId || controller.signal.aborted) return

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

      let completed = 0
      let failed = 0
      let cursor = 0

      const worker = async () => {
        while (cursor < targets.length) {
          if (pipelineRunRef.current !== runId || controller.signal.aborted) return
          const index = cursor
          cursor += 1
          const target = targets[index]
          if (!target) continue
          const outcome = await evaluateOne(target.id, {
            silent: true,
            signal: controller.signal,
            ...(target.item ? { item: target.item } : {}),
          })
          if (pipelineRunRef.current !== runId || controller.signal.aborted) return
          if (outcome === 'ok') completed += 1
          else if (outcome === 'error') failed += 1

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
                  comps: completed + failed >= targets.length ? (completed > 0 ? 'done' : 'error') : 'active',
                  channels: completed > 0 ? 'active' : 'pending',
                  ready: 'pending',
                },
              },
            }
          })
        }
      }

      const concurrency = Math.min(2, targets.length)
      await Promise.all(Array.from({ length: concurrency }, () => worker()))

      if (pipelineRunRef.current !== runId || controller.signal.aborted) return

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

      if (completed > 0) {
        pushToast(
          'ok',
          completed === 1
            ? 'Listo: 1 objeto tasado con comparativa de canales.'
            : `Listo: ${completed} objetos tasados con comparativa de canales.`,
        )
      } else if (failed > 0) {
        pushToast(
          'info',
          'Objetos marcados. Poné un precio estimado y tocá Tasar con IA.',
        )
      }
    },
    [cancelPipeline, evaluateOne, pushToast, set],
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
      const cleanNote = humanizeWarning(note)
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
        photoItemIds: normalized.map((item) => item.id),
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
          event('scan', `${normalized.length} ${normalized.length === 1 ? 'objeto detectado' : 'objetos detectados'}`, {
            detail:
              mode === 'live'
                ? 'Escaneo con visión IA'
                : photo.source === 'demo'
                  ? 'Foto de ejemplo (ilustración)'
                  : photo.name,
          }),
          ...previous.activity,
        ].slice(0, 60),
        toast: {
          id: uid('toast'),
          kind: cleanNote ? 'info' : 'ok',
          text:
            cleanNote ??
            `Detectamos ${normalized.length} ${normalized.length === 1 ? 'objeto' : 'objetos'}. Confirmá los que quieras vender.`,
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
      const { runId, controller } = startVisionPipeline()
      set((previous) => ({ ...previous, busy: [...previous.busy, 'scan'] }))
      try {
        const dataUrl = await fileToDataUrl(file)
        const size = await imageSize(dataUrl)
        if (pipelineRunRef.current !== runId || controller.signal.aborted) return
        const photo: PhotoState = {
          src: dataUrl,
          name: file.name,
          width: size.width,
          height: size.height,
          source: 'upload',
          addedAt: new Date().toISOString(),
        }
        // La foto se muestra ya: mientras la IA piensa, la UI va con esqueletos
        // en vez de una pantalla de carga que esconde la imagen.
        set((previous) => ({ ...previous, photo, photoItemIds: [] }))
        const current = stateRef.current
        if (current.mode === 'live') {
          try {
            const result = await scanRoom({
              roomId: current.snapshot.roomId,
              roomName: current.snapshot.roomName,
              imageBase64: dataUrlToBase64(dataUrl),
              mimeType: file.type,
            })
            if (pipelineRunRef.current !== runId || controller.signal.aborted) return
            const isDemoFallback = result.warnings.some((w) =>
              w.toLowerCase().includes('llm_api_key'),
            )
            if (!isDemoFallback) {
              adoptScan(result.items, photo, result.warnings?.[0] ?? null, 'live', result.roomId)
              if (result.items.length > 0) {
                void runPostScanPipeline(runId, controller, result.items)
              } else {
                cancelPipeline(true)
              }
              return
            }
          } catch (error) {
            // El server local falló: probamos el cloud antes del modelo del navegador.
            if (!isScanRecoverable(error)) throw error
          }
        }

        // Sin server local (producción): visión real en el cloud con el mismo prompt.
        if (cloudAiEnabled(current)) {
          try {
            const payload = await cloudImagePayload(dataUrl)
            if (pipelineRunRef.current !== runId || controller.signal.aborted) return
            const result = await cloudScanRoom({
              ...payload,
              roomId: current.snapshot.roomId,
              roomName: current.snapshot.roomName,
            })
            if (pipelineRunRef.current !== runId || controller.signal.aborted) return
            if (result.items.length > 0) {
              adoptScan(result.items, photo, result.warnings[0] ?? null, 'live', result.roomId)
              void runPostScanPipeline(runId, controller, result.items)
              return
            }
          } catch (error) {
            if (!(error instanceof ApiError)) throw error
          }
        }

        const detected = await detectObjectsInImage(dataUrl, {
          site: current.snapshot.ml.siteId,
          roomId: current.snapshot.roomId,
        })
        if (pipelineRunRef.current !== runId || controller.signal.aborted) return

        if (detected && detected.items.length > 0) {
          adoptScan(detected.items, photo, null, 'mock', undefined, detected.sizes)
          void runPostScanPipeline(runId, controller, detected.items)
        } else {
          const fallback = manualFallbackItem(current.snapshot.roomId)
          adoptScan(fallback.items, photo, fallback.notice, 'mock', undefined, fallback.sizes)
          cancelPipeline(true)
        }
      } catch (error) {
        cancelPipeline(true)
        pushToast('bad', error instanceof Error ? error.message : 'No pude leer la foto.')
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== 'scan'),
        }))
      }
    },
    [adoptScan, cancelPipeline, pushToast, runPostScanPipeline, set, startVisionPipeline],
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
      const { runId, controller } = startVisionPipeline()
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

        if (current.mode === 'live') {
          try {
            const result = await scanRoom({
              roomId: current.snapshot.roomId,
              roomName: current.snapshot.roomName,
              imageBase64: dataUrlToBase64(capture.dataUrl),
              mimeType: 'image/jpeg',
            })
            if (pipelineRunRef.current !== runId || controller.signal.aborted) return
            const isDemoFallback = result.warnings.some((w) =>
              w.toLowerCase().includes('llm_api_key'),
            )
            if (!isDemoFallback || localItems.length === 0) {
              adoptScan(result.items, photo, result.warnings[0] ?? null, 'live', result.roomId)
              if (result.items.length > 0) {
                void runPostScanPipeline(runId, controller, result.items)
              } else {
                cancelPipeline(true)
              }
              return
            }
            adoptScan(
              localItems,
              photo,
              'Objetos detectados en cámara. Podés ajustar nombres y precios antes de publicar.',
              'mock',
              undefined,
              localSizes,
            )
            void runPostScanPipeline(runId, controller, localItems)
            return
          } catch (error) {
            if (!isScanRecoverable(error) && localItems.length === 0) throw error
          }
        }

        // Producción: la captura también pasa por la visión real del cloud.
        if (cloudAiEnabled(current)) {
          try {
            const payload = await cloudImagePayload(capture.dataUrl)
            if (pipelineRunRef.current !== runId || controller.signal.aborted) return
            const result = await cloudScanRoom({
              ...payload,
              roomId: current.snapshot.roomId,
              roomName: current.snapshot.roomName,
            })
            if (pipelineRunRef.current !== runId || controller.signal.aborted) return
            if (result.items.length > 0) {
              adoptScan(result.items, photo, result.warnings[0] ?? null, 'live', result.roomId)
              void runPostScanPipeline(runId, controller, result.items)
              return
            }
          } catch (error) {
            if (!(error instanceof ApiError)) throw error
          }
        }

        if (localItems.length > 0) {
          adoptScan(localItems, photo, null, 'mock', undefined, localSizes)
          void runPostScanPipeline(runId, controller, localItems)
        } else {
          const detected = await detectObjectsInImage(capture.dataUrl, {
            site: current.snapshot.ml.siteId,
            roomId: current.snapshot.roomId,
          })
          if (pipelineRunRef.current !== runId || controller.signal.aborted) return
          if (detected && detected.items.length > 0) {
            adoptScan(detected.items, photo, null, 'mock', undefined, detected.sizes)
            void runPostScanPipeline(runId, controller, detected.items)
          } else {
            const fallback = manualFallbackItem(current.snapshot.roomId)
            adoptScan(fallback.items, photo, fallback.notice, 'mock', undefined, fallback.sizes)
            cancelPipeline(true)
          }
        }
      } catch (error) {
        cancelPipeline(true)
        pushToast('bad', error instanceof Error ? error.message : 'No pude procesar la captura.')
      } finally {
        set((previous) => ({
          ...previous,
          busy: previous.busy.filter((key) => key !== 'scan'),
        }))
      }
    },
    [adoptScan, cancelPipeline, pushToast, runPostScanPipeline, set, startVisionPipeline],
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
        photoItemIds: items.map((item) => item.id),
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

  const rescan = useCallback(async () => {
    const current = stateRef.current
    if (!current.photo) {
      pushToast('info', 'Primero subí una foto del cuarto.')
      return
    }
    const { runId, controller } = startVisionPipeline()
    set((previous) => ({ ...previous, busy: [...previous.busy, 'scan'] }))
    try {
      if (current.photo.source === 'demo') {
        adoptScan(
          detectObjects({
            site: current.snapshot.ml.siteId,
            roomId: current.snapshot.roomId,
          }),
          current.photo,
          null,
          'mock',
        )
        cancelPipeline(true)
        return
      }

      if (current.mode === 'live') {
        try {
          const result = await scanRoom({
            roomId: current.snapshot.roomId,
            roomName: current.snapshot.roomName,
            imageBase64: dataUrlToBase64(current.photo.src),
            mimeType: 'image/jpeg',
          })
          if (pipelineRunRef.current !== runId || controller.signal.aborted) return
          const isDemoFallback = result.warnings.some((w) =>
            w.toLowerCase().includes('llm_api_key'),
          )
          if (!isDemoFallback) {
            adoptScan(result.items, current.photo, result.warnings?.[0] ?? null, 'live', result.roomId)
            if (result.items.length > 0) {
              void runPostScanPipeline(runId, controller, result.items)
            } else {
              cancelPipeline(true)
            }
            return
          }
        } catch (error) {
          if (!isScanRecoverable(error)) throw error
        }
      }

      // Producción: re-escanear la foto existente con la visión del cloud.
      if (cloudAiEnabled(current)) {
        try {
          const payload = await cloudImagePayload(current.photo.src)
          if (pipelineRunRef.current !== runId || controller.signal.aborted) return
          const result = await cloudScanRoom({
            ...payload,
            roomId: current.snapshot.roomId,
            roomName: current.snapshot.roomName,
          })
          if (pipelineRunRef.current !== runId || controller.signal.aborted) return
          if (result.items.length > 0) {
            adoptScan(result.items, current.photo, result.warnings[0] ?? null, 'live', result.roomId)
            void runPostScanPipeline(runId, controller, result.items)
            return
          }
        } catch (error) {
          if (!(error instanceof ApiError)) throw error
        }
      }

      const detected = await detectObjectsInImage(current.photo.src, {
        site: current.snapshot.ml.siteId,
        roomId: current.snapshot.roomId,
      })
      if (pipelineRunRef.current !== runId || controller.signal.aborted) return
      if (detected && detected.items.length > 0) {
        adoptScan(detected.items, current.photo, null, 'mock', undefined, detected.sizes)
        void runPostScanPipeline(runId, controller, detected.items)
      } else {
        const fallback = manualFallbackItem(current.snapshot.roomId)
        adoptScan(fallback.items, current.photo, fallback.notice, 'mock', undefined, fallback.sizes)
        cancelPipeline(true)
      }
    } catch (error) {
      cancelPipeline(true)
      pushToast('bad', error instanceof Error ? error.message : 'No pude volver a detectar.')
    } finally {
      set((previous) => ({
        ...previous,
        busy: previous.busy.filter((key) => key !== 'scan'),
      }))
    }
  }, [adoptScan, cancelPipeline, pushToast, runPostScanPipeline, set, startVisionPipeline])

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
      photoItemIds: [...previous.photoItemIds, id],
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
          photoItemIds: previous.photoItemIds.filter((id) => id !== itemId),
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

  const publishOne = useCallback(
    async (itemId: string, options?: { silent?: boolean }): Promise<boolean> => {
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return false
      const price = priceOf(item, current.evaluations)
      if (price <= 0) {
        if (!options?.silent) pushToast('bad', 'Primero poné un precio y tasá el objeto.')
        return false
      }
      set((previous) => ({
        ...previous,
        busy: previous.busy.includes(`publish:${itemId}`)
          ? previous.busy
          : [...previous.busy, `publish:${itemId}`],
      }))
      try {
        let published: { item: RoomItem; url: string; mlItemId: string } | null = null
        let note: string | null = null
        if (current.mode === 'live') {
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
            note = 'Publicación guardada en modo simulación local.'
          }
        } else {
          published = publishMock(item, current.snapshot.ml.siteId)
        }
        if (!published) return false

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
          serverNote: note ?? previous.serverNote,
          ...(options?.silent
            ? {}
            : {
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
              }),
        }))

        if (!options?.silent) {
          void hostRef.current
            .notify({ title: 'Solva', body: `${item.name} está en Mercado Libre.` })
            .catch(() => {})
        }
        return true
      } catch (error) {
        if (!options?.silent) {
          pushToast(
            'bad',
            error instanceof Error ? error.message : 'No pude publicar en Mercado Libre.',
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
      await publishOne(itemId)
    },
    [publishOne],
  )

  const publishRecommended = useCallback(async () => {
    const targets = recommendedMlItems(stateRef.current)
    if (targets.length === 0) {
      pushToast('info', 'No quedan objetos recomendados pendientes para publicar en ML.')
      return
    }
    set((previous) => ({
      ...previous,
      busy: previous.busy.includes('publish:batch')
        ? previous.busy
        : [...previous.busy, 'publish:batch'],
    }))
    let publishedCount = 0
    let failedCount = 0
    try {
      for (const item of targets) {
        const ok = await publishOne(item.id, { silent: true })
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
                ? '1 objeto recomendado publicado en ML'
                : `${publishedCount} objetos recomendados publicados en ML`,
              {
                detail: failedCount > 0 ? `${failedCount} con error` : 'Publicación por lote',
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
            ? 'Publicamos 1 objeto en Mercado Libre.'
            : `Publicamos ${publishedCount} objetos en Mercado Libre.`,
        )
      } else if (publishedCount > 0) {
        pushToast(
          'info',
          `Publicamos ${publishedCount} en ML. ${failedCount} no se pudieron publicar.`,
        )
      } else {
        pushToast('bad', 'No pudimos publicar los objetos recomendados.')
      }
    } finally {
      set((previous) => ({
        ...previous,
        busy: previous.busy.filter((key) => key !== 'publish:batch'),
      }))
    }
  }, [publishOne, pushToast, set])

  const delist = useCallback(
    async (itemId: string, reason: 'pause' | 'sold_elsewhere' | 'sold' | 'error') => {
      const current = stateRef.current
      const item = current.snapshot.items.find((candidate) => candidate.id === itemId)
      if (!item) return
      set((previous) => ({ ...previous, busy: [...previous.busy, `delist:${itemId}`] }))
      try {
        let updated: RoomItem
        let note: string | null = null
        if (current.mode === 'live') {
          try {
            updated = await delistItem(itemId, reason)
          } catch (error) {
            if (!(error instanceof ApiError && (error.notImplemented || error.offline))) {
              throw error
            }
            updated = delistMock(item, reason)
            note = 'Cambio aplicado en modo simulación local.'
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
    if (current.mode === 'live') {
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
        text: 'Mercado Libre conectado (simulación local).',
      },
    }))
  }, [pushToast, set])

  const simulateQuestion = useCallback(
    async (itemId?: string) => {
      const current = stateRef.current
      if (current.mode === 'live') {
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

      if (current.mode === 'live') {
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
        if (current.mode === 'live') {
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

  const copy = useCallback(
    async (text: string, label = 'Texto') => {
      let copied = false
      try {
        copied = (await hostRef.current.clipboard.write(text)) ?? false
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

/** Ítems pendientes de publicar cuyo canal recomendado o elegido es Mercado Libre. */
export function recommendedMlItems(state: AppState): RoomItem[] {
  return state.snapshot.items.filter((item) => {
    if (state.decisions[item.id] === 'discarded') return false
    if (
      item.status === 'published' ||
      item.status === 'publishing' ||
      item.status === 'sold' ||
      item.status === 'delisted'
    ) {
      return false
    }
    const price = priceOf(item, state.evaluations)
    if (price <= 0) return false
    const decision = state.decisions[item.id]
    if (decision === 'sell_ml') return true
    if (decision === 'sell_direct') return false
    const rec =
      state.evalMeta[item.id]?.recommendedChannel ?? state.evaluations[item.id]?.recommendedChannel
    if (rec === 'mercadolibre') return true
    if (rec === 'fb_whatsapp') return false
    return comparisonFor(state, item).winner === 'ml'
  })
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

export { siteLabel }
