/**
 * Modelo de UI del panel. Todo lo que React necesita para dibujar, en un solo
 * lugar. El contrato (`@solva/shared`) manda sobre los datos; este archivo
 * sólo agrega lo que vive en el panel y no viaja al servidor: foto elegida,
 * decisiones de venta, tamaño de embalaje, enlaces de publicación y actividad.
 */
import type {
  BoundingBox,
  BuyerQuestion,
  CountrySite,
  Currency,
  EvaluationResult,
  ItemSize,
  NegotiationTone,
  PanelEvaluationView,
  PanelSnapshot,
  PriceComp,
  RecommendedChannel,
  RoomItem,
} from '@solva/shared'
import type { CameraCaptureResult } from './camera'

export type Tab = 'room' | 'sales' | 'inbox'
export type DataMode = 'mock' | 'live'
export type Runtime = 'booting' | 'browser' | 'local'
export type Connection = 'connecting' | 'live' | 'offline'
export type SalesGoal = 'money' | 'speed'

/** Decisión de la persona sobre cada objeto detectado. */
export type Decision = 'pending' | 'sell_ml' | 'sell_direct' | 'discarded'

/**
 * Etapa visible del ciclo de venta. El contrato tiene `ItemStatus`; esta etapa
 * agrega lo derivado (preguntas, negociación) y la decisión local. No se
 * persiste en el servidor ni se declara en `panel.json`.
 */
export type Stage =
  | 'detectado'
  | 'tasado'
  | 'decidido'
  | 'publicado'
  | 'pregunta'
  | 'negociando'
  | 'vendido'
  | 'despublicado'
  | 'pausado'
  | 'error'
  | 'descartado'

export interface PhotoState {
  /** Data URL de la foto subida, o la ruta de la ilustración de ejemplo. */
  src: string
  name: string
  width: number
  height: number
  /** `demo` = ilustración incluida en el panel, no una foto real. */
  source: 'upload' | 'demo'
  addedAt: string
}

export interface ListingLink {
  url: string
  publishedAt: string
}

export interface ActivityEvent {
  id: string
  at: string
  kind:
    | 'scan'
    | 'evaluate'
    | 'publish'
    | 'question'
    | 'answer'
    | 'sold'
    | 'delist'
    | 'system'
    | 'error'
  text: string
  itemId?: string
  /** Texto secundario, por ejemplo el importe o el canal. */
  detail?: string
}

export interface Settings {
  /** `auto` sigue el tema de Deska. */
  theme: 'auto' | 'light' | 'dark'
  /** Qué prioriza la recomendación del comparador. */
  goal: SalesGoal
  /** Piloto automático: responde sin aprobación si el texto pasa el anti-ban. */
  autoPilot: boolean
  /** Regateo esperado en mano a mano, en % del precio. */
  directHagglePct: number
  /** Estimación de embalaje/viaje para envíos de ML, por sitio. */
  packingBySite: Record<CountrySite, number>
  /** Usar la IA stateless del API cloud cuando no hay server local. */
  cloudAi: boolean
}

export interface Toast {
  id: string
  kind: 'ok' | 'bad' | 'info'
  text: string
}

export type PipelineStepId = 'vision' | 'comps' | 'channels' | 'ready'
export type PipelineStepState = 'pending' | 'active' | 'done' | 'error'

export interface AgentPipelineState {
  runId: string
  active: boolean
  total: number
  completed: number
  failed: number
  steps: Record<PipelineStepId, PipelineStepState>
}

export interface EvaluationMeta {
  source: EvaluationResult['source']
  comps: PriceComp[]
  mlFeesConfirmed: boolean
  recommendedChannel?: RecommendedChannel
  rationale?: string
}

