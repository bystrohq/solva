import { currencyForSite, type BoundingBox } from '@solva/shared'
import { ChevronLeft, ChevronRight, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { money } from '../lib/format'
import { priceOf, type PhotoState } from '../lib/model'
import { useStore } from '../lib/store'
import { CropImage, ItemThumb, cx } from './ui'

const MAX_SCALE = 5
const CLICK_SCALE = 2.5
const SWIPE_PX = 60

const ViewerContext = createContext<(itemId: string | null) => void>(() => {})

/** Abre el visor en un objeto, o en la foto completa con `null`. */
export const usePhotoViewer = () => useContext(ViewerContext)

export function PhotoViewerProvider({ children }: { children: ReactNode }) {
  const { state } = useStore()
  const [target, setTarget] = useState<{ id: string | null } | null>(null)
  const open = useCallback((id: string | null) => setTarget({ id }), [])
  const close = useCallback(() => setTarget(null), [])

  return (
    <ViewerContext.Provider value={open}>
      {children}
      {target && state.photo ? (
        <PhotoViewer photo={state.photo} initialId={target.id} onClose={close} />
      ) : null}
    </ViewerContext.Provider>
  )
}

/** Miniatura de un objeto que se puede ampliar. */
export function ZoomableThumb({
  item,
  size = 'sm',
}: {
  item?: { id: string; name: string; bbox?: BoundingBox }
  size?: 'xs' | 'sm' | 'md' | 'lg'
}) {
  const { state } = useStore()
  const open = usePhotoViewer()
  if (!state.photo || !item?.bbox) {
    return <ItemThumb photo={state.photo} bbox={item?.bbox} size={size} />
  }
  return (
    <button
      type="button"
      aria-label={`Ampliar ${item.name}`}
      title="Ampliar"
      onClick={() => open(item.id)}
      className="group relative shrink-0 cursor-zoom-in rounded-xl transition-transform duration-150 hover:scale-105 active:scale-95"
    >
      <ItemThumb photo={state.photo} bbox={item.bbox} size={size} />
      <span className="absolute inset-0 grid place-items-center rounded-xl bg-black/40 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
        <Maximize2 className="size-4" />
      </span>
    </button>
  )
}

function withMargin(box: BoundingBox): BoundingBox {
  const x = Math.max(0, box.x - box.w * 0.08)
  const y = Math.max(0, box.y - box.h * 0.08)
  return { ...box, x, y, w: Math.min(1 - x, box.w * 1.16), h: Math.min(1 - y, box.h * 1.16) }
}

const CONTROL =
  'grid size-11 shrink-0 sm:size-8 place-items-center rounded-full text-white transition-[background-color,transform,opacity] duration-150 hover:bg-white/15 active:scale-90 disabled:pointer-events-none disabled:opacity-35'

const ARROW =
  'absolute top-1/2 hidden size-9 -translate-y-1/2 sm:grid place-items-center rounded-full bg-black/50 text-white backdrop-blur-md transition-[background-color,transform] duration-150 hover:bg-black/75 active:scale-90'

function PhotoViewer({
  photo,
  initialId,
  onClose,
}: {
  photo: PhotoState
  initialId: string | null
  onClose: () => void
}) {
  const { state } = useStore()
  const currency = currencyForSite(state.snapshot.ml.siteId)
  const slides = [
    { id: null, name: 'Todo el cuarto', bbox: undefined, price: 0 },
    ...state.snapshot.items
      .filter((item) => item.bbox && state.photoItemIds.includes(item.id))
      .map((item) => ({
        id: item.id,
        name: item.name,
        bbox: item.bbox,
        price: priceOf(item, state.evaluations),
      })),
  ]

  const [currentId, setCurrentId] = useState(initialId)
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ x: number; y: number; viewX: number; viewY: number; moved: boolean }>(
    null,
  )

  const index = Math.max(
    0,
    slides.findIndex((slide) => slide.id === currentId),
  )
  const slide = slides[index]!
  const region = slide.bbox ? withMargin(slide.bbox) : undefined
  const aspect = region
    ? (region.w * photo.width) / Math.max(1, region.h * photo.height)
    : photo.width / Math.max(1, photo.height)

  const show = (next: number) => {
    setCurrentId(slides[(next + slides.length) % slides.length]!.id)
    setView({ scale: 1, x: 0, y: 0 })
  }

  /** Impide arrastrar la imagen fuera del visor. */
  const bounded = useCallback((scale: number, x: number, y: number) => {
    const stage = stageRef.current
    const frame = frameRef.current
    if (!stage || !frame) return { scale, x, y }
    const maxX = Math.max(0, (frame.offsetWidth * scale - stage.clientWidth) / 2)
    const maxY = Math.max(0, (frame.offsetHeight * scale - stage.clientHeight) / 2)
    return {
      scale,
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    }
  }, [])

  /** `px`/`py`: punto que queda quieto, medido desde el centro. */
  const zoom = useCallback(
    (factor: (scale: number) => number, px = 0, py = 0) => {
      setView((current) => {
        const scale = Math.min(MAX_SCALE, Math.max(1, factor(current.scale)))
        const k = scale / current.scale
        return bounded(scale, px - (px - current.x) * k, py - (py - current.y) * k)
      })
    },
    [bounded],
  )

  const fromCenter = (clientX: number, clientY: number): [number, number] => {
    const box = stageRef.current!.getBoundingClientRect()
    return [clientX - box.left - box.width / 2, clientY - box.top - box.height / 2]
  }

  // React registra `wheel` como pasivo: sin esto el pellizco también haría zoom en la ventana.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      zoom((scale) => scale * Math.exp(-event.deltaY * 0.002), ...fromCenter(event.clientX, event.clientY))
    }
    stage.addEventListener('wheel', wheel, { passive: false })
    return () => stage.removeEventListener('wheel', wheel)
  }, [zoom])

  useEffect(() => {
    const before = document.activeElement
    rootRef.current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose()
    else if (event.key === 'ArrowLeft') show(index - 1)
    else if (event.key === 'ArrowRight') show(index + 1)
    else if (event.key === '+' || event.key === '=') zoom((scale) => scale * 1.4)
    else if (event.key === '-') zoom((scale) => scale / 1.4)
    else if (event.key === 'Tab') {
      const buttons = [...rootRef.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      const next = (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length
      buttons[at < 0 ? 0 : next]?.focus()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      viewX: view.x,
      viewY: view.y,
      moved: false,
    }
  }

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    if (view.scale > 1) {
      setDragging(true)
      setView(bounded(view.scale, drag.viewX + dx, drag.viewY + dy))
    }
  }

  const up = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    dragRef.current = null
    setDragging(false)
    if (!drag) return
    if (drag.moved) {
      const dx = event.clientX - drag.x
      if (view.scale === 1 && Math.abs(dx) > SWIPE_PX) show(index + (dx < 0 ? 1 : -1))
      return
    }
    const box = frameRef.current!.getBoundingClientRect()
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom
    if (view.scale > 1) setView({ scale: 1, x: 0, y: 0 })
    else if (inside) zoom(() => CLICK_SCALE, ...fromCenter(event.clientX, event.clientY))
    else onClose()
  }

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Foto: ${slide.name}`}
      tabIndex={-1}
      onKeyDown={keys}
      className="fade fixed inset-0 z-[70] flex flex-col bg-[#0b0c0f] text-white outline-none"
    >
      <div className="flex shrink-0 items-center gap-1 pl-[calc(16px+var(--solva-safe-left))] pr-[calc(8px+var(--solva-safe-right))] pt-[var(--solva-safe-top)] sm:h-11 sm:pt-0">
        <p className="min-w-0 flex-1 truncate text-[15px] font-semibold" aria-live="polite">
          {slide.name}
          {slide.price > 0 ? (
            <span className="num ml-2 font-medium text-white/60">
              {money(slide.price, currency)}
            </span>
          ) : null}
        </p>
        <button
          type="button"
          aria-label="Alejar"
          title="Alejar"
          disabled={view.scale <= 1}
          onClick={() => zoom((scale) => scale / 1.6)}
          className={CONTROL}
        >
          <ZoomOut className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Acercar"
          title="Acercar"
          disabled={view.scale >= MAX_SCALE}
          onClick={() => zoom((scale) => scale * 1.6)}
          className={CONTROL}
        >
          <ZoomIn className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Cerrar"
          title="Cerrar (Esc)"
          onClick={onClose}
          className={cx(CONTROL, 'ml-2')}
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={stageRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => {
            dragRef.current = null
            setDragging(false)
          }}
          className={cx(
            'absolute inset-0 touch-none overflow-hidden',
            view.scale > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : '',
          )}
        >
          <div className="absolute inset-x-2 inset-y-1 grid place-items-center [container-type:size] sm:inset-x-14">
            <div
              ref={frameRef}
              key={slide.id ?? 'room'}
              className={cx('pop', view.scale === 1 && 'cursor-zoom-in')}
              style={{ width: `min(100cqw, calc(100cqh * ${aspect}))` }}
            >
              <div
                className={cx(!dragging && 'transition-transform duration-150 ease-out')}
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
              >
                <CropImage
                  photo={photo}
                  bbox={region}
                  alt={slide.name}
                  className="w-full rounded-lg"
                />
              </div>
            </div>
          </div>
        </div>

        {slides.length > 1 ? (
          <>
            <button
              type="button"
              aria-label="Anterior"
              onClick={() => show(index - 1)}
              className={cx(ARROW, 'left-3')}
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Siguiente"
              onClick={() => show(index + 1)}
              className={cx(ARROW, 'right-3')}
            >
              <ChevronRight className="size-5" />
            </button>
          </>
        ) : null}
      </div>

      <div className="scroll-x flex shrink-0 px-3 pb-[calc(8px+var(--solva-safe-bottom))] pt-2 sm:pb-2">
        <div className="mx-auto flex gap-1.5">
          {slides.map((other, at) => (
            <button
              key={other.id ?? 'room'}
              type="button"
              aria-label={other.name}
              aria-current={at === index}
              title={other.name}
              onClick={() => show(at)}
              className={cx(
                'size-10 shrink-0 overflow-hidden rounded-lg transition-[opacity,transform] duration-150 active:scale-90',
                at === index ? 'scale-110 opacity-100' : 'opacity-45 hover:opacity-80',
              )}
            >
              {other.bbox ? (
                <CropImage photo={photo} bbox={other.bbox} mode="square" className="size-full" />
              ) : (
                <img src={photo.src} alt="" draggable={false} className="size-full object-cover" />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
