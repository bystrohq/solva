/**
 * Motor de cámara en vivo + detección automática en tiempo real en el navegador.
 *
 * - Usa `navigator.mediaDevices.getUserMedia` (funciona en localhost y HTTPS).
 * - Carga `@tensorflow/tfjs` + `@tensorflow-models/coco-ssd` de forma lazy (sin WASM,
 *   compatible con los tipos de archivo permitidos por Deska).
 * - Suaviza las cajas con tracking por IoU + EMA para que los rectángulos se muevan
 *   de forma fluida sobre el video sin parpadear.
 * - Si el entorno no tiene red o bloquea la cámara (p. ej. modo carpeta de Deska),
 *   degrada limpiamente y permite sacar/subir foto con el selector del sistema.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { BoundingBox, CountrySite, ItemSize, RoomItem } from '@solva/shared'
import { clamp01, round2, uid } from './format'

export type CameraStatus =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'denied'
  | 'unavailable'
  | 'error'

export type DetectorStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface CameraDevice {
  deviceId: string
  label: string
  isFront: boolean
}

export interface LiveDetection {
  /** ID estable entre frames para transiciones suaves en la UI. */
  id: string
  /** Clase cruda de COCO-SSD (en inglés). */
  rawClass: string
  /** Nombre natural en español para mostrar en la etiqueta y crear el ítem. */
  label: string
  /** Confianza 0..1. */
  score: number
  /** Caja normalizada 0..1 en coordenadas nativas del video (sin espejar). */
  bbox: BoundingBox
  /** Tamaño estimado de envío para el comparador. */
  size: ItemSize
  /** Referencia de precio usado en ARS si se usa sin tasación web. */
  fallbackPriceArs: number
  /** True cuando el objeto se mantuvo estable en cámara >= 450 ms. */
  locked: boolean
}

export interface CameraCaptureResult {
  file: File
  dataUrl: string
  width: number
  height: number
  detections: LiveDetection[]
}

export interface ViewportRectPct {
  left: number
  top: number
  width: number
  height: number
}

interface CatalogEntry {
  label: string
  size: ItemSize
  priceArs: number
}

/** Clases de COCO-SSD vendibles, traducidas al español. `person` y animales se excluyen. */
const COCO_CATALOG: Record<string, CatalogEntry> = {
  chair: { label: 'Silla', size: 'large', priceArs: 85_000 },
  couch: { label: 'Sillón', size: 'large', priceArs: 320_000 },
  bed: { label: 'Cama', size: 'large', priceArs: 280_000 },
  'dining table': { label: 'Mesa', size: 'large', priceArs: 190_000 },
  bench: { label: 'Banco', size: 'large', priceArs: 95_000 },
  tv: { label: 'Monitor / TV', size: 'large', priceArs: 240_000 },
  laptop: { label: 'Notebook', size: 'medium', priceArs: 420_000 },
  keyboard: { label: 'Teclado', size: 'small', priceArs: 45_000 },
  mouse: { label: 'Mouse', size: 'small', priceArs: 25_000 },
  'cell phone': { label: 'Celular', size: 'small', priceArs: 260_000 },
  remote: { label: 'Control remoto', size: 'small', priceArs: 15_000 },
  bicycle: { label: 'Bicicleta', size: 'large', priceArs: 290_000 },
  skateboard: { label: 'Skate', size: 'medium', priceArs: 75_000 },
  surfboard: { label: 'Tabla de surf', size: 'large', priceArs: 210_000 },
  'tennis racket': { label: 'Raqueta de tenis', size: 'medium', priceArs: 95_000 },
  'baseball bat': { label: 'Bate', size: 'medium', priceArs: 40_000 },
  'sports ball': { label: 'Pelota', size: 'small', priceArs: 22_000 },
  skis: { label: 'Esquís', size: 'large', priceArs: 260_000 },
  snowboard: { label: 'Snowboard', size: 'large', priceArs: 290_000 },
  backpack: { label: 'Mochila', size: 'medium', priceArs: 55_000 },
  handbag: { label: 'Bolso / Cartera', size: 'small', priceArs: 60_000 },
  suitcase: { label: 'Valija', size: 'large', priceArs: 120_000 },
  umbrella: { label: 'Paraguas', size: 'small', priceArs: 18_000 },
  microwave: { label: 'Microondas', size: 'large', priceArs: 165_000 },
  oven: { label: 'Horno eléctrico', size: 'large', priceArs: 185_000 },
  toaster: { label: 'Tostadora', size: 'small', priceArs: 42_000 },
  refrigerator: { label: 'Heladera', size: 'large', priceArs: 520_000 },
  clock: { label: 'Reloj', size: 'small', priceArs: 38_000 },
  vase: { label: 'Florero', size: 'small', priceArs: 28_000 },
  'potted plant': { label: 'Maceta / Planta', size: 'medium', priceArs: 26_000 },
  book: { label: 'Libro', size: 'small', priceArs: 18_000 },
  bottle: { label: 'Botella / Termo', size: 'small', priceArs: 32_000 },
  cup: { label: 'Taza / Vaso térmico', size: 'small', priceArs: 24_000 },
  'wine glass': { label: 'Copa', size: 'small', priceArs: 18_000 },
  bowl: { label: 'Bowl', size: 'small', priceArs: 16_000 },
  scissors: { label: 'Tijera', size: 'small', priceArs: 12_000 },
  'teddy bear': { label: 'Peluche', size: 'small', priceArs: 22_000 },
  'hair drier': { label: 'Secador de pelo', size: 'small', priceArs: 48_000 },
}

