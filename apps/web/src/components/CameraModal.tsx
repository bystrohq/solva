import {
  AlertCircle,
  CameraOff,
  Check,
  FlipHorizontal2,
  ImageUp,
  Loader2,
  RefreshCw,
  Smartphone,
  Sparkles,
  SwitchCamera,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { mapVideoBoxToViewport, useLiveCamera, type LiveDetection } from '../lib/camera'
import { createHandoffSession, pollHandoffPhoto, type HandoffSession } from '../lib/handoff'
import { useStore } from '../lib/store'
import { cx } from './ui'

const GLASS = 'bg-black/45 text-white backdrop-blur-md'
const GLASS_ICON =
  'grid size-11 place-items-center sm:size-9 rounded-full text-white transition-[background-color,transform] duration-150 hover:bg-white/20 active:scale-90'

const SHUTTER_SIZE = 64
const RING_RADIUS = 29
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

/**
 * Visor de cámara en vivo con detección automática de objetos y rectángulos
 * redondeados sobre el video. Al capturar envía el frame real + cajas al store.
 */
export default function CameraModal() {
  const { state, commands } = useStore()
  const open = state.cameraOpen
  const [autoCapture, setAutoCapture] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [flashKey, setFlashKey] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const fallbackInputRef = useRef<HTMLInputElement>(null)
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 })
  const [handoff, setHandoff] = useState<HandoffSession | null>(null)

  const camera = useLiveCamera({
    active: open,
    autoCapture,
    onAutoCapture: (result) => {
      setFlashKey((value) => value + 1)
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
    setFlashKey((value) => value + 1)
    try {
      const result = await camera.capture()
      if (result) await commands.captureFromCamera(result)
    } finally {
      setCapturing(false)
    }
  }

  const ready = camera.status === 'ready'
  const loading = camera.status === 'idle' || camera.status === 'starting'
  const failed =
    camera.status === 'denied' || camera.status === 'unavailable' || camera.status === 'error'

  useEffect(() => {
    if (!open || !failed) {
      setHandoff(null)
      return
    }
    const ac = new AbortController()
    let timer: ReturnType<typeof setInterval> | null = null
    void createHandoffSession(ac.signal).then((session) => {
      if (!session || ac.signal.aborted) return
      setHandoff(session)
      timer = setInterval(async () => {
        const file = await pollHandoffPhoto(session, ac.signal)
        if (!file || ac.signal.aborted) return
        if (timer) clearInterval(timer)
        commands.closeCamera()
        await commands.uploadPhoto(file)
      }, 1500)
    })
    return () => {
      ac.abort()
      if (timer) clearInterval(timer)
    }
  }, [open, failed, commands])
  const detectedCount = camera.detections.length
  const lockedCount = camera.detections.filter((det) => det.locked).length
  const holding = autoCapture && camera.steadyProgress > 0

  const hint =
    camera.detectorStatus === 'loading'
      ? null
      : camera.detectorStatus !== 'ready'
        ? 'Sacá la foto y la analizamos'
        : holding
          ? 'No te muevas…'
          : detectedCount === 0
            ? 'Apuntá a lo que querés vender'
            : lockedCount === detectedCount
              ? `${detectedCount} ${detectedCount === 1 ? 'objeto listo' : 'objetos listos'}`
              : 'Detectando…'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cámara en vivo"
      className="modal-overlay fade fixed inset-0 z-[150] flex items-center justify-center bg-black backdrop-blur-md sm:bg-black/70 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) commands.closeCamera()
      }}
    >
      {/* Teléfono: pantalla completa. Con lugar: ventana centrada que crece hasta un tope. */}
      <div className="relative flex h-full w-full flex-col overflow-hidden pop bg-[#0b0c0f] text-white sm:max-h-[640px] sm:max-w-[860px] sm:rounded-[22px] sm:shadow-[0_24px_64px_-12px_rgb(0_0_0/0.6)] lg:max-h-[760px] lg:max-w-[1040px]">
        <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden">
          <video
            ref={camera.videoRef}
            autoPlay
            playsInline
            muted
            className={cx(
              'size-full object-cover transition-opacity duration-200',
              camera.mirrored && '-scale-x-100',
              ready ? 'opacity-100' : 'opacity-0',
            )}
          />

          {ready ? (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              {camera.detections.map((det) => (
                <DetectionBox
                  key={det.id}
                  det={det}
                  rect={mapVideoBoxToViewport(
                    det.bbox,
                    camera.videoSize.width,
                    camera.videoSize.height,
                    viewSize.width,
                    viewSize.height,
                    'cover',
                    camera.mirrored,
                  )}
                />
              ))}
            </div>
          ) : null}

          {flashKey > 0 ? (
            <div key={flashKey} aria-hidden className="cam-flash pointer-events-none absolute inset-0 z-20" />
          ) : null}

          {/* HUD superior: estado a la izquierda, herramientas a la derecha. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent pb-8 pl-[calc(12px+var(--solva-safe-left))] pr-[calc(12px+var(--solva-safe-right))] pt-[calc(12px+var(--solva-safe-top))] sm:p-2.5 sm:pb-8">
            <span
              className={cx(
                'pointer-events-auto inline-flex h-11 items-center gap-2 rounded-full pl-3.5 pr-4 text-[14px] font-medium sm:h-9 sm:pl-3 sm:pr-3.5 sm:text-[13px]',
                GLASS,
              )}
            >
              <span
                className={cx(
                  'size-2 rounded-full',
                  !ready
                    ? 'bg-white/40'
                    : camera.detectorStatus === 'ready'
                      ? 'live-dot bg-good'
                      : camera.detectorStatus === 'loading'
                        ? 'animate-pulse bg-accent'
                        : 'bg-white/50',
                )}
              />
              {!ready
                ? 'Cámara'
                : camera.detectorStatus === 'ready'
                  ? 'En vivo'
                  : camera.detectorStatus === 'loading'
                    ? 'Preparando detector…'
                    : 'Captura manual'}
            </span>

            <div className="pointer-events-auto flex items-center gap-1.5">
              {ready ? (
                <div role="toolbar" aria-label="Opciones de cámara" className={cx('flex items-center gap-0.5 rounded-full p-0.5', GLASS)}>
                  <button
                    type="button"
                    onClick={() => camera.setMirrored(!camera.mirrored)}
                    aria-pressed={camera.mirrored}
                    aria-label="Espejar video"
                    title="Espejar video"
                    className={cx(GLASS_ICON, camera.mirrored && 'bg-white/20')}
                  >
                    <FlipHorizontal2 className="size-4" />
                  </button>
                  {camera.devices.length > 1 ? (
                    <button
                      type="button"
                      onClick={camera.switchCamera}
                      aria-label="Cambiar cámara"
                      title="Cambiar cámara"
                      className={GLASS_ICON}
                    >
                      <SwitchCamera className="size-4" />
                    </button>
                  ) : null}
                </div>
              ) : null}
              <button
                type="button"
                onClick={commands.closeCamera}
                aria-label="Cerrar cámara"
                title="Cerrar cámara (Esc)"
                className={cx(GLASS_ICON, GLASS, 'hover:bg-black/60')}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {loading ? (
            <div className="fade absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="grid size-14 place-items-center rounded-full bg-white/10">
                <Loader2 className="size-6 animate-spin text-accent" />
              </span>
              <p className="text-[15px] font-medium text-white/85">Abriendo cámara…</p>
            </div>
          ) : null}

          {failed ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center p-4">
              <div className="rise flex w-full max-w-[360px] flex-col items-center gap-3 rounded-[20px] bg-white/[0.06] px-5 py-6 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-white/10 text-accent">
                  {camera.status === 'error' ? (
                    <AlertCircle className="size-6" />
                  ) : (
                    <CameraOff className="size-6" />
                  )}
                </span>
                <div>
                  <p className="text-[16px] font-semibold">
                    {camera.status === 'denied'
                      ? 'Sin permiso para la cámara'
                      : camera.status === 'unavailable'
                        ? 'No encontramos una cámara'
                        : 'No pudimos abrir la cámara'}
                  </p>
                  {camera.error ? (
                    <p className="mt-1 text-[13px] leading-snug text-white/65">{camera.error}</p>
                  ) : null}
                </div>

                {handoff ? (
                  <div className="flex w-full flex-col items-center gap-2 rounded-2xl bg-white/[0.06] p-3.5">
                    <img
                      src={handoff.qrDataUrl}
                      alt="Código QR para sacar foto desde el celular"
                      className="size-36 rounded-xl bg-white p-1.5"
                    />
                    <p className="flex items-center gap-1.5 text-[13px] font-medium text-white/90">
                      <Smartphone className="size-4 text-accent" />
                      Escaneá con tu celu para sacar la foto
                    </p>
                    <p className="text-[12px] text-white/55">Esperando foto…</p>
                  </div>
                ) : null}

                <div className="mt-1 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fallbackInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.97]"
                  >
                    <ImageUp className="size-4" /> Sacar o elegir foto
                  </button>
                  <button
                    type="button"
                    onClick={camera.retry}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-[14px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-white/20 active:scale-[0.97]"
                  >
                    <RefreshCw className="size-4" /> Reintentar
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Controles inferiores flotando sobre el video: no le roban alto en la ventana chica. */}
          {ready ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-4 bg-gradient-to-t from-black/60 via-black/25 to-transparent pb-[calc(28px+var(--solva-safe-bottom))] pl-[calc(16px+var(--solva-safe-left))] pr-[calc(16px+var(--solva-safe-right))] pt-14 sm:gap-2.5 sm:px-3 sm:pb-3 sm:pt-10">
              {hint ? (
                <span
                  key={hint}
                  className={cx(
                    'fade rounded-full px-3 py-1 text-[13px] font-medium',
                    holding ? 'bg-accent text-accent-ink' : GLASS,
                  )}
                >
                  {hint}
                </span>
              ) : null}

              <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
                <button
                  type="button"
                  onClick={() => fallbackInputRef.current?.click()}
                  aria-label="Elegir una foto"
                  title="Elegir una foto del dispositivo"
                  className={cx(
                    'pointer-events-auto inline-flex h-11 items-center gap-2 justify-self-start rounded-full px-3.5 text-[13px] font-medium sm:h-10 transition-[background-color,transform] duration-150 hover:bg-white/20 active:scale-95',
                    GLASS,
                  )}
                >
                  <ImageUp className="size-4" />
                  <span className="max-[420px]:hidden">Archivo</span>
                </button>

                <button
                  type="button"
                  autoFocus
                  onClick={() => void handleCapture()}
                  disabled={capturing}
                  aria-label="Sacar foto"
                  title="Sacar foto"
                  className="shutter pointer-events-auto relative grid place-items-center rounded-full max-sm:scale-[1.15]"
                  style={{ width: SHUTTER_SIZE, height: SHUTTER_SIZE }}
                >
                  <svg
                    aria-hidden
                    className="pointer-events-none absolute inset-0 -rotate-90"
                    width={SHUTTER_SIZE}
                    height={SHUTTER_SIZE}
                    viewBox={`0 0 ${SHUTTER_SIZE} ${SHUTTER_SIZE}`}
                  >
                    <circle
                      cx={SHUTTER_SIZE / 2}
                      cy={SHUTTER_SIZE / 2}
                      r={RING_RADIUS}
                      fill="none"
                      strokeWidth="3.5"
                      className={cx('transition-[stroke] duration-200', autoCapture ? 'stroke-white/35' : 'stroke-white')}
                    />
                    {autoCapture ? (
                      <circle
                        cx={SHUTTER_SIZE / 2}
                        cy={SHUTTER_SIZE / 2}
                        r={RING_RADIUS}
                        fill="none"
                        stroke="var(--solva-accent)"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeDasharray={RING_LENGTH}
                        strokeDashoffset={RING_LENGTH * (1 - camera.steadyProgress)}
                        className="shutter-progress"
                        style={{ opacity: camera.steadyProgress > 0 ? 1 : 0 }}
                      />
                    ) : null}
                  </svg>
                  <span
                    className={cx(
                      'shutter-core grid size-[50px] place-items-center rounded-full bg-white text-[#0b0c0f]',
                      capturing && 'scale-[0.86]',
                    )}
                  >
                    {capturing ? <Loader2 className="size-5 animate-spin" /> : null}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutoCapture((value) => !value)}
                  aria-pressed={autoCapture}
                  title="Saca la foto sola cuando el objeto queda quieto"
                  className={cx(
                    'pointer-events-auto inline-flex h-11 items-center gap-2 justify-self-end rounded-full pl-3 pr-1.5 sm:h-10 text-[13px] font-medium backdrop-blur-md transition-[background-color,color,transform] duration-200 active:scale-95',
                    autoCapture ? 'bg-accent text-accent-ink' : 'bg-black/45 text-white hover:bg-white/20',
                  )}
                >
                  <Sparkles className="size-4" />
                  Auto
                  <span
                    aria-hidden
                    className={cx(
                      'relative h-5 w-8 rounded-full transition-colors duration-200',
                      autoCapture ? 'bg-accent-ink/20' : 'bg-white/20',
                    )}
                  >
                    <span
                      className={cx(
                        'absolute left-0.5 top-0.5 size-4 rounded-full shadow-sm transition-transform duration-200 ease-out',
                        autoCapture ? 'translate-x-3 bg-accent-ink' : 'bg-white',
                      )}
                    />
                  </span>
                </button>
              </div>
            </div>
          ) : null}
        </div>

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