export interface AppState {
  ready: boolean
  runtime: Runtime
  mode: DataMode
  tab: Tab
  connection: Connection
  snapshot: PanelSnapshot
  /** Tasaciones por ítem: la del snapshot sólo cubre el activo. */
  evaluations: Record<string, PanelEvaluationView>
  /** Metadatos de tasación (comparables, fuente, confirmación ML) no incluidos en PanelEvaluationView. */
  evalMeta: Record<string, EvaluationMeta>
  /** Progreso en vivo del pipeline agéntico post-escaneo (no se persiste). */
  pipeline: AgentPipelineState | null
  photo: PhotoState | null
  /**
   * Ítems que salieron de la foto actual. Sólo estos se dibujan sobre la imagen:
   * un objeto de una foto anterior (o una publicación que sigue viva) no tiene
   * por qué aparecer recuadrado en una foto nueva.
   */
  photoItemIds: string[]
  decisions: Record<string, Decision>
  sizes: Record<string, ItemSize>
  listings: Record<string, ListingLink>
  activity: ActivityEvent[]
  settings: Settings
  /** Clave de la operación en vuelo (`scan`, `evaluate:itm-x`, ...). */
  busy: string[]
  toast: Toast | null
  /** Último aviso del servidor (endpoint pendiente, sin conexión, ...). */
  serverNote: string | null
  kitItemId: string | null
  cameraOpen: boolean
  /** Foto demo cargada sin subir archivo (para ensayar sin material). */
  lastSyncAt: string | null
}

export interface PanelCommands {
  setTab(tab: Tab): void
  setMode(mode: DataMode): Promise<void>
  setSettings(patch: Partial<Settings>): void
  setSite(site: CountrySite): Promise<void>
  toast(kind: Toast['kind'], text: string): void
  uploadPhoto(file: File): Promise<void>
  captureFromCamera(capture: CameraCaptureResult): Promise<void>
  openCamera(): void
  closeCamera(): void
  loadDemoPhoto(): Promise<void>
  clearPhoto(): void
  rescan(): Promise<void>
  selectItem(itemId: string | null): void
  updateItem(
    itemId: string,
    patch: Partial<Pick<RoomItem, 'name' | 'condition' | 'price' | 'brand' | 'notes'>>,
  ): void
  moveBox(itemId: string, bbox: BoundingBox): void
  addItem(): void
  removeItem(itemId: string): void
  decide(itemId: string, decision: Decision): void
  setSize(itemId: string, size: ItemSize): void
  evaluate(itemId: string, options?: { silent?: boolean; signal?: AbortSignal }): Promise<void>
  dismissPipeline(): void
  publish(itemId: string): Promise<void>
  publishRecommended(): Promise<void>
  delist(
    itemId: string,
    reason: 'pause' | 'sold_elsewhere' | 'sold' | 'error',
  ): Promise<void>
  markSold(itemId: string): Promise<void>
  connectMl(): Promise<void>
  simulateQuestion(itemId?: string): Promise<void>
  generateDraft(questionId: string): Promise<string>
  sendReply(questionId: string, text: string): Promise<boolean>
  approveDraft(questionId: string): Promise<boolean>
  openKit(itemId: string): void
  closeKit(): void
  copy(text: string, label?: string): Promise<void>
  setTone(tone: NegotiationTone): void
  updatePolicy(patch: {
    floorPrice?: number
    targetPrice?: number
    maxAutoDiscountPct?: number
    tone?: NegotiationTone
    autoReply?: boolean
  }): Promise<boolean>
}

export interface Store {
  state: AppState
  commands: PanelCommands
}

/** Precio de referencia de un ítem, con o sin tasación aplicada. */
export function priceOf(item: RoomItem, evaluations: Record<string, PanelEvaluationView>): number {
  return evaluations[item.id]?.suggestedPrice ?? item.price ?? 0
}

export function currencyOf(snapshot: PanelSnapshot): Currency {
  return snapshot.evaluation?.currency ?? 'ARS'
}

/** Objetos que salieron de la foto actual: son los únicos del cuarto. */
export function photoItems(state: AppState): RoomItem[] {
  // Sin foto (modo "ver objetos sin foto") se muestran todos.
  if (!state.photo) return state.snapshot.items
  // Con foto manda la lista de esa foto. Mientras la IA todavía no devolvió nada,
  // está vacía: los objetos de la foto anterior ya no pertenecen a esta imagen.
  return state.snapshot.items.filter((item) => state.photoItemIds.includes(item.id))
}

export function activeItem(state: AppState): RoomItem | null {
  const items = photoItems(state)
  if (!state.snapshot.activeItemId) return items[0] ?? null
  return (
    items.find((item) => item.id === state.snapshot.activeItemId) ??
    items[0] ??
    null
  )
}

export function questionsFor(state: AppState, itemId: string): BuyerQuestion[] {
  return state.snapshot.questions.filter((question) => question.itemId === itemId)
}
