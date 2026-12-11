import { useEffect, useState } from 'react'
import { cx } from '../lib/cx'
import { SCENE_OBJECTS, type SceneObject } from '../lib/demo'
import { prefersReducedMotion } from '../lib/motion'
import { money } from '../lib/net'

type BoxState = 'hidden' | 'tracking' | 'locked'

/** Dónde va la etiqueta para que no se salga de la foto. */
const LABEL_PLACE: Record<string, string> = {
  'itm-sillon': 'bottom-full left-0 mb-1.5',
  'itm-bici': 'bottom-full left-0 mb-1.5',
  'itm-lampara': 'top-1.5 right-1.5',
  'itm-cafetera': 'top-full right-0 mt-1.5',
}

/** El recorrido del escaneo termina en el objeto elegido (el sillón, como en el panel). */
const WALK = ['itm-bici', 'itm-lampara', 'itm-cafetera', 'itm-sillon']
const APPEAR_STEPS = SCENE_OBJECTS.length
/** 0 espera · 1 barrido · 2…5 aparecen las cajas · 6…9 recorrido · 10 listo. */
const WALK_START = 2 + APPEAR_STEPS
const LAST_STEP = WALK_START + WALK.length

/**
 * Secuencia del hero, una sola vez: barrido → aparecen las cajas (esquinas) →
 * el detector "bloquea" cada objeto → queda el elegido. Sin movimiento: final directo.
 */
export function useScanSequence(enabled: boolean): number {
  const [step, setStep] = useState(() => (prefersReducedMotion() ? LAST_STEP : 0))
  useEffect(() => {
    if (!enabled || step >= LAST_STEP) return
    const delay = step === 0 ? 380 : step === 1 ? 560 : step < WALK_START ? 140 : 230
    const timer = window.setTimeout(() => setStep((current) => current + 1), delay)
    return () => window.clearTimeout(timer)
  }, [enabled, step])
  return step
}

export const SCAN_DONE = LAST_STEP

function boxState(object: SceneObject, index: number, step: number, selectedId: string): BoxState {
  if (step < index + 2) return 'hidden'
  if (step >= LAST_STEP) return object.id === selectedId ? 'locked' : 'tracking'
  return WALK[step - WALK_START] === object.id ? 'locked' : 'tracking'
}

function wasPriced(object: SceneObject, step: number): boolean {
  if (step >= LAST_STEP) return true
  return step - WALK_START >= WALK.indexOf(object.id)
}

export default function RoomStage({
  step,
  selectedId,
  onSelect,
  interactive = true,
  className,
}: {
  step: number
  selectedId: string
  onSelect?: (id: string) => void
  interactive?: boolean
  className?: string
}) {
  const scanning = step >= 1 && step < WALK_START
  return (
    // Una foto no cambia con el tema: el escenario usa siempre los tokens claros.
    <div data-theme="light" className={cx('relative aspect-[4/3] overflow-hidden rounded-[12px] bg-paper-2', className)}>
      <img
        src="/room.svg"
        alt="Living de ejemplo con un sillón de pana, una bicicleta, una lámpara de pie y una cafetera"
        width={1600}
        height={1200}
        decoding="async"
        fetchPriority="high"
        className="absolute inset-0 size-full object-cover"
      />
      {scanning ? <div aria-hidden="true" className="sweep pointer-events-none absolute inset-0" /> : null}

      {SCENE_OBJECTS.map((object, index) => {
        const state = boxState(object, index, step, selectedId)
        const priced = wasPriced(object, step)
        const label = priced ? `${object.label} · ${money(object.price, 'ARS')}` : object.label
        const style = {
          left: `${object.box.x * 100}%`,
          top: `${object.box.y * 100}%`,
          width: `${object.box.w * 100}%`,
          height: `${object.box.h * 100}%`,
          zIndex: state === 'locked' ? 2 : 1,
        }
        const content = (
          <span
            className={cx(
              'det-label num absolute whitespace-nowrap rounded-full px-2 py-1 text-[12px] font-semibold leading-none',
              LABEL_PLACE[object.id],
            )}
          >
            {label}
          </span>
        )
        if (!interactive || step < LAST_STEP || !onSelect) {
          return (
            <span key={object.id} aria-hidden="true" data-state={state} className="det-box" style={style}>
              {content}
            </span>
          )
        }
        return (
          <button
            key={object.id}
            type="button"
            data-state={state}
            aria-pressed={object.id === selectedId}
            aria-label={`${label}. ${object.name}: ver el neto`}
            onClick={() => onSelect(object.id)}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') onSelect(object.id)
            }}
            className="det-box cursor-pointer"
            style={style}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}