/**
 * Caja de detección: esquinas mientras rastrea, contorno completo en acento
 * cuando queda bloqueada. La etiqueta va afuera, arriba, para no tapar el
 * objeto; si no entra (caja pegada al borde) pasa adentro.
 */
function DetectionBox({
  det,
  rect,
}: {
  det: LiveDetection
  rect: { left: number; top: number; width: number; height: number }
}) {
  const labelInside = rect.top < 9
  const alignRight = rect.left + rect.width > 70 && rect.left > 45
  const style = {
    left: `${rect.left}%`,
    top: `${rect.top}%`,
    width: `${rect.width}%`,
    height: `${rect.height}%`,
  } as CSSProperties

  return (
    <div className="det-box" data-locked={det.locked} style={style}>
      <span
        className={cx(
          'det-label absolute z-[1] inline-flex max-w-[200px] items-center gap-1.5 whitespace-nowrap rounded-full py-1 pl-2 pr-2.5 text-[12.5px] font-semibold leading-none',
          labelInside ? 'top-2' : 'bottom-full mb-1.5',
          alignRight ? 'right-1' : 'left-1',
        )}
      >
        {det.locked ? (
          <Check className="size-3.5 shrink-0" strokeWidth={3} />
        ) : (
          <span className="live-dot size-1.5 shrink-0 rounded-full bg-white" />
        )}
        <span className="truncate">{det.label}</span>
        <span className="num shrink-0 font-medium opacity-60">{Math.round(det.score * 100)}%</span>
      </span>
    </div>
  )
}
