import { getFeeTable, type FeeKind, type RoomItem } from '@vendetodo/shared'
import { Check, ChevronRight, CircleDollarSign, Loader2, Pause, Send, Store } from 'lucide-react'
import { useMemo } from 'react'
import type { Comparison } from '../lib/compare'
import { money, pct } from '../lib/format'
import type { SalesGoal } from '../lib/model'
import { comparisonFor, useStore } from '../lib/store'
import { PRICE_INPUT_ID } from './ItemEditor'
import { Button, Segmented, cx } from './ui'

const GOALS: { value: SalesGoal; label: string }[] = [
  { value: 'money', label: 'Más plata' },
  { value: 'speed', label: 'Más rápido' },
]

interface Line {
  label: string
  /** `null` = ese costo no existe en el canal. */
  amount: number | null
}

/** Cuánto queda en el bolsillo por cada canal, lado a lado. */
export default function CompareCard({ item }: { item: RoomItem }) {
  const { state, commands } = useStore()
  const comparison = useMemo(
    () => comparisonFor(state, item),
    // `comparisonFor` sólo lee estas partes del estado.
    [item, state.evaluations, state.sizes, state.settings, state.snapshot.ml.siteId],
  )
  const { ml, direct, price, currency, winner } = comparison
  const goal = state.settings.goal

  const feeAmount = (kind: FeeKind): number | null =>
    ml.fees.find((fee) => fee.kind === kind)?.amount ?? null
  const table = getFeeTable(state.snapshot.ml.siteId)

  const mlLines: Line[] = [
    { label: 'Precio', amount: price },
    {
      label: `Comisión ${pct(table.ml.commissionRate * 100)}`,
      amount: negate(feeAmount('commission')),
    },
    {
      label: `Cuotas ${pct(table.ml.installmentsRate * 100)}`,
      amount: negate(feeAmount('installments')),
    },
    { label: 'Envío', amount: negate(feeAmount('shipping')) },
    { label: 'Embalaje', amount: negate(ml.extra) },
  ]
  const otherFees = ml.fees
    .filter((fee) => fee.kind === 'fixed' || fee.kind === 'tax' || fee.kind === 'other')
    .reduce((sum, fee) => sum + fee.amount, 0)
  if (otherFees > 0) mlLines.push({ label: 'Otros cargos', amount: -otherFees })

  const directLines: Line[] = [
    { label: 'Precio', amount: price },
    { label: 'Comisión', amount: null },
    { label: 'Cuotas', amount: null },
    { label: 'Envío', amount: null },
    { label: `Regateo ${pct(state.settings.directHagglePct)}`, amount: negate(direct.extra) },
  ]
  if (otherFees > 0) directLines.push({ label: 'Otros cargos', amount: null })

  const winnerTag = goal === 'speed' ? 'Más rápido' : 'Te conviene'

  return (
    <section
      aria-label="Comparador: Mercado Libre contra mano a mano"
      className="rounded-[14px] border border-line-strong bg-card shadow-panel"
    >
      <header className="flex items-center gap-2 px-3 pt-2.5">
        <h3 className="label">¿Dónde venderlo?</h3>
        <Segmented
          value={goal}
          options={GOALS}
          onChange={(next) => commands.setSettings({ goal: next })}
          className="ml-auto"
        />
      </header>

      {price <= 0 ? (
        <div className="px-3 py-6 text-center">
          <p className="display text-[18px] leading-tight">Ponele un precio y hacemos la cuenta</p>
          <p className="mx-auto mt-1 max-w-[34ch] text-[11px] leading-snug text-muted">
            Vas a ver cuánto te queda publicando en Mercado Libre y cuánto vendiendo mano a mano.
          </p>
          <Button
            variant="primary"
            className="mt-3"
            onClick={() => document.getElementById(PRICE_INPUT_ID)?.focus()}
          >
            Poner precio
          </Button>
        </div>
      ) : (
        <>
          <div className="px-3 pt-2" aria-live="polite">
            <p className="display text-[19px] leading-[1.18]">
              <span className="box-decoration-clone bg-[linear-gradient(transparent_64%,color-mix(in_srgb,var(--vt-accent)_55%,transparent)_64%)] px-0.5">
                {comparison.delta === 0 && goal === 'money'
                  ? 'Los dos caminos te dejan lo mismo'
                  : comparison.headline}
              </span>
            </p>
            <p className="num mt-1 text-[11px] leading-snug text-muted">{swing(comparison, goal)}</p>
          </div>

          <div className="grid grid-cols-2 gap-2 px-3 pt-3">
            <Channel
              name="Mercado Libre"
              netLabel="Neto ML"
              pocket={ml.pocket}
              currency={currency}
              lines={mlLines}
              tag={winner === 'ml' ? winnerTag : null}
              footnote={
                ml.totalFees >= price
                  ? 'Los costos superan el precio'
                  : `ML se queda con el ${pct(Math.round((ml.totalFees / price) * 100))}`
              }
              bad
            />
            <Channel
              name="Mano a mano"
              netLabel="Neto mano a mano"
              pocket={direct.pocket}
              currency={currency}
              lines={directLines}
              tag={winner === 'direct' ? winnerTag : null}
              footnote="Sin comisión ni envío"
            />
          </div>

          <Actions item={item} winner={winner} />
        </>
      )}

      <details className="group mt-2.5 border-t border-line px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
          Cómo lo calculamos
        </summary>
        <div className="mt-1.5 space-y-1.5 text-[11px] leading-snug text-muted">
          <p>
            <strong className="font-semibold text-ink">Mercado Libre:</strong> precio − comisión −
            cuotas − envío − embalaje y viaje.
          </p>
          <p>
            <strong className="font-semibold text-ink">Mano a mano:</strong> precio − regateo
            esperado.
          </p>
          <p>
            Comisión, cuotas y envío son estimaciones configurables, no la tarifa oficial: pueden
            cambiar según la categoría y tu cuenta. El embalaje ({money(ml.extra, currency)}) y el
            regateo ({pct(state.settings.directHagglePct)}) son supuestos tuyos. Los montos se
            redondean.
          </p>
          <button
            type="button"
            onClick={commands.openSettings}
            className="font-semibold text-ink underline decoration-dotted underline-offset-2"
          >
            Cambiar mis supuestos en Ajustes
          </button>
        </div>
      </details>
    </section>
  )
}

