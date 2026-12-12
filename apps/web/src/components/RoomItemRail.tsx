import { currencyForSite } from '@solva/shared'
import { Check, Maximize2, Package, Plus, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { DECISION_LABEL } from '../lib/constants'
import { money } from '../lib/format'
import { photoItems, priceOf } from '../lib/model'
import { useStore } from '../lib/store'
import { usePhotoViewer } from './PhotoViewer'
import { CropImage, cx } from './ui'

/** Riel horizontal con el recorte de cada objeto. */
export default function RoomItemRail() {
  const { state, commands } = useStore()
  const railRef = useRef<HTMLDivElement>(null)
  const openViewer = usePhotoViewer()
  // El cuarto es la foto: las publicaciones de otras fotos viven en Ventas.
  const items = photoItems(state)
  const activeItemId = state.snapshot.activeItemId
  const currency = currencyForSite(state.snapshot.ml.siteId)

  // Sólo mueve la columna de la foto, y sólo si tiene scroll propio: con la
  // página apilada (ventana angosta) `scrollIntoView` arrastraría todo.
  useEffect(() => {
    const card = railRef.current?.querySelector('[aria-current="true"]')
    const column = railRef.current?.closest('[data-photo-column]')
    if (!card || !(column instanceof HTMLElement)) return
    if (getComputedStyle(column).overflowY !== 'auto') return
    const frame = column.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    if (box.top < frame.top) column.scrollTop -= frame.top - box.top + 6
    else if (box.bottom > frame.bottom) column.scrollTop += box.bottom - frame.bottom + 6
  }, [activeItemId, items.length])

  return (
    <div
      ref={railRef}
      className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1.5"
    >
      {items.map((item, index) => {
        const selected = item.id === activeItemId
        const decision = state.decisions[item.id] ?? 'pending'
        const discarded = decision === 'discarded'
        const chosen =
          item.status === 'sold' || decision === 'sell_ml' || decision === 'sell_direct'
        const price = priceOf(item, state.evaluations)
        // Un objeto de otra foto (o una publicación vieja) no tiene recorte acá.
        const onPhoto = state.photoItemIds.includes(item.id)
        const box = onPhoto ? item.bbox : undefined
        const zoomable = selected && state.photo !== null && box !== undefined
        return (
          <button
            key={item.id}
            type="button"
            aria-current={selected}
            aria-label={`${index + 1}. ${item.name}${price > 0 ? `, ${money(price, currency)}` : ''}`}
            title={`${item.name} · ${item.status === 'sold' ? 'Vendido' : DECISION_LABEL[decision]}${zoomable ? ' · Clic para ampliar' : ''}`}
            onClick={() => (zoomable ? openViewer(item.id) : commands.selectItem(item.id))}
            className={cx(
              'flex min-w-0 flex-col rounded-2xl p-1 text-left transition-[background-color,box-shadow,transform,opacity] duration-200 active:scale-[0.97]',
              selected ? 'bg-card shadow-lift' : 'hover:bg-card/70',
              zoomable && 'cursor-zoom-in',
            )}
          >
            <span className="relative block">
              {state.photo && box ? (
                <CropImage
                  photo={state.photo}
                  bbox={box}
                  mode="square"
                  className={cx('w-full rounded-xl', discarded && 'opacity-35 grayscale')}
                />
              ) : (
                <span className="grid aspect-square w-full place-items-center rounded-xl bg-paper-2 text-faint">
                  <Package className="size-4" />
                </span>
              )}
              <span
                className={cx(
                  'num absolute left-1 top-1 grid size-5 place-items-center rounded-full text-[12px] font-bold transition-colors duration-200',
                  selected ? 'bg-accent text-accent-ink' : 'bg-black/55 text-white',
                )}
              >
                {index + 1}
              </span>
              {zoomable ? (
                <span className="pop absolute bottom-1 left-1 grid size-[18px] place-items-center rounded-full bg-black/55 text-white">
                  <Maximize2 className="size-3" strokeWidth={3} />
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
                    <X className="size-3" strokeWidth={3.5} />
                  ) : (
                    <Check className="size-3" strokeWidth={3.5} />
                  )}
                </span>
              ) : null}
            </span>
            <span
              className={cx(
                'num mt-1 block w-full truncate px-0.5 pb-0.5 text-center text-[13px] font-semibold leading-tight',
                discarded ? 'text-faint line-through' : selected ? 'text-ink' : 'text-muted',
              )}
            >
              {price > 0 ? money(price, currency) : '—'}
            </span>
          </button>
        )
      })}

      <button
        type="button"
        onClick={commands.addItem}
        aria-label="Agregar objeto"
        title="Agregar objeto"
        className="group flex aspect-square min-w-0 flex-col items-center justify-center rounded-2xl bg-paper-2/60 text-muted transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-[0.97]"
      >
        <span className="grid size-10 place-items-center rounded-full bg-paper-2 transition-transform duration-200 group-hover:rotate-90 group-hover:bg-card">
          <Plus className="size-5" />
        </span>
      </button>
    </div>
  )
}