const SITE_PRICE_FACTOR: Record<CountrySite, number> = {
  MLA: 1,
  MLM: 0.018,
  MLC: 0.85,
}

export function scaleFallbackPrice(priceArs: number, site: CountrySite): number {
  const scaled = priceArs * SITE_PRICE_FACTOR[site]
  if (site === 'MLM') return Math.max(100, Math.round(scaled / 10) * 10)
  return Math.max(5_000, Math.round(scaled / 1_000) * 1_000)
}

/**
 * Convierte una caja normalizada (0..1 del frame nativo del video) a porcentajes
 * dentro del contenedor visible, compensando `object-cover` o `object-contain` y
 * el modo espejo de cámara frontal.
 */
export function mapVideoBoxToViewport(
  bbox: BoundingBox,
  videoWidth: number,
  videoHeight: number,
  viewWidth: number,
  viewHeight: number,
  fit: 'cover' | 'contain' = 'cover',
  mirrored = false,
): ViewportRectPct {
  const xNorm = mirrored ? clamp01(1 - bbox.x - bbox.w) : bbox.x
  const yNorm = bbox.y

  if (videoWidth <= 0 || videoHeight <= 0 || viewWidth <= 0 || viewHeight <= 0) {
    return {
      left: xNorm * 100,
      top: yNorm * 100,
      width: bbox.w * 100,
      height: bbox.h * 100,
    }
  }

  const scale =
    fit === 'cover'
      ? Math.max(viewWidth / videoWidth, viewHeight / videoHeight)
      : Math.min(viewWidth / videoWidth, viewHeight / videoHeight)

  const renderedW = videoWidth * scale
  const renderedH = videoHeight * scale
  const offsetX = (viewWidth - renderedW) / 2
  const offsetY = (viewHeight - renderedH) / 2

  const pxLeft = offsetX + xNorm * renderedW
  const pxTop = offsetY + yNorm * renderedH
  const pxWidth = bbox.w * renderedW
  const pxHeight = bbox.h * renderedH

  const clampedLeft = Math.max(0, Math.min(viewWidth, pxLeft))
  const clampedTop = Math.max(0, Math.min(viewHeight, pxTop))
  const clampedRight = Math.max(clampedLeft, Math.min(viewWidth, pxLeft + pxWidth))
  const clampedBottom = Math.max(clampedTop, Math.min(viewHeight, pxTop + pxHeight))

  return {
    left: (clampedLeft / viewWidth) * 100,
    top: (clampedTop / viewHeight) * 100,
    width: ((clampedRight - clampedLeft) / viewWidth) * 100,
    height: ((clampedBottom - clampedTop) / viewHeight) * 100,
  }
}

