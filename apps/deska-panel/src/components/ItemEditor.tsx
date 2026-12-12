import {
  currencyForSite,
  getFeeTable,
  type ItemCondition,
  type ItemSize,
  type RoomItem,
} from '@solva/shared'
import {
  ChevronRight,
  Loader2,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Trash2,
  Truck,
} from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { SIZE_HINT, SIZE_LABEL, SIZE_OPTIONS, STATUS_LABEL } from '../lib/constants'
import { money, relativeTime } from '../lib/format'
import { useStore } from '../lib/store'
import { ZoomableThumb } from './PhotoViewer'
import { Button, MoneyInput, Segmented, TextInput, cx } from './ui'

export const PRICE_INPUT_ID = 'room-price-input'

const SIZE_SHORT: Record<ItemSize, string> = { small: 'S', medium: 'M', large: 'L' }

const CONDITIONS: { value: ItemCondition; label: string }[] = [
  { value: 'used', label: 'Usado' },
  { value: 'new', label: 'Nuevo' },
]

type Appraisal = 'fresh' | 'stale' | 'missing'

/** Nombre, precio, tamaño y tasación: lo que alimenta la cuenta de abajo. */
export function ItemHeader({ item }: { item: RoomItem }) {
  const { state, commands } = useStore()
  const site = state.snapshot.ml.siteId
  const currency = currencyForSite(site)
  const size = state.sizes[item.id] ?? 'medium'
  const price = item.price ?? 0
  const index = state.snapshot.items.findIndex((candidate) => candidate.id === item.id)
  const evaluating = state.busy.includes(`evaluate:${item.id}`)
  const pending = state.snapshot.questions.filter((question) => question.status === 'pending').length

  const evaluation =
    state.evaluations[item.id] ??
    (state.snapshot.evaluation?.itemId === item.id ? state.snapshot.evaluation : null)

  let appraisal: Appraisal = 'missing'
  if (evaluation) {
    const shipping = evaluation.fees.find((fee) => fee.kind === 'shipping')?.amount
    // El server puede cobrar un envío real distinto al de la tabla: sólo en simulación
    // un envío distinto significa que cambió el tamaño.
    const sizeChanged =
      state.mode === 'mock' && shipping !== getFeeTable(site).ml.shippingPaidBySeller[size]
    appraisal =
      evaluation.currency !== currency || evaluation.suggestedPrice !== price || sizeChanged
        ? 'stale'
        : 'fresh'
  }

  const statusText = item.status === 'draft' ? 'Sin tasar' : STATUS_LABEL[item.status]
  const pendingText = pending === 1 ? '1 pregunta sin responder' : `${pending} preguntas sin responder`

  return (
    <section aria-label={`Detalle de ${item.name}`} className="space-y-3">
      <div className="flex items-center gap-2">
        <ZoomableThumb item={item} size="md" />
        <div className="min-w-0 flex-1">
          <DraftInput
            value={item.name}
            onCommit={(name) => commands.updateItem(item.id, { name })}
            label="Nombre del objeto"
            maxLength={160}
            required
            className="field-ghost display h-8 rounded-lg! px-2 text-[19px]"
          />
          <p className="truncate px-2 text-[13px] text-muted">
            <span className="num">{index + 1}</span> · {statusText}
          </p>
        </div>
        {pending > 0 ? (
          <button
            type="button"
            onClick={() => commands.setTab('inbox')}
            title={pendingText}
            aria-label={`${pendingText}. Ir a la bandeja`}
            className="num inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-bad-soft px-3 text-[14px] font-semibold text-bad transition-transform duration-150 active:scale-95"
          >
            <MessageSquare className="size-4" />
            {pending}
          </button>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <div
          className="min-w-0 flex-1"
          onKeyDown={(event) => {
            if (!(event.target instanceof HTMLInputElement)) return
            if (event.key === 'Enter') {
              event.target.blur()
              void commands.evaluate(item.id)
            }
            if (event.key === 'Escape') event.target.blur()
          }}
        >
          <MoneyInput
            id={PRICE_INPUT_ID}
            label="Precio"
            labelHidden
            value={price}
            currency={currency}
            onChange={(value) => commands.updateItem(item.id, { price: value })}
          />
        </div>
        <div
          className="flex shrink-0 items-center gap-1.5"
          title={`Tamaño para el envío. ${SIZE_LABEL[size]}: ${SIZE_HINT[size].toLowerCase()}`}
        >
          <Truck className="size-4 text-muted" aria-label="Envío" />
          <Segmented
            value={size}
            options={SIZE_OPTIONS.map((option) => ({ value: option, label: SIZE_SHORT[option] }))}
            onChange={(next) => commands.setSize(item.id, next)}
            size="md"
            className="[&>button]:w-8 [&>button]:justify-center [&>button]:px-0"
          />
        </div>
      </div>

      <div className="flex min-h-8 items-center gap-2 text-[14px] text-muted" aria-live="polite">
        {price <= 0 ? (
          <>
            <p className="min-w-0 truncate">Sin precio todavía.</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void commands.evaluate(item.id)}
              disabled={evaluating}
              className="ml-auto shrink-0"
            >
              {evaluating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              {evaluating ? 'Tasando…' : 'Tasar con IA'}
            </Button>
          </>
        ) : appraisal === 'fresh' && evaluation ? (
          <>
            <p className="num min-w-0 truncate" title={`Tasado ${relativeTime(evaluation.updatedAt)}`}>
              {evaluation.priceRange ? (
                <>
                  Rango{' '}
                  <span className="font-semibold text-ink">
                    {money(evaluation.priceRange.low, currency)} –{' '}
                    {money(evaluation.priceRange.high, currency)}
                  </span>
                </>
              ) : (
                'Tasación al día'
              )}
            </p>
            <button
              type="button"
              aria-label="Tasar de nuevo"
              title="Tasar de nuevo"
              disabled={evaluating}
              onClick={() => void commands.evaluate(item.id)}
              className="grid size-8 shrink-0 place-items-center rounded-full transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-90 disabled:opacity-50"
            >
              <RefreshCw className={cx('size-4', evaluating && 'animate-spin')} />
            </button>
          </>
        ) : (
          <>
            <p className="min-w-0 truncate">
              {appraisal === 'stale' ? 'Cambió el precio.' : 'Sin tasar.'}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void commands.evaluate(item.id)}
              disabled={evaluating}
              className="ml-auto shrink-0"
            >
              {evaluating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              {evaluating ? 'Tasando…' : 'Tasar con IA'}
            </Button>
          </>
        )}
      </div>
    </section>
  )
}

/** Decisión y detalles. Va debajo del comparador. */
export default function ItemEditor({ item }: { item: RoomItem }) {
  const { state, commands } = useStore()
  const [confirming, setConfirming] = useState<'discard' | 'remove' | null>(null)
  const decision = state.decisions[item.id] ?? 'pending'
  const locked =
    item.status === 'published' || item.status === 'publishing' || item.status === 'sold'

  return (
    <section aria-label={`Opciones de ${item.name}`} className="space-y-2">
      {confirming ? (
        <div
          role="alertdialog"
          aria-label={confirming === 'discard' ? 'Confirmar descarte' : 'Confirmar borrado'}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setConfirming(null)
          }}
          className="pop flex items-center gap-2 rounded-2xl bg-bad-soft py-2 pl-4 pr-2"
        >
          <p className="min-w-0 flex-1 text-[14px] font-semibold leading-snug text-bad">
            {confirming === 'discard' ? '¿No lo vendés?' : '¿Lo borrás?'}
          </p>
          <Button variant="ghost" autoFocus onClick={() => setConfirming(null)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirming(null)
              if (confirming === 'discard') commands.decide(item.id, 'discarded')
              else commands.removeItem(item.id)
            }}
          >
            {confirming === 'discard' ? 'Descartar' : 'Borrar'}
          </Button>
        </div>
      ) : decision === 'discarded' ? (
        <div className="flex items-center gap-2 rounded-2xl bg-paper-2 py-2 pl-4 pr-2">
          <p className="mr-auto text-[14px] text-muted">Descartado</p>
          <Button variant="ghost" onClick={() => setConfirming('remove')}>
            <Trash2 className="size-4" /> Borrar
          </Button>
          <Button variant="primary" onClick={() => commands.decide(item.id, 'pending')}>
            Recuperar
          </Button>
        </div>
      ) : null}

      <div className="relative">
        <details className="group">
          <summary className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-xl px-1 text-[14px] font-semibold text-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-90" />
            Detalles
          </summary>
          <div className="reveal mt-1 space-y-2">
            <div className="flex items-center gap-2">
              <DraftInput
                value={item.brand ?? ''}
                onCommit={(brand) => commands.updateItem(item.id, { brand })}
                label="Marca"
                placeholder="Marca"
                maxLength={80}
                className="min-w-0 flex-1"
              />
              <Segmented
                value={item.condition}
                options={CONDITIONS}
                onChange={(condition) => commands.updateItem(item.id, { condition })}
                size="md"
                className="shrink-0"
              />
            </div>
            <textarea
              aria-label="Notas para el comprador"
              value={item.notes ?? ''}
              maxLength={2000}
              rows={3}
              onChange={(event) => commands.updateItem(item.id, { notes: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') event.currentTarget.blur()
              }}
              placeholder="Notas para el comprador"
              className="field block w-full resize-none px-3 py-2.5 text-[15px] leading-snug outline-none placeholder:text-faint"
            />
          </div>
        </details>
        {decision !== 'discarded' && !confirming ? (
          <button
            type="button"
            disabled={locked}
            title={locked ? 'Ya está publicado o vendido: no se puede descartar.' : 'No venderlo'}
            onClick={() => setConfirming('discard')}
            className="absolute right-0 top-0.5 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-muted transition-[background-color,color,transform] duration-150 hover:bg-bad-soft hover:text-bad active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="size-4" /> Descartar
          </button>
        ) : null}
      </div>
    </section>
  )
}

/**
 * El store normaliza el nombre en cada cambio (recorta espacios y rechaza vacío),
 * así que un input controlado directo no deja escribir un espacio. Se confirma al salir.
 */
function DraftInput({
  value,
  onCommit,
  label,
  required,
  className,
  placeholder,
  maxLength,
}: {
  value: string
  onCommit: (value: string) => void
  label: string
  required?: boolean
  className?: string
  placeholder?: string
  maxLength: number
}) {
  const [draft, setDraft] = useState(value)
  const cancelled = useRef(false)

  useEffect(() => setDraft(value), [value])

  const commit = () => {
    const next = draft.trim()
    if (cancelled.current || (required && !next)) setDraft(value)
    else if (next !== value) onCommit(next)
    cancelled.current = false
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      cancelled.current = true
      event.currentTarget.blur()
    }
  }

  return (
    <TextInput
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={className}
    />
  )
}
