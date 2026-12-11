import { currencyForSite } from '@vendetodo/shared'
import { Check, Maximize2, Package, Plus, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { DECISION_LABEL } from '../lib/constants'
import { money } from '../lib/format'
import { priceOf } from '../lib/model'
import { useStore } from '../lib/store'
import { usePhotoViewer } from './PhotoViewer'
import { CropImage, cx } from './ui'

/** Riel horizontal con el recorte de cada objeto. */
export default function RoomItemRail() {
  const { state, commands } = useStore()
  const railRef = useRef<HTMLDivElement>(null)
  const openViewer = usePhotoViewer()
  const { items, activeItemId } = state.snapshot
  const currency = currencyForSite(state.snapshot.ml.siteId)

  // Sólo mueve el riel: `scrollIntoView` también arrastraría la página apilada.
  useEffect(() => {
    const rail = railRef.current
    const card = rail?.querySelector('[aria-current="true"]')
    if (!rail || !card) return
    const frame = rail.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    if (box.left < frame.left) rail.scrollLeft -= frame.left - box.left + 6
    else if (box.right > frame.right) rail.scrollLeft += box.right - frame.right + 6
  }, [activeItemId, items.length])

  return (
    <div ref={railRef} className="scroll-x -mx-1 flex shrink-0 items-stretch gap-1 px-1 pb-1">
      {items.map((item, index) => {
        const selected = item.id === activeItemId
        const decision = state.decisions[item.id] ?? 'pending'
        const discarded = decision === 'discarded'
        const chosen =
          item.status === 'sold' || decision === 'sell_ml' || decision === 'sell_direct'
        const price = priceOf(item, state.evaluations)
        const zoomable = selected && state.photo !== null && item.bbox !== undefined
        return (
          <button
            key={item.id}
            type="button"
            aria-current={selected}
            title={`${item.name} · ${item.status === 'sold' ? 'Vendido' : DECISION_LABEL[decision]}${zoomable ? ' · Clic para ampliar' : ''}`}
            onClick={() => (zoomable ? openViewer(item.id) : commands.selectItem(item.id))}
            className={cx(
              'flex w-16 min-[760px]:w-[72px] shrink-0 flex-col rounded-xl p-1 text-left transition-[background-color,box-shadow,transform,opacity] duration-200 active:scale-[0.97]',
              selected ? 'bg-card shadow-lift' : 'hover:bg-card/70',
              zoomable && 'cursor-zoom-in',
            )}
          >
            <span className="relative block">
              {state.photo && item.bbox ? (
                <CropImage
                  photo={state.photo}
                  bbox={item.bbox}
                  mode="square"
                  className={cx('w-full rounded-lg', discarded && 'opacity-35 grayscale')}
                />
              ) : (
                <span className="grid aspect-square w-full place-items-center rounded-xl bg-paper-2 text-faint">
                  <Package className="size-4" />
                </span>
              )}
              <span
                className={cx(
                  'num absolute left-1 top-1 grid size-[18px] place-items-center rounded-full text-[10px] font-bold transition-colors duration-200',
                  selected ? 'bg-accent text-accent-ink' : 'bg-black/55 text-white',
                )}
              >
                {index + 1}
              </span>
              {zoomable ? (
                <span className="pop absolute bottom-1 left-1 grid size-[18px] place-items-center rounded-full bg-black/55 text-white">
                  <Maximize2 className="size-2.5" strokeWidth={3} />
                </span>
              ) : null}
              {chosen || discarded ? (
                <span
                  className={cx(
                    'pop absolute bottom-1 right-1 grid size-4 place-items-center rounded-full text-on-solid',
                    discarded ? 'bg-muted' : 'bg-good',
                  )}
                >
                  {discarded ? (
                    <X className="size-2.5" strokeWidth={3.5} />
                  ) : (
                    <Check className="size-2.5" strokeWidth={3.5} />
                  )}
                </span>
              ) : null}
            </span>
            <span
              className={cx(
                'mt-1 block w-full truncate px-0.5 text-[11px] font-semibold leading-tight',
                discarded && 'text-faint line-through',
              )}
            >
              {item.name}
            </span>
            <span className="num block w-full truncate px-0.5 text-[10.5px] leading-tight text-muted">
              {price > 0 ? money(price, currency) : 'Sin precio'}
            </span>
          </button>
        )
      })}

      <button
        type="button"
        onClick={commands.addItem}
        aria-label="Agregar objeto"
        className="group flex min-h-[96px] w-16 min-[760px]:w-[72px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-muted transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-[0.97]"
      >
        <span className="grid size-8 place-items-center rounded-full bg-paper-2 transition-transform duration-200 group-hover:rotate-90 group-hover:bg-card">
          <Plus className="size-4" />
        </span>
        <span className="text-[11px] font-semibold leading-tight">Agregar</span>
      </button>
    </div>
  )
}