export function boxIoU(a: BoundingBox, b: BoundingBox): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  const interW = Math.max(0, x2 - x1)
  const interH = Math.max(0, y2 - y1)
  const inter = interW * interH
  if (inter <= 0) return 0
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 0
}

/**
 * Redondea a 2 decimales garantizando que `x + w <= 1` y `y + h <= 1`
 * incluso en bordes donde `round2(x) + round2(w)` podría superar `1`.
 */
function clampBoxBounds(
  rawX: number,
  rawY: number,
  rawW: number,
  rawH: number,
): { x: number; y: number; w: number; h: number } {
  const x = round2(Math.min(0.96, clamp01(rawX)))
  const y = round2(Math.min(0.96, clamp01(rawY)))
  const maxW = Math.floor(Math.max(0, 1 - x) * 100 + 1e-9) / 100
  const maxH = Math.floor(Math.max(0, 1 - y) * 100 + 1e-9) / 100
  let w = Math.min(maxW, Math.max(0.04, round2(Math.min(1 - x, rawW))))
  let h = Math.min(maxH, Math.max(0.04, round2(Math.min(1 - y, rawH))))
  if (x + w > 1) w = Math.floor((1 - x) * 100) / 100
  if (y + h > 1) h = Math.floor((1 - y) * 100) / 100
  return { x, y, w, h }
}

export interface RawBox {
  rawClass: string
  label: string
  score: number
  bbox: BoundingBox
  size: ItemSize
  fallbackPriceArs: number
}

interface ActiveTrack extends RawBox {
  id: string
  firstSeenAt: number
  lastSeenAt: number
}

const SMOOTH_ALPHA = 0.36
const GRACE_MS = 450
const LOCK_MS = 450
const MAX_VISIBLE_DETECTIONS = 4

export class DetectionTracker {
  private tracks: ActiveTrack[] = []

  reset() {
    this.tracks = []
  }

  update(incoming: RawBox[], now: number): LiveDetection[] {
    const usedTrackIds = new Set<string>()
    const nextTracks: ActiveTrack[] = []

    for (const det of incoming) {
      let best: ActiveTrack | null = null
      let bestIoU = 0.22
      for (const track of this.tracks) {
        if (usedTrackIds.has(track.id) || track.rawClass !== det.rawClass) continue
        const iou = boxIoU(track.bbox, det.bbox)
        if (iou > bestIoU) {
          bestIoU = iou
          best = track
        }
      }

      if (best) {
        usedTrackIds.add(best.id)
        const bounds = clampBoxBounds(
          best.bbox.x * (1 - SMOOTH_ALPHA) + det.bbox.x * SMOOTH_ALPHA,
          best.bbox.y * (1 - SMOOTH_ALPHA) + det.bbox.y * SMOOTH_ALPHA,
          best.bbox.w * (1 - SMOOTH_ALPHA) + det.bbox.w * SMOOTH_ALPHA,
          best.bbox.h * (1 - SMOOTH_ALPHA) + det.bbox.h * SMOOTH_ALPHA,
        )
        const score = best.score * (1 - SMOOTH_ALPHA) + det.score * SMOOTH_ALPHA
        nextTracks.push({
          ...best,
          score,
          lastSeenAt: now,
          bbox: {
            ...bounds,
            label: det.label.toLowerCase(),
            confidence: round2(score),
          },
        })
      } else {
        const bounds = clampBoxBounds(det.bbox.x, det.bbox.y, det.bbox.w, det.bbox.h)
        nextTracks.push({
          ...det,
          bbox: {
            ...det.bbox,
            ...bounds,
          },
          id: uid('trk'),
          firstSeenAt: now,
          lastSeenAt: now,
        })
      }
    }

    // Mantiene brevemente tracks recientes para evitar parpadeos de un frame.
    for (const track of this.tracks) {
      if (usedTrackIds.has(track.id)) continue
      if (now - track.lastSeenAt <= GRACE_MS) {
        nextTracks.push(track)
      }
    }

    this.tracks = nextTracks
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_VISIBLE_DETECTIONS)

