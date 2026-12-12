import type { BoundingBox, RoomItem } from '@solva/shared'
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useStore } from '../lib/store'
import { usePhotoViewer } from './PhotoViewer'
import { cx } from './ui'

type Corner = 'nw' | 'ne' | 'sw' | 'se'
type DragMode = 'move' | Corner

interface Drag {
  itemId: string
  pointerId: number
  mode: DragMode
  originX: number
  originY: number
  frame: DOMRect
  start: BoundingBox
  moved: boolean
}

const MIN_SIDE = 0.03
const DRAG_THRESHOLD_PX = 3

const CORNERS: { corner: Corner; className: string }[] = [
  { corner: 'nw', className: '-left-2.5 -top-2.5 cursor-nwse-resize' },
  { corner: 'ne', className: '-right-2.5 -top-2.5 cursor-nesw-resize' },
  { corner: 'sw', className: '-bottom-2.5 -left-2.5 cursor-nesw-resize' },
  { corner: 'se', className: '-bottom-2.5 -right-2.5 cursor-nwse-resize' },
]

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function dragBox(start: BoundingBox, mode: DragMode, dx: number, dy: number): BoundingBox {
  if (mode === 'move') {
    return {
      ...start,
      x: clamp(start.x + dx, 0, 1 - start.w),
      y: clamp(start.y + dy, 0, 1 - start.h),
    }
  }
  let left = start.x
  let top = start.y
  let right = start.x + start.w
  let bottom = start.y + start.h
  if (mode === 'nw' || mode === 'sw') left = clamp(left + dx, 0, right - MIN_SIDE)
  else right = clamp(right + dx, left + MIN_SIDE, 1)
  if (mode === 'nw' || mode === 'ne') top = clamp(top + dy, 0, bottom - MIN_SIDE)
  else bottom = clamp(bottom + dy, top + MIN_SIDE, 1)
  return { ...start, x: left, y: top, w: right - left, h: bottom - top }
}