function negate(amount: number | null): number | null {
  return amount === null || amount === 0 ? null : -amount
}

function swing(comparison: Comparison, goal: SalesGoal): string {
  const { delta, deltaPct, moneyWinner, currency } = comparison
  if (delta === 0) return 'Elegí por comodidad: la plata no cambia.'
  const amount = `${money(delta, currency)} (${pct(Math.round(deltaPct))} del precio)`
  if (goal === 'speed') {
    return moneyWinner === 'ml'
      ? `Y además ganás ${amount} frente a mano a mano.`
      : `Por ir más rápido perdés ${amount} frente a mano a mano.`
  }
  return moneyWinner === 'ml'
    ? `Publicando en Mercado Libre ganás ${amount}.`
    : `Si lo publicás en Mercado Libre perdés ${amount}.`
}

function Channel({
  name,
  netLabel,
  pocket,
  currency,
  lines,
  tag,
  footnote,
  bad,
}: {
  name: string
  netLabel: string
  pocket: number
  currency: Comparison['currency']
  lines: Line[]
  tag: string | null
  footnote: string
  bad?: boolean
}) {
  const total = money(pocket, currency)
  return (
    <div
      className={cx(
        'relative flex min-w-0 flex-col rounded-[11px] border-2 px-2.5 pb-2 pt-2.5',
        tag ? 'border-accent bg-accent-soft/50' : 'border-line bg-paper/60',
      )}
    >
      {tag ? (
        <span className="absolute -top-2 right-2 inline-flex items-center gap-0.5 rounded-full bg-accent px-1.5 py-[2px] text-[9px] font-bold uppercase tracking-[0.06em] text-accent-ink">
          <Check className="size-2.5" strokeWidth={3.5} />
          {tag}
        </span>
      ) : null}
      <span className="truncate text-[11px] font-semibold">{name}</span>
      <span
        className={cx(
          'display num mt-1 block whitespace-nowrap leading-none',
          total.length > 11 ? 'text-[21px]' : 'text-[27px]',
        )}
      >
        {total}
      </span>
      <span className="label mt-1 block truncate">{netLabel}</span>
      <dl className="mt-2 border-t border-line-strong/60 pt-1">
        {lines.map((line, index) => (
          <div
            key={line.label}
            className="flex items-baseline justify-between gap-1 py-[2px] text-[10.5px]"
          >
            <dt className="truncate text-muted">{line.label}</dt>
            <dd className={cx('num shrink-0', line.amount === null ? 'text-faint' : 'text-ink')}>
              {line.amount === null
                ? '—'
                : `${index > 0 ? '−' : ''}${money(Math.abs(line.amount), currency)}`}
            </dd>
          </div>
        ))}
      </dl>
      <p
        className={cx(
          'mt-auto border-t border-line-strong/60 pt-1.5 text-[10px] font-semibold leading-tight',
          bad ? 'text-bad' : 'text-good',
        )}
      >
        {footnote}
      </p>
    </div>
  )
}