    return this.tracks.map((track) => ({
      id: track.id,
      rawClass: track.rawClass,
      label: track.label,
      score: round2(track.score),
      bbox: track.bbox,
      size: track.size,
      fallbackPriceArs: track.fallbackPriceArs,
      locked: now - track.firstSeenAt >= LOCK_MS,
    }))
  }
}

interface CocoDetectorLike {
  detect(
    img: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    maxNumBoxes?: number,
    minScore?: number,
  ): Promise<Array<{ bbox: [number, number, number, number]; class: string; score: number }>>
}

let cachedModelPromise: Promise<CocoDetectorLike> | null = null

async function loadCocoModel(): Promise<CocoDetectorLike> {
  if (!cachedModelPromise) {
    cachedModelPromise = (async () => {
      const [tf, cocoSsd] = await Promise.all([
        import('@tensorflow/tfjs'),
        import('@tensorflow-models/coco-ssd'),
      ])
      try {
        await tf.ready()
      } catch {
        /* fallback automático a CPU si WebGL no está disponible */
      }
      return cocoSsd.load({ base: 'lite_mobilenet_v2' })
    })().catch((error) => {
      cachedModelPromise = null
      throw error
    })
  }
  return cachedModelPromise
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image_load_failed'))
    img.src = dataUrl
  })
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * Corre COCO-SSD en el navegador sobre una foto subida (`dataUrl`) para devolver
 * objetos reales con sus cajas normalizadas. Devuelve `null` ante error o timeout.
 */
export async function detectObjectsInImage(
  dataUrl: string,
  options: {
    site: CountrySite
    roomId: string
    maxItems?: number
    minScore?: number
    timeoutMs?: number
  },
): Promise<{ items: RoomItem[]; sizes: Record<string, ItemSize> } | null> {
  if (typeof Image === 'undefined') return null
  const timeoutMs = options.timeoutMs ?? 12_000
  const minScore = options.minScore ?? 0.35
  const maxItems = options.maxItems ?? 6

  try {
    const img = await withTimeout(loadImageElement(dataUrl), timeoutMs)
    const iw = img.naturalWidth || img.width
    const ih = img.naturalHeight || img.height
    if (iw <= 0 || ih <= 0) return null

    const model = await withTimeout(loadCocoModel(), timeoutMs)
    const predictions = await withTimeout(model.detect(img, 10, minScore), timeoutMs)

    const candidates: Array<{
      rawClass: string
      entry: CatalogEntry
      score: number
      bbox: BoundingBox
    }> = []

    for (const pred of predictions) {
      const entry = COCO_CATALOG[pred.class]
      if (!entry) continue
      const [px, py, pw, ph] = pred.bbox
      const bounds = clampBoxBounds(px / iw, py / ih, pw / iw, ph / ih)
      const area = bounds.w * bounds.h
      if (area < 0.006 || area > 0.94) continue
      candidates.push({
        rawClass: pred.class,
        entry,
        score: pred.score,
        bbox: {
          ...bounds,
          label: entry.label.toLowerCase(),
          confidence: round2(pred.score),
        },
      })
    }

    candidates.sort((a, b) => b.score - a.score)

    const kept: typeof candidates = []
    for (const candidate of candidates) {
      const duplicate = kept.some(
        (existing) =>
          existing.rawClass === candidate.rawClass && boxIoU(existing.bbox, candidate.bbox) > 0.55,
      )
      if (duplicate) continue
      kept.push(candidate)
      if (kept.length >= maxItems) break
    }

    const now = new Date().toISOString()
    const sizes: Record<string, ItemSize> = {}
    const items: RoomItem[] = kept.map((det) => {
      const id = uid('itm')
      sizes[id] = det.entry.size
      return {
        id,
        roomId: options.roomId,
        name: det.entry.label,
        condition: 'used',
        quantity: 1,
        status: 'draft',
        price: scaleFallbackPrice(det.entry.priceArs, options.site),
        bbox: det.bbox,
        createdAt: now,
        updatedAt: now,
      }
    })

    return { items, sizes }
  } catch {
    return null
  }
}

