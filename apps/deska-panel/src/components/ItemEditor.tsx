import {
  currencyForSite,
  getFeeTable,
  type ItemCondition,
  type ItemSize,
  type RoomItem,
} from '@vendetodo/shared'
import {
  ChevronRight,
  Handshake,
  Loader2,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Store,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { SIZE_HINT, SIZE_LABEL, SIZE_OPTIONS, STATUS_LABEL } from '../lib/constants'
import { money, relativeTime } from '../lib/format'
import { useStore } from '../lib/store'
import { ZoomableThumb } from './PhotoViewer'
import { Button, Field, MoneyInput, Segmented, TextInput, cx } from './ui'

export const PRICE_INPUT_ID = 'room-price-input'

const SIZE_SHORT: Record<ItemSize, string> = { small: 'S', medium: 'M', large: 'L' }

const CONDITIONS: { value: ItemCondition; label: string }[] = [
  { value: 'used', label: 'Usado' },
  { value: 'new', label: 'Nuevo' },
]

const CONDITION_LABEL: Record<ItemCondition, string> = { used: 'Usado', new: 'Nuevo' }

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

  return (
    <section aria-label={`Detalle de ${item.name}`} className="space-y-2">
      <div className="flex items-center gap-2.5">
        <ZoomableThumb item={item} />
        <div className="min-w-0 flex-1">
          <DraftInput
            value={item.name}
            onCommit={(name) => commands.updateItem(item.id, { name })}
            label="Nombre del objeto"
            maxLength={160}
            required
            className="field-ghost display -ml-2 h-6 rounded-md! px-2 text-[15px]"
          />
          <div className="flex items-center gap-2">
            <p className="truncate text-[11px] text-muted">
              Objeto {index + 1}
              {item.status !== 'draft' ? ` · ${STATUS_LABEL[item.status]}` : ''}
            </p>
            {pending > 0 ? (
              <button
                type="button"
                onClick={() => commands.setTab('inbox')}
                className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-bad-soft px-2 py-0.5 text-[11px] font-semibold text-bad transition-transform duration-150 active:scale-95"
              >
                <MessageSquare className="size-3" />
                {pending === 1 ? '1 pregunta sin responder' : `${pending} preguntas sin responder`}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div
          className="min-w-0 flex-1"
          onKeyDown={(event) => {
            if (!(event.target instanceof HTMLInputElement)) return
            if (event.key === 'Enter') {
              event.target.blur()
              if (price > 0) void commands.evaluate(item.id)
            }
            if (event.key === 'Escape') event.target.blur()
          }}
        >
          <MoneyInput
            id={PRICE_INPUT_ID}
            label="Precio"
            value={price}
            currency={currency}
            onChange={(value) => commands.updateItem(item.id, { price: value })}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5" title={`${SIZE_LABEL[size]}: ${SIZE_HINT[size].toLowerCase()}`}>
          <span className="label">Envío</span>
          <Segmented
            value={size}
            options={SIZE_OPTIONS.map((option) => ({ value: option, label: SIZE_SHORT[option] }))}
            onChange={(next) => commands.setSize(item.id, next)}
            className="[&>button]:w-7 [&>button]:justify-center [&>button]:px-0"
          />
        </div>
      </div>

      <div className="flex min-h-6 items-center gap-2 text-[11.5px] text-muted" aria-live="polite">
        {price <= 0 ? (
          <p>Poné un precio para tasarlo.</p>
        ) : appraisal === 'fresh' && evaluation ? (
          <>
            <p className="num min-w-0 truncate" title={`Tasado ${relativeTime(evaluation.updatedAt)}`}>
              {evaluation.priceRange ? (
                <>
                  Se vende entre{' '}
                  <strong className="font-semibold text-ink">
                    {money(evaluation.priceRange.low, currency)}
                  </strong>{' '}
                  y{' '}
                  <strong className="font-semibold text-ink">
                    {money(evaluation.priceRange.high, currency)}
                  </strong>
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
              className="grid size-6 shrink-0 place-items-center rounded-full transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-90 disabled:opacity-50"
            >
              <RefreshCw className={cx('size-3.5', evaluating && 'animate-spin')} />
            </button>
          </>
        ) : (
          <>
            <p>{appraisal === 'stale' ? 'La tasación quedó vieja.' : 'Todavía sin tasar.'}</p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void commands.evaluate(item.id)}
              disabled={evaluating}
              className="ml-auto h-6! shrink-0"
            >
              {evaluating ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              {evaluating ? 'Tasando' : 'Tasar'}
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
  const listed = item.status === 'published' || item.status === 'publishing'
  const locked = listed || item.status === 'sold'

  const choose = (next: 'sell_ml' | 'sell_direct') =>
    commands.decide(item.id, decision === next ? 'pending' : next)

  return (
    <section aria-label={`Opciones de ${item.name}`} className="space-y-2">
      {confirming ? (
        <div
          role="alertdialog"
          aria-label={confirming === 'discard' ? 'Confirmar descarte' : 'Confirmar borrado'}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setConfirming(null)
          }}
          className="pop flex items-center gap-1.5 rounded-2xl bg-bad-soft py-1.5 pl-3.5 pr-1.5"
        >
          <p className="min-w-0 flex-1 text-[12px] font-semibold leading-snug text-bad">
            {confirming === 'discard' ? '¿No vas a venderlo?' : '¿Borrarlo de la lista?'}
          </p>
          <Button variant="ghost" size="sm" autoFocus onClick={() => setConfirming(null)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            size="sm"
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
        <div className="flex items-center gap-1.5">
          <p className="mr-auto text-[12px] text-muted">Descartado: no se vende.</p>
          <Button variant="ghost" size="sm" onClick={() => setConfirming('remove')}>
            <Trash2 className="size-3.5" /> Borrar
          </Button>
          <Button variant="secondary" size="sm" onClick={() => commands.decide(item.id, 'pending')}>
            Recuperar
          </Button>
        </div>
      ) : (
        <div role="group" aria-label="Qué hacés con este objeto" className="flex gap-1.5">
          <DecisionButton
            pressed={decision === 'sell_ml'}
            onClick={() => choose('sell_ml')}
            icon={Store}
            label="Vender en ML"
          />
          <DecisionButton
            pressed={decision === 'sell_direct'}
            onClick={() => choose('sell_direct')}
            icon={Handshake}
            label="Mano a mano"
          />
          <button
            type="button"
            disabled={locked}
            title={locked ? 'Ya está publicado o vendido: no se puede descartar.' : 'No venderlo'}
            aria-label="Descartar"
            onClick={() => setConfirming('discard')}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-muted transition-[background-color,color,transform] duration-150 hover:bg-bad-soft hover:text-bad active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="size-3.5" /> Descartar
          </button>
        </div>
      )}

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg py-0.5 text-[12px] transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 shrink-0 text-muted transition-transform duration-200 group-open:rotate-90" />
          <span className="shrink-0 font-semibold">Más detalles</span>
          <span className="min-w-0 truncate text-faint group-open:hidden">
            {[CONDITION_LABEL[item.condition], item.brand, item.notes].filter(Boolean).join(' · ')}
          </span>
        </summary>
        <div className="reveal mt-2 space-y-3">
          <div className="flex items-center gap-2">
            <DraftInput
              value={item.brand ?? ''}
              onCommit={(brand) => commands.updateItem(item.id, { brand })}
              label="Marca"
              placeholder="Marca (opcional)"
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
            placeholder="Notas para el comprador: detalles, accesorios, medidas"
            className="field block w-full resize-none px-3 py-2.5 text-[12.5px] leading-snug outline-none placeholder:text-faint"
          />
        </div>
      </details>
    </section>
  )
}

function DecisionButton({
  pressed,
  onClick,
  icon: Icon,
  label,
}: {
  pressed: boolean
  onClick: () => void
  icon: typeof Store
  label: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        'inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97]',
        pressed
          ? 'bg-ink text-paper'
          : 'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--vt-paper-2)_82%,var(--vt-ink))]',
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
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