function Actions({ item, winner }: { item: RoomItem; winner: 'ml' | 'direct' }) {
  const { state, commands } = useStore()
  const publishing =
    state.busy.includes(`publish:${item.id}`) || item.status === 'publishing'
  const delisting = state.busy.includes(`delist:${item.id}`)

  if (item.status === 'sold') {
    return (
      <p className="mx-3 mt-2.5 flex items-center gap-1.5 rounded-[10px] bg-good-soft px-3 py-2.5 text-[12px] font-semibold text-good">
        <Check className="size-4" strokeWidth={3} /> Vendido. Buen negocio.
      </p>
    )
  }

  if (state.decisions[item.id] === 'discarded') {
    return (
      <div className="mx-3 mt-2.5 flex items-center gap-2 rounded-[10px] bg-paper-2 py-1.5 pl-3 pr-1.5">
        <p className="mr-auto text-[11px] text-muted">Lo descartaste.</p>
        <Button variant="secondary" size="sm" onClick={() => commands.decide(item.id, 'pending')}>
          Quiero venderlo
        </Button>
      </div>
    )
  }

  if (item.status === 'published') {
    return (
      <div className="px-3 pt-2.5">
        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-good">
          <Check className="size-3.5" strokeWidth={3} /> Ya está publicado en Mercado Libre
        </p>
        <div className="flex gap-1.5">
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            disabled={delisting}
            onClick={() => void commands.markSold(item.id)}
          >
            <CircleDollarSign className="size-4" /> Ya lo vendí
          </Button>
          <Button
            variant="secondary"
            size="lg"
            disabled={delisting}
            onClick={() => void commands.delist(item.id, 'pause')}
          >
            <Pause className="size-3.5" /> Pausar
          </Button>
          <Button variant="secondary" size="lg" onClick={() => commands.openKit(item.id)}>
            <Send className="size-3.5" /> Kit FB/WA
          </Button>
        </div>
      </div>
    )
  }

  const publishButton = (primary: boolean) => (
    <Button
      key="publish"
      variant={primary ? 'primary' : 'secondary'}
      size="lg"
      className={primary ? 'min-w-0 flex-1' : 'shrink-0'}
      disabled={publishing}
      onClick={() => void commands.publish(item.id)}
    >
      {publishing ? <Loader2 className="size-4 animate-spin" /> : <Store className="size-4" />}
      {publishing
        ? 'Publicando…'
        : primary
          ? item.status === 'paused'
            ? 'Reactivar en Mercado Libre'
            : 'Publicar en Mercado Libre'
          : 'Publicar en ML'}
    </Button>
  )

  const kitButton = (primary: boolean) => (
    <Button
      key="kit"
      variant={primary ? 'primary' : 'secondary'}
      size="lg"
      className={primary ? 'min-w-0 flex-1' : 'shrink-0'}
      onClick={() => commands.openKit(item.id)}
    >
      <Send className="size-4" />
      {primary ? 'Abrir kit FB/WA' : 'Kit FB/WA'}
    </Button>
  )

  return (
    <div className="flex gap-1.5 px-3 pt-2.5">
      {winner === 'ml'
        ? [publishButton(true), kitButton(false)]
        : [kitButton(true), publishButton(false)]}
    </div>
  )
}