export function isCameraSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  )
}

function isFrontCameraLabel(label: string): boolean {
  return /\b(front|user|facetime|integrated)\b/i.test(label)
}

export function mapCameraError(error: unknown): { status: CameraStatus; message: string } {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      status: 'denied',
      message: 'Sin permiso para usar la cámara. Habilitala en el navegador o subí una foto.',
    }
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      status: 'unavailable',
      message: 'No encontramos ninguna cámara conectada en este dispositivo.',
    }
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      status: 'error',
      message:
        'La cámara elegida ya no está disponible o no soporta esta resolución. Probá con otra cámara o reintentá.',
    }
  }
  if (name === 'AbortError') {
    return {
      status: 'error',
      message: 'Se interrumpió el inicio de la cámara. Volvé a intentar.',
    }
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      status: 'error',
      message: 'La cámara está en uso por otra aplicación. Cerrala y volvé a intentar.',
    }
  }
  if (name === 'SecurityError') {
    return {
      status: 'unavailable',
      message:
        'Este entorno bloquea la cámara en vivo. Elegí una foto desde tus archivos.',
    }
  }
  return {
    status: 'error',
    message:
      error instanceof Error
        ? error.message
        : 'No pudimos iniciar la cámara. Podés elegir o sacar una foto desde archivos.',
  }
}

export interface UseLiveCameraOptions {
  /** Activa el stream y la detección mientras el visor de cámara esté abierto. */
  active: boolean
  /** En modo carpeta de Deska no hay red para bajar los pesos de COCO-SSD. */
  offlineRuntime?: boolean
  /** Si está activo, captura automáticamente al mantener objetos estables 1,6 s. */
  autoCapture?: boolean
  /** Callback cuando `autoCapture` completa el tiempo de estabilidad. */
  onAutoCapture?: (capture: CameraCaptureResult) => void
}

export interface LiveCameraController {
  videoRef: RefObject<HTMLVideoElement | null>
  status: CameraStatus
  error: string | null
  detectorStatus: DetectorStatus
  detections: LiveDetection[]
  devices: CameraDevice[]
  activeDeviceId: string | null
  mirrored: boolean
  videoSize: { width: number; height: number }
  steadyProgress: number
  setMirrored: (next: boolean) => void
  selectDevice: (deviceId: string) => void
  switchCamera: () => void
  retry: () => void
  capture: () => Promise<CameraCaptureResult | null>
}

const DETECT_INTERVAL_MS = 130
const MIN_SCORE = 0.42
const AUTO_CAPTURE_HOLD_MS = 1_600

