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
import type { BoundingBox, CountrySite, ItemSize } from '@vendetodo/shared'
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

function boxIoU(a: BoundingBox, b: BoundingBox): number {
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

interface RawBox {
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

class DetectionTracker {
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
        const x = clamp01(best.bbox.x * (1 - SMOOTH_ALPHA) + det.bbox.x * SMOOTH_ALPHA)
        const y = clamp01(best.bbox.y * (1 - SMOOTH_ALPHA) + det.bbox.y * SMOOTH_ALPHA)
        const w = Math.max(
          0.04,
          Math.min(1 - x, best.bbox.w * (1 - SMOOTH_ALPHA) + det.bbox.w * SMOOTH_ALPHA),
        )
        const h = Math.max(
          0.04,
          Math.min(1 - y, best.bbox.h * (1 - SMOOTH_ALPHA) + det.bbox.h * SMOOTH_ALPHA),
        )
        const score = best.score * (1 - SMOOTH_ALPHA) + det.score * SMOOTH_ALPHA
        nextTracks.push({
          ...best,
          score,
          lastSeenAt: now,
          bbox: {
            x: round2(x),
            y: round2(y),
            w: round2(w),
            h: round2(h),
            label: det.label.toLowerCase(),
            confidence: round2(score),
          },
        })
      } else {
        nextTracks.push({
          ...det,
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
    img: HTMLVideoElement,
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

export function isCameraSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  )
}

function isFrontCameraLabel(label: string): boolean {
  return /\b(front|user|facetime|integrated|webcam|hd camera|usb video|truevision)\b/i.test(label)
}

function mapCameraError(error: unknown): { status: CameraStatus; message: string } {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return {
        status: 'denied',
        message: 'Sin permiso para usar la cámara. Habilitala en el navegador o subí una foto.',
      }
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return {
        status: 'unavailable',
        message: 'No encontramos ninguna cámara conectada en este dispositivo.',
      }
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return {
        status: 'error',
        message: 'La cámara está en uso por otra aplicación. Cerrala y volvé a intentar.',
      }
    }
    if (error.name === 'SecurityError') {
      return {
        status: 'unavailable',
        message:
          'Este contenedor bloquea el acceso a cámara. Abrí VendeTodo en localhost o elegí una foto.',
      }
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
  const autoCallbackRef = useRef(onAutoCapture)
  autoCallbackRef.current = onAutoCapture

  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [detectorStatus, setDetectorStatus] = useState<DetectorStatus>('idle')
  const [detections, setDetections] = useState<LiveDetection[]>([])
  const [devices, setDevices] = useState<CameraDevice[]>([])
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
        'Este entorno no expone cámara en vivo. Abrí VendeTodo en localhost o elegí una foto.',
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
        const videoConstraints: MediaTrackConstraints = activeDeviceId
          ? {
              deviceId: { exact: activeDeviceId },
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
        const resolvedId = settings?.deviceId ?? activeDeviceId
        const facing = settings?.facingMode
        const trackLabel = videoTrack?.label ?? ''

        setMirrored(facing === 'user' || (!facing && isFrontCameraLabel(trackLabel)))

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
  }, [active, activeDeviceId, attempt, stopStream])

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
            const x = clamp01(px / vw)
            const y = clamp01(py / vh)
            const w = Math.max(0.04, Math.min(1 - x, pw / vw))
            const h = Math.max(0.04, Math.min(1 - y, ph / vh))
            // Ignora cajas diminutas o que tapan casi toda la pantalla (>92%).
            if (w * h < 0.008 || w * h > 0.92) continue
            rawBoxes.push({
              rawClass: pred.class,
              label: entry.label,
              score: pred.score,
              size: entry.size,
              fallbackPriceArs: entry.priceArs,
              bbox: {
                x: round2(x),
                y: round2(y),
                w: round2(w),
                h: round2(h),
                label: entry.label.toLowerCase(),
                confidence: round2(pred.score),
              },
            })
          }

          const tracked = trackerRef.current.update(rawBoxes, Date.now())
          detectionsRef.current = tracked
          setDetections(tracked)

          if (autoCapture && !autoFired) {
            const hasLocked = tracked.some((item) => item.locked)
            if (hasLocked) {
              steadySince = steadySince ?? now
              const progress = Math.min(1, (now - steadySince) / AUTO_CAPTURE_HOLD_MS)
              setSteadyProgress(progress)
              if (progress >= 1) {
                autoFired = true
                void capture().then((result) => {
                  if (result && !cancelled) autoCallbackRef.current?.(result)
                })
              }
            } else {
              steadySince = null
              setSteadyProgress(0)
            }
          } else if (!autoCapture && steadySince !== null) {
            steadySince = null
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
  }, [active, status, offlineRuntime, autoCapture, capture])

  const selectDevice = useCallback((deviceId: string) => {
    setActiveDeviceId(deviceId)
  }, [])

  const switchCamera = useCallback(() => {
    if (devices.length < 2) return
    const currentIndex = devices.findIndex((d) => d.deviceId === activeDeviceId)
    const next = devices[(currentIndex + 1) % devices.length]
    if (next) setActiveDeviceId(next.deviceId)
  }, [devices, activeDeviceId])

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
