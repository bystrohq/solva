import { currencyForSite } from '@vendetodo/shared'
import { Check, Package, Plus, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { DECISION_LABEL } from '../lib/constants'
import { money } from '../lib/format'
import { priceOf } from '../lib/model'
import { useStore } from '../lib/store'
import { CropImage, cx } from './ui'

/** Riel horizontal con el recorte de cada objeto. */
export default function RoomItemRail() {
  const { state, commands } = useStore()
  const railRef = useRef<HTMLDivElement>(null)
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
    <div ref={railRef} className="scroll-x flex shrink-0 items-stretch gap-1.5 p-0.5 pb-1.5">
      {items.map((item, index) => {
        const selected = item.id === activeItemId
        const decision = state.decisions[item.id] ?? 'pending'
        const discarded = decision === 'discarded'
        const chosen =
          item.status === 'sold' || decision === 'sell_ml' || decision === 'sell_direct'
        const price = priceOf(item, state.evaluations)
        return (
          <button
            key={item.id}
            type="button"
            aria-current={selected}
            title={`${item.name} · ${item.status === 'sold' ? 'Vendido' : DECISION_LABEL[decision]}`}
            onClick={() => commands.selectItem(item.id)}
            className={cx(
              'flex w-[76px] shrink-0 flex-col rounded-[10px] border bg-card p-1 text-left transition-colors',
              selected
                ? 'border-ink shadow-[0_0_0_1px_var(--vt-ink)]'
                : 'border-line hover:border-line-strong',
            )}
          >
            <span className="relative block">
              {state.photo && item.bbox ? (
                <CropImage
                  photo={state.photo}
                  bbox={item.bbox}
                  mode="square"
                  className={cx('w-full rounded-[7px]', discarded && 'opacity-35 grayscale')}
                />
              ) : (
                <span className="grid aspect-square w-full place-items-center rounded-[7px] bg-paper-2 text-faint">
                  <Package className="size-4" />
                </span>
              )}
              <span className="num absolute left-0.5 top-0.5 grid size-4 place-items-center rounded-full bg-ink/85 text-[9px] font-bold text-paper">
                {index + 1}
              </span>
              {chosen || discarded ? (
                <span
                  className={cx(
                    'absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-full text-card ring-2 ring-card',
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
                'mt-1 block w-full truncate text-[10px] font-semibold leading-tight',
                discarded && 'text-faint line-through',
              )}
            >
              {item.name}
            </span>
            <span className="num block w-full truncate text-[9.5px] leading-tight text-muted">
              {price > 0 ? money(price, currency) : 'sin precio'}
            </span>
          </button>
        )
      })}

      <button
        type="button"
        onClick={commands.addItem}
        className="flex min-h-[96px] w-[76px] shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-line-strong text-muted transition-colors hover:border-ink hover:text-ink"
      >
        <Plus className="size-4" />
        <span className="px-1 text-center text-[10px] font-semibold leading-tight">
          Agregar objeto
        </span>
      </button>
    </div>
  )
}
