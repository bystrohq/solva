import {
  currencyForSite,
  getFeeTable,
  type ItemCondition,
  type ItemSize,
  type RoomItem,
} from '@vendetodo/shared'
import { ChevronRight, Handshake, Loader2, Package, Sparkles, Store, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { SIZE_HINT, SIZE_LABEL, SIZE_OPTIONS, STATUS_LABEL } from '../lib/constants'
import { money, relativeTime } from '../lib/format'
import { useStore } from '../lib/store'
import { Button, Chip, CropImage, Field, MoneyInput, Segmented, TextInput, cx } from './ui'

export const PRICE_INPUT_ID = 'room-price-input'

const SIZE_SHORT: Record<ItemSize, string> = { small: 'S', medium: 'M', large: 'L' }

const CONDITIONS: { value: ItemCondition; label: string }[] = [
  { value: 'used', label: 'Usado' },
  { value: 'new', label: 'Nuevo' },
]

type Appraisal = 'fresh' | 'stale' | 'missing'

export default function ItemEditor({ item }: { item: RoomItem }) {
  const { state, commands } = useStore()
  const [confirming, setConfirming] = useState<'discard' | 'remove' | null>(null)
  const site = state.snapshot.ml.siteId
  const currency = currencyForSite(site)
  const size = state.sizes[item.id] ?? 'medium'
  const decision = state.decisions[item.id] ?? 'pending'
  const price = item.price ?? 0
  const evaluating = state.busy.includes(`evaluate:${item.id}`)
  const listed = item.status === 'published' || item.status === 'publishing'
  const locked = listed || item.status === 'sold'
  const index = state.snapshot.items.findIndex((candidate) => candidate.id === item.id)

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

  const choose = (next: 'sell_ml' | 'sell_direct') =>
    commands.decide(item.id, decision === next ? 'pending' : next)

  return (
    <section
      aria-label={`Detalle de ${item.name}`}
      className="rounded-[14px] border border-line bg-card p-3 shadow-panel"
    >
      <div className="flex gap-3">
        <div className="relative size-[92px] shrink-0 overflow-hidden rounded-[10px] border border-line bg-paper-2">
          {state.photo && item.bbox ? (
            <CropImage
              photo={state.photo}
              bbox={item.bbox}
              mode="square"
              alt={`Recorte de ${item.name}`}
              className="w-full"
            />
          ) : (
            <span className="grid size-full place-items-center text-faint">
              <Package className="size-6" strokeWidth={1.6} />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="label">Objeto {index + 1}</span>
            {item.status !== 'draft' ? (
              <Chip
                tone={locked ? 'good' : item.status === 'error' ? 'bad' : 'neutral'}
                className="ml-auto"
              >
                {STATUS_LABEL[item.status]}
              </Chip>
            ) : null}
          </div>
          <DraftInput
            value={item.name}
            onCommit={(name) => commands.updateItem(item.id, { name })}
            label="Nombre del objeto"
            maxLength={160}
            required
            className="display mt-0.5 h-7! rounded-none! border-x-0 border-t-0 border-transparent! bg-transparent! px-0! text-[17px]! hover:border-line-strong! focus:border-ink!"
          />
          <div className="mt-1.5 flex items-center gap-1.5">
            <DraftInput
              value={item.brand ?? ''}
              onCommit={(brand) => commands.updateItem(item.id, { brand })}
              label="Marca"
              placeholder="Marca (opcional)"
              maxLength={80}
              className="h-8 min-w-0 flex-1"
            />
            <Segmented
              value={item.condition}
              options={CONDITIONS}
              onChange={(condition) => commands.updateItem(item.id, { condition })}
              className="shrink-0"
            />
          </div>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-[1fr_auto] items-start gap-2.5">
        <Field label="Precio estimado" htmlFor={PRICE_INPUT_ID}>
          <div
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
              value={price}
              currency={currency}
              onChange={(value) => commands.updateItem(item.id, { price: value })}
            />
          </div>
        </Field>
        <Field label="Tamaño de envío">
          <Segmented
            value={size}
            options={SIZE_OPTIONS.map((option) => ({ value: option, label: SIZE_SHORT[option] }))}
            onChange={(next) => commands.setSize(item.id, next)}
            className="[&>button]:w-9 [&>button]:justify-center"
          />
        </Field>
      </div>
      <p className="mt-1 text-right text-[10px] leading-snug text-muted">
        {SIZE_LABEL[size]}: {SIZE_HINT[size].toLowerCase()}
      </p>

      <div
        className={cx(
          'mt-2 flex items-center gap-2 rounded-[10px] border px-2.5 py-1.5',
          appraisal === 'fresh'
            ? 'border-good/25 bg-good-soft'
            : appraisal === 'stale'
              ? 'border-accent bg-accent-soft'
              : 'border-line bg-paper-2/60',
        )}
      >
        <p className="min-w-0 flex-1 text-[10.5px] leading-snug" aria-live="polite">
          {appraisal === 'fresh' && evaluation ? (
            <>
              <strong className="font-semibold">Tasado {relativeTime(evaluation.updatedAt)}.</strong>{' '}
              {evaluation.priceRange
                ? `Suele venderse entre ${money(evaluation.priceRange.low, currency)} y ${money(
                    evaluation.priceRange.high,
                    currency,
                  )}.`
                : null}
            </>
          ) : appraisal === 'stale' ? (
            <>
              <strong className="font-semibold">Tasación desactualizada.</strong> Cambió el precio o
              el tamaño.
            </>
          ) : price > 0 ? (
            <>
              <strong className="font-semibold">Sin tasación al día.</strong> Tasalo para ver en
              cuánto suele venderse.
            </>
          ) : (
            <>
              <strong className="font-semibold">Falta el precio.</strong> Poné cuánto creés que
              vale.
            </>
          )}
        </p>
        <Button
          variant={appraisal === 'fresh' ? 'ghost' : 'secondary'}
          size="sm"
          onClick={() => void commands.evaluate(item.id)}
          disabled={evaluating || price <= 0}
          className="shrink-0"
        >
          {evaluating ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          {evaluating ? 'Tasando' : appraisal === 'fresh' ? 'Tasar de nuevo' : 'Tasar'}
        </Button>
      </div>

      {confirming ? (
        <div
          role="alertdialog"
          aria-label={confirming === 'discard' ? 'Confirmar descarte' : 'Confirmar borrado'}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setConfirming(null)
          }}
          className="mt-2 flex items-center gap-1.5 rounded-[10px] border border-bad/30 bg-bad-soft py-1 pl-2.5 pr-1"
        >
          <p className="min-w-0 flex-1 text-[11px] font-semibold leading-snug text-bad">
            {confirming === 'discard' ? '¿No vas a venderlo?' : '¿Borrarlo de la lista?'}
          </p>
          <Button variant="secondary" size="sm" autoFocus onClick={() => setConfirming(null)}>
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
            {confirming === 'discard' ? 'Sí, descartar' : 'Sí, borrar'}
          </Button>
        </div>
      ) : decision === 'discarded' ? (
        <div className="mt-2 flex items-center gap-1.5">
          <p className="mr-auto text-[11px] text-muted">Descartado: no se vende.</p>
          <Button variant="ghost" size="sm" onClick={() => setConfirming('remove')}>
            <Trash2 className="size-3.5" /> Borrar
          </Button>
          <Button variant="secondary" size="sm" onClick={() => commands.decide(item.id, 'pending')}>
            Recuperar
          </Button>
        </div>
      ) : (
        <div role="group" aria-label="Qué hacés con este objeto" className="mt-2 flex gap-1.5">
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
            title={
              locked ? 'Ya está publicado o vendido: no se puede descartar.' : 'No venderlo'
            }
            onClick={() => setConfirming('discard')}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[9px] px-2 text-[11px] font-semibold text-muted transition-colors hover:bg-bad-soft hover:text-bad disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="size-3.5" /> Descartar
          </button>
        </div>
      )}

      <details className="group mt-2 border-t border-line pt-1.5">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3 shrink-0 text-muted transition-transform group-open:rotate-90" />
          <span className="shrink-0 font-semibold">Notas para el comprador</span>
          <span className="min-w-0 truncate text-faint group-open:hidden">
            {item.notes ? item.notes : 'Detalles, accesorios, medidas'}
          </span>
        </summary>
        <textarea
          aria-label="Notas para el comprador"
          value={item.notes ?? ''}
          maxLength={2000}
          rows={3}
          onChange={(event) => commands.updateItem(item.id, { notes: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.currentTarget.blur()
          }}
          placeholder="Ej: tiene un raspón en la base. Incluye el cargador."
          className="mt-1.5 block w-full resize-none rounded-[9px] border border-line bg-card px-2.5 py-1.5 text-[12px] leading-snug outline-none placeholder:text-faint focus:border-line-strong"
        />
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
        'inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[9px] border text-[11px] font-semibold transition-colors',
        pressed
          ? 'border-ink bg-ink text-paper'
          : 'border-line-strong bg-card text-ink hover:bg-paper-2',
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