function placement(box: BoundingBox) {
  return {
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.w * 100}%`,
    height: `${box.h * 100}%`,
  }
}

/** Cajas editables sobre la foto. El contenedor debe tener la relación de aspecto de la foto. */
export default function PhotoBoxes({ activeId }: { activeId: string | null }) {
  const { state, commands } = useStore()
  const layerRef = useRef<HTMLDivElement>(null)
  const openViewer = usePhotoViewer()
  const dragRef = useRef<Drag | null>(null)
  const items = state.snapshot.items
  // Sólo los objetos que salieron de esta foto tienen recuadro sobre ella.
  const onPhoto = useMemo(
    () => state.snapshot.items.filter((item) => state.photoItemIds.includes(item.id)),
    [state.snapshot.items, state.photoItemIds],
  )

  // Las cajas chicas van arriba para que una grande no las tape.
  const depth = useMemo(() => {
    const area = (item: RoomItem) => (item.bbox ? item.bbox.w * item.bbox.h : 0)
    const bySize = [...onPhoto].sort((a, b) => area(b) - area(a))
    return new Map(bySize.map((item, index) => [item.id, index + 1]))
  }, [onPhoto])

  const activeIndex = items.findIndex((item) => item.id === activeId)
  const active = activeIndex >= 0 ? items[activeIndex] : undefined
  const activeBox = active && state.photoItemIds.includes(active.id) ? active.bbox : undefined

  const begin = (event: PointerEvent<HTMLElement>, item: RoomItem, mode: DragMode) => {
    const layer = layerRef.current
    if (event.button !== 0 || !item.bbox || !layer) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      itemId: item.id,
      pointerId: event.pointerId,
      mode,
      originX: event.clientX,
      originY: event.clientY,
      frame: layer.getBoundingClientRect(),
      start: item.bbox,
      moved: false,
    }
    if (item.id !== activeId) commands.selectItem(item.id)
  }

  const move = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const px = event.clientX - drag.originX
    const py = event.clientY - drag.originY
    if (!drag.moved && Math.hypot(px, py) < DRAG_THRESHOLD_PX) return
    drag.moved = true
    commands.moveBox(
      drag.itemId,
      dragBox(drag.start, drag.mode, px / drag.frame.width, py / drag.frame.height),
    )
  }

  const end = () => {
    dragRef.current = null
  }

  const cancel = () => {
    const drag = dragRef.current
    if (drag?.moved) commands.moveBox(drag.itemId, drag.start)
    dragRef.current = null
  }

  const nudge = (event: KeyboardEvent, item: RoomItem) => {
    const arrow = ARROWS[event.key]
    if (!arrow || !item.bbox || item.id !== activeId) return
    event.preventDefault()
    const step = event.shiftKey ? 0.05 : 0.01
    commands.moveBox(item.id, dragBox(item.bbox, 'move', arrow[0] * step, arrow[1] * step))
  }

  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: cancel }

  return (
    <div
      ref={layerRef}
      className="absolute inset-0 cursor-zoom-in"
      onClick={(event) => {
        if (event.target === event.currentTarget) openViewer(null)
      }}
    >
      {onPhoto.map((item, index) => {
        if (!item.bbox) return null
        const selected = item.id === activeId
        const discarded = state.decisions[item.id] === 'discarded'
        return (
          <button
            key={item.id}
            type="button"
            aria-label={`Objeto ${index + 1}: ${item.name}`}
            aria-pressed={selected}
            onClick={() => commands.selectItem(item.id)}
            onDoubleClick={() => openViewer(item.id)}
            onKeyDown={(event) => nudge(event, item)}
            onPointerDown={(event) => begin(event, item, 'move')}
            {...handlers}
            className={cx(
              'absolute touch-none rounded-[10px] border-[1.5px] transition-[background-color,border-color,opacity] duration-150',
              selected
                ? 'cursor-move border-transparent bg-accent/10'
                : 'cursor-pointer border-white/70 shadow-[0_0_0_1px_rgba(0,0,0,0.22)] hover:border-accent hover:bg-white/15',
              discarded && 'border-dashed opacity-45',
            )}
            style={{ ...placement(item.bbox), zIndex: depth.get(item.id) }}
          >
            {selected ? null : (
              <span className="num absolute left-1 top-1 grid size-[19px] place-items-center rounded-full bg-black/60 text-[11.5px] font-bold text-white backdrop-blur-sm">
                {index + 1}
              </span>
            )}
          </button>
        )
      })}

      {active && activeBox ? (
        <div
          className="pointer-events-none absolute rounded-[10px] border-[2.5px] border-accent shadow-[0_0_0_1px_rgba(0,0,0,0.45),inset_0_0_0_1px_rgba(0,0,0,0.3)]"
          style={{ ...placement(activeBox), zIndex: items.length + 1 }}
        >
          <span
            className={cx(
              'absolute flex w-max max-w-[190px] items-center gap-1.5 rounded-full bg-accent py-0.5 pl-1 pr-2.5 text-[13px] font-semibold text-accent-ink shadow-panel',
              activeBox.y < 0.1 ? 'top-1.5' : '-top-[26px]',
              activeBox.x > 0.6 ? 'right-1' : 'left-1',
            )}
          >
            <span className="num grid size-4 shrink-0 place-items-center rounded-full bg-accent-ink text-[11px] text-accent">
              {activeIndex + 1}
            </span>
            <span className="truncate">{active.name}</span>
          </span>
          {CORNERS.map(({ corner, className }) => (
            <span
              key={corner}
              aria-hidden="true"
              onPointerDown={(event) => begin(event, active, corner)}
              {...handlers}
              className={cx(
                'pointer-events-auto absolute grid size-5 touch-none place-items-center',
                className,
              )}
            >
              <span className="box-handle size-3 rounded-[3px] bg-accent" />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