export function useLiveCamera(options: UseLiveCameraOptions): LiveCameraController {
  const { active, offlineRuntime = false, autoCapture = false, onAutoCapture } = options
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const trackerRef = useRef(new DetectionTracker())
  const detectionsRef = useRef<LiveDetection[]>([])
  const autoCaptureRef = useRef(autoCapture)
  autoCaptureRef.current = autoCapture
  const autoCallbackRef = useRef(onAutoCapture)
  autoCallbackRef.current = onAutoCapture

  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [detectorStatus, setDetectorStatus] = useState<DetectorStatus>('idle')
  const [detections, setDetections] = useState<LiveDetection[]>([])
  const [devices, setDevices] = useState<CameraDevice[]>([])
  const [requestedDeviceId, setRequestedDeviceId] = useState<string | null>(null)
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null)
  const [mirrored, setMirrored] = useState(false)
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 })
  const [steadyProgress, setSteadyProgress] = useState(0)
  const [attempt, setAttempt] = useState(0)

  const stopStream = useCallback(() => {
    const stream = streamRef.current
    if (stream) {
      for (const track of stream.getTracks()) track.stop()
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  // --- Inicio y corte limpio de la cámara ---------------------------------
  useEffect(() => {
    if (!active) {
      stopStream()
      trackerRef.current.reset()
      detectionsRef.current = []
      setDetections([])
      setSteadyProgress(0)
      setStatus('idle')
      setError(null)
      return
    }

    if (!isCameraSupported()) {
      setStatus('unavailable')
      setError(
        'Este entorno bloquea la cámara en vivo. Elegí una foto desde tus archivos.',
      )
      return
    }

    let cancelled = false
    setStatus('starting')
    setError(null)
    trackerRef.current.reset()
    setDetections([])
    setSteadyProgress(0)

    const start = async () => {
      try {
        const videoConstraints: MediaTrackConstraints = requestedDeviceId
          ? {
              deviceId: { exact: requestedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        })

        if (cancelled) {
          for (const track of stream.getTracks()) track.stop()
          return
        }

        streamRef.current = stream
        const videoTrack = stream.getVideoTracks()[0]
        const settings = videoTrack?.getSettings?.()
        const resolvedId = settings?.deviceId ?? requestedDeviceId
        const facing = settings?.facingMode
        const trackLabel = videoTrack?.label ?? ''

        setMirrored(facing === 'user' || (!facing && isFrontCameraLabel(trackLabel)))
        if (resolvedId) setActiveDeviceId(resolvedId)

        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => {})
          if (!cancelled) {
            setVideoSize({
              width: video.videoWidth || settings?.width || 1280,
              height: video.videoHeight || settings?.height || 720,
            })
          }
        }

        try {
          const all = await navigator.mediaDevices.enumerateDevices()
          if (!cancelled) {
            const cams = all
              .filter((device) => device.kind === 'videoinput')
              .map((device, index) => ({
                deviceId: device.deviceId,
                label: device.label || `Cámara ${index + 1}`,
                isFront: isFrontCameraLabel(device.label),
              }))
            setDevices(cams)
            if (resolvedId) setActiveDeviceId(resolvedId)
          }
        } catch {
          /* enumerateDevices puede estar restringido */
        }

        if (!cancelled) setStatus('ready')
      } catch (err) {
        if (cancelled) return
        const errName = err instanceof DOMException || err instanceof Error ? err.name : ''
        if (
          requestedDeviceId !== null &&
          (errName === 'OverconstrainedError' ||
            errName === 'ConstraintNotSatisfiedError' ||
            errName === 'NotFoundError' ||
            errName === 'DevicesNotFoundError')
        ) {
          // El dispositivo guardado ya no existe o no soporta las constraints:
          // limpiamos la selección para reintentar una vez con constraints por defecto.
          setActiveDeviceId(null)
          setRequestedDeviceId(null)
          return
        }
        const mapped = mapCameraError(err)
        setStatus(mapped.status)
        setError(mapped.message)
      }
    }

    void start()
    return () => {
      cancelled = true
      stopStream()
    }
  }, [active, requestedDeviceId, attempt, stopStream])

  useEffect(() => {
    if (!autoCapture) setSteadyProgress(0)
  }, [autoCapture])

  // Actualiza dimensiones cuando el video termina de cargar metadata.
  useEffect(() => {
    const video = videoRef.current
    if (!active || !video) return
    const syncSize = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoSize({ width: video.videoWidth, height: video.videoHeight })
      }
    }
    video.addEventListener('loadedmetadata', syncSize)
    video.addEventListener('resize', syncSize)
    return () => {
      video.removeEventListener('loadedmetadata', syncSize)
      video.removeEventListener('resize', syncSize)
    }
  }, [active, status])

  // --- Captura del frame actual en alta resolución ------------------------
  const capture = useCallback(async (): Promise<CameraCaptureResult | null> => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return null
    }
    const width = video.videoWidth
    const height = video.videoHeight
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, width, height)

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((value) => resolve(value), 'image/jpeg', 0.9),
    )
    if (!blob) return null
    const file = new File([blob], `camara-${Date.now()}.jpg`, { type: 'image/jpeg' })
    return {
      file,
      dataUrl,
      width,
      height,
      detections: detectionsRef.current,
    }
  }, [])

  // --- Bucle de detección automática sobre el stream en vivo --------------
  useEffect(() => {
    if (!active || status !== 'ready') return
    if (offlineRuntime) {
      setDetectorStatus('unavailable')
      return
    }

    let cancelled = false
    let rafId = 0
    let inFlight = false
    let lastRun = 0
    let steadySince: number | null = null
    let autoFired = false
    let model: CocoDetectorLike | null = null

    setDetectorStatus('loading')

    const tick = (now: number) => {
      if (cancelled) return
      rafId = requestAnimationFrame(tick)

      if (document.hidden || inFlight || !model || now - lastRun < DETECT_INTERVAL_MS) {
        return
      }
      const video = videoRef.current
      if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
        return
      }

      inFlight = true
      lastRun = now
      const vw = video.videoWidth
      const vh = video.videoHeight

      void model
        .detect(video, 8, MIN_SCORE)
        .then((predictions) => {
          if (cancelled) return
          const rawBoxes: RawBox[] = []
          for (const pred of predictions) {
            const entry = COCO_CATALOG[pred.class]
            if (!entry) continue
            const [px, py, pw, ph] = pred.bbox
            const bounds = clampBoxBounds(px / vw, py / vh, pw / vw, ph / vh)
            // Ignora cajas diminutas o que tapan casi toda la pantalla (>92%).
            if (bounds.w * bounds.h < 0.008 || bounds.w * bounds.h > 0.92) continue
            rawBoxes.push({
              rawClass: pred.class,
              label: entry.label,
              score: pred.score,
              size: entry.size,
              fallbackPriceArs: entry.priceArs,
              bbox: {
                ...bounds,
                label: entry.label.toLowerCase(),
                confidence: round2(pred.score),
              },
            })
          }

          const tracked = trackerRef.current.update(rawBoxes, Date.now())
          detectionsRef.current = tracked
          setDetections(tracked)

          const autoEnabled = autoCaptureRef.current
          if (autoEnabled && !autoFired) {
            const hasLocked = tracked.some((item) => item.locked)
            if (hasLocked) {
              steadySince = steadySince ?? now
              const progress = Math.min(1, (now - steadySince) / AUTO_CAPTURE_HOLD_MS)
              setSteadyProgress(progress)
              if (progress >= 1) {
                autoFired = true
                void capture()
                  .then((result) => {
                    if (cancelled) return
                    if (result) {
                      autoCallbackRef.current?.(result)
                    } else {
                      autoFired = false
                      steadySince = null
                      setSteadyProgress(0)
                    }
                  })
                  .catch(() => {
                    if (cancelled) return
                    autoFired = false
                    steadySince = null
                    setSteadyProgress(0)
                  })
              }
            } else {
              steadySince = null
              setSteadyProgress(0)
            }
          } else if (!autoEnabled && (steadySince !== null || autoFired)) {
            steadySince = null
            autoFired = false
            setSteadyProgress(0)
          }
        })
        .catch(() => {
          /* ignorar fallo de un frame puntual */
        })
        .finally(() => {
          inFlight = false
        })
    }

    void loadCocoModel()
      .then((loaded) => {
        if (cancelled) return
        model = loaded
        setDetectorStatus('ready')
        rafId = requestAnimationFrame(tick)
      })
      .catch(() => {
        if (!cancelled) setDetectorStatus('unavailable')
      })

    return () => {
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [active, status, offlineRuntime, capture])

  const selectDevice = useCallback((deviceId: string) => {
    setRequestedDeviceId(deviceId)
  }, [])

  const switchCamera = useCallback(() => {
    if (devices.length < 2) return
    const currentId = activeDeviceId ?? requestedDeviceId
    const currentIndex = devices.findIndex((d) => d.deviceId === currentId)
    const next = devices[(currentIndex + 1) % devices.length]
    if (next) setRequestedDeviceId(next.deviceId)
  }, [devices, activeDeviceId, requestedDeviceId])

  const retry = useCallback(() => {
    setAttempt((value) => value + 1)
  }, [])

  return {
    videoRef,
    status,
    error,
    detectorStatus,
    detections,
    devices,
    activeDeviceId,
    mirrored,
    videoSize,
    steadyProgress,
    setMirrored,
    selectDevice,
    switchCamera,
    retry,
    capture,
  }
}
