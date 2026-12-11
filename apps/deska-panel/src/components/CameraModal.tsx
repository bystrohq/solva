import {
  AlertCircle,
  Camera,
  FlipHorizontal2,
  ImageUp,
  Loader2,
  RefreshCw,
  Sparkles,
  SwitchCamera,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { mapVideoBoxToViewport, useLiveCamera } from '../lib/camera'
import { useStore } from '../lib/store'
import { Button, cx } from './ui'

/**
 * Visor de cámara en vivo con detección automática de objetos y rectángulos
 * redondeados sobre el video. Al capturar envía el frame real + cajas al store.
 */
export default function CameraModal() {
  const { state, commands } = useStore()
  const open = state.cameraOpen
  const [autoCapture, setAutoCapture] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const fallbackInputRef = useRef<HTMLInputElement>(null)
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 })

  const camera = useLiveCamera({
    active: open,
    offlineRuntime: state.runtime === 'deska',
    autoCapture,
    onAutoCapture: (result) => {
      void commands.captureFromCamera(result)
    },
  })

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') commands.closeCamera()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, commands])

  useEffect(() => {
    const node = stageRef.current
    if (!open || !node) return
    const sync = () => {
      const rect = node.getBoundingClientRect()
      setViewSize({ width: rect.width, height: rect.height })
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(node)
    return () => observer.disconnect()
  }, [open])

  if (!open) return null

  const handleCapture = async () => {
    if (capturing || camera.status !== 'ready') return
    setCapturing(true)
    try {
      const result = await camera.capture()
      if (result) await commands.captureFromCamera(result)
    } finally {
      setCapturing(false)
    }
  }

  const detectedCount = camera.detections.length

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cámara en vivo"
      className="fade fixed inset-0 z-[150] flex items-center justify-center bg-black/75 p-2 backdrop-blur-md sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) commands.closeCamera()
      }}
    >
      <div className="pop relative flex h-full max-h-[600px] w-full max-w-[780px] flex-col overflow-hidden rounded-[26px] bg-[#0d0e11] text-white shadow-2xl">
        {/* Barra superior flotante */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/65 to-transparent p-3">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-black/50 px-3 py-1.5 text-[13px] font-medium backdrop-blur-md">
            <span
              className={cx(
                'size-2 rounded-full',
                camera.detectorStatus === 'ready'
                  ? 'live-dot bg-good'
                  : camera.detectorStatus === 'loading'
                    ? 'animate-pulse bg-accent'
                    : 'bg-white/40',
              )}
            />
            {camera.detectorStatus === 'ready'
              ? detectedCount > 0
                ? `${detectedCount} ${detectedCount === 1 ? 'objeto' : 'objetos'}`
                : 'Apuntá a un objeto'
              : camera.detectorStatus === 'loading'
                ? 'Cargando detector…'
                : 'Captura manual'}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            {camera.status === 'ready' ? (
              <>
                <button
                  type="button"
                  onClick={() => setAutoCapture((value) => !value)}
                  aria-pressed={autoCapture}
                  title="Captura automáticamente cuando detecta un objeto estable"
                  className={cx(
                    'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium backdrop-blur-md transition-colors',
                    autoCapture
                      ? 'bg-accent text-accent-ink'
                      : 'bg-black/50 text-white hover:bg-white/20',
                  )}
                >
                  <Sparkles className="size-4" />
                  Auto
                </button>
                <button
                  type="button"
                  onClick={() => camera.setMirrored(!camera.mirrored)}
                  aria-label="Espejar video"
                  title="Espejar video"
                  className="grid size-9 place-items-center rounded-full bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  <FlipHorizontal2 className="size-4" />
                </button>
                {camera.devices.length > 1 ? (
                  <button
                    type="button"
                    onClick={camera.switchCamera}
                    aria-label="Cambiar cámara"
                    title="Cambiar cámara"
                    className="grid size-9 place-items-center rounded-full bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/20"
                  >
                    <SwitchCamera className="size-4" />
                  </button>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              onClick={commands.closeCamera}
              aria-label="Cerrar cámara"
              title="Cerrar cámara (Esc)"
              className="grid size-9 place-items-center rounded-full bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/20"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Escenario del video + rectángulos en vivo */}
        <div ref={stageRef} className="relative flex-1 overflow-hidden bg-black">
          <video
            ref={camera.videoRef}
            autoPlay
            playsInline
            muted
            className={cx(
              'size-full object-cover transition-opacity duration-200',
              camera.mirrored && '-scale-x-100',
              camera.status === 'ready' ? 'opacity-100' : 'opacity-0',
            )}
          />

          {/* Overlay de cajas detectadas en tiempo real */}
          {camera.status === 'ready' ? (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              {camera.detections.map((det) => {
                const rect = mapVideoBoxToViewport(
                  det.bbox,
                  camera.videoSize.width,
                  camera.videoSize.height,
                  viewSize.width,
                  viewSize.height,
                  'cover',
                  camera.mirrored,
                )
                return (
                  <div
                    key={det.id}
                    style={{
                      left: `${rect.left}%`,
                      top: `${rect.top}%`,
                      width: `${rect.width}%`,
                      height: `${rect.height}%`,
                    }}
                    className={cx(
                      'absolute rounded-[20px] border-2 transition-[left,top,width,height,border-color,background-color] duration-150 ease-out',
                      det.locked
                        ? 'border-accent bg-accent/10 shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_12px_32px_rgba(0,0,0,0.28)]'
                        : 'border-white/80 bg-white/5 shadow-[0_8px_24px_rgba(0,0,0,0.22)]',
                    )}
                  >
                    <span
                      className={cx(
                        'absolute -top-3.5 left-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold shadow-sm backdrop-blur-md',
                        det.locked
                          ? 'bg-accent text-accent-ink'
                          : 'bg-black/70 text-white',
                      )}
                    >
                      <span>{det.label}</span>
                      <span className="opacity-70">{Math.round(det.score * 100)}%</span>
                    </span>
                  </div>
                )
              })}
            </div>
          ) : null}

          {/* Estados de carga o fallback */}
          {camera.status === 'starting' ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 className="size-7 animate-spin text-accent" />
              <p className="text-[15px] font-medium">Abriendo cámara…</p>
            </div>
          ) : null}

          {camera.status === 'denied' ||
          camera.status === 'unavailable' ||
          camera.status === 'error' ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="grid size-12 place-items-center rounded-full bg-white/10 text-accent">
                <AlertCircle className="size-6" />
              </span>
              <p className="max-w-sm text-[15px] font-semibold">No pudimos abrir la cámara</p>
              <p className="max-w-sm text-[13px] text-white/70">{camera.error}</p>
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={() => fallbackInputRef.current?.click()}>
                  <ImageUp className="size-4" /> Sacar o elegir foto
                </Button>
                <Button variant="secondary" onClick={camera.retry}>
                  <RefreshCw className="size-4" /> Reintentar
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Barra inferior de disparo */}
        {camera.status === 'ready' ? (
          <div className="flex shrink-0 items-center justify-between gap-3 bg-[#0d0e11] px-4 py-3">
            <button
              type="button"
              onClick={() => fallbackInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-white/10 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-white/20"
            >
              <ImageUp className="size-4" /> Archivo
            </button>

            <button
              type="button"
              onClick={() => void handleCapture()}
              disabled={capturing}
              aria-label="Sacar foto"
              className="relative grid size-14 place-items-center rounded-full bg-white text-[#0d0e11] shadow-lg transition-transform duration-150 hover:scale-105 active:scale-95 disabled:opacity-50"
            >
              {autoCapture && camera.steadyProgress > 0 ? (
                <svg
                  className="pointer-events-none absolute -inset-1.5 size-[68px] -rotate-90"
                  viewBox="0 0 68 68"
                >
                  <circle
                    cx="34"
                    cy="34"
                    r="31"
                    fill="none"
                    stroke="var(--vt-accent)"
                    strokeWidth="3"
                    strokeDasharray={2 * Math.PI * 31}
                    strokeDashoffset={2 * Math.PI * 31 * (1 - camera.steadyProgress)}
                    strokeLinecap="round"
                  />
                </svg>
              ) : null}
              {capturing ? (
                <Loader2 className="size-6 animate-spin" />
              ) : (
                <Camera className="size-6" />
              )}
            </button>

            <span className="min-w-[84px] text-right text-[13px] text-white/65">
              {detectedCount > 0 ? 'Listo' : 'Buscando'}
            </span>
          </div>
        ) : null}

        <input
          ref={fallbackInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) {
              commands.closeCamera()
              void commands.uploadPhoto(file)
            }
            event.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
