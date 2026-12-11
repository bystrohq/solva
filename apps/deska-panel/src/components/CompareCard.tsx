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
  /** Lo que resta (o suma, para el precio) en cada canal. `null` = no aplica. */
  ml: number | null
  direct: number | null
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
  const otherFees = ml.fees
    .filter((fee) => fee.kind === 'fixed' || fee.kind === 'tax' || fee.kind === 'other')
    .reduce((sum, fee) => sum + fee.amount, 0)

  const lines: Line[] = [
    { label: 'Precio', ml: price, direct: price },
    {
      label: `Comisión ${pct(table.ml.commissionRate * 100)}`,
      ml: negate(feeAmount('commission')),
      direct: null,
    },
    {
      label: `Cuotas ${pct(table.ml.installmentsRate * 100)}`,
      ml: negate(feeAmount('installments')),
      direct: null,
    },
    { label: 'Envío', ml: negate(feeAmount('shipping')), direct: null },
    { label: 'Embalaje', ml: negate(ml.extra), direct: null },
    { label: `Regateo ${pct(state.settings.directHagglePct)}`, ml: null, direct: negate(direct.extra) },
  ]
  if (otherFees > 0) lines.splice(5, 0, { label: 'Otros cargos', ml: -otherFees, direct: null })

  const winnerTag = goal === 'speed' ? 'Más rápido' : 'Te conviene'

  return (
    <section
      aria-label="Comparador: Mercado Libre contra mano a mano"
      className="rounded-2xl bg-card p-3 shadow-panel"
    >
      <header className="flex items-center gap-2">
        <h3 className="text-[12px] font-semibold">¿Dónde venderlo?</h3>
        <Segmented
          value={goal}
          options={GOALS}
          onChange={(next) => commands.setSettings({ goal: next })}
          className="ml-auto"
        />
      </header>

      {price <= 0 ? (
        <div className="px-2 py-7 text-center">
          <p className="display text-[18px] leading-tight">Poné un precio y hacemos la cuenta</p>
          <p className="mx-auto mt-1.5 max-w-[32ch] text-[12px] leading-snug text-muted">
            Vas a ver cuánto te queda en Mercado Libre y cuánto mano a mano.
          </p>
          <Button
            variant="primary"
            className="mt-4"
            onClick={() => document.getElementById(PRICE_INPUT_ID)?.focus()}
          >
            Poner precio
          </Button>
        </div>
      ) : (
        <>
          <p
            key={`${comparison.headline}-${goal}`}
            aria-live="polite"
            className="display fade mt-2 text-[16px] leading-[1.2]"
          >
            {comparison.delta === 0 && goal === 'money'
              ? 'Los dos caminos te dejan lo mismo'
              : comparison.headline}
          </p>
          <p className="num mt-0.5 text-[11.5px] leading-snug text-muted">{swing(comparison, goal)}</p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Channel
              name="Mercado Libre"
              pocket={ml.pocket}
              currency={currency}
              tag={winner === 'ml' ? winnerTag : null}
              note={
                ml.totalFees >= price
                  ? 'Los costos superan el precio'
                  : `ML se queda con el ${pct(Math.round((ml.totalFees / price) * 100))}`
              }
              bad
            />
            <Channel
              name="Mano a mano"
              pocket={direct.pocket}
              currency={currency}
              tag={winner === 'direct' ? winnerTag : null}
              note="Sin comisión ni envío"
            />
          </div>

          <Actions item={item} winner={winner} />
        </>
      )}

      <details className="group mt-1">
        <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg py-1 text-[12px] font-medium text-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 transition-transform duration-200 group-open:rotate-90" />
          Ver cómo se calcula
        </summary>
        <div className="reveal mt-2">
          {price > 0 ? (
            <dl className="rounded-2xl bg-paper px-3 py-2">
              <div className="flex items-baseline gap-2 pb-1 text-[11px] font-medium text-muted">
                <dt className="min-w-0 flex-1" />
                <dd className="m-0 w-[84px] text-right">ML</dd>
                <dd className="m-0 w-[84px] text-right">Mano a mano</dd>
              </div>
              {lines.map((line, index) => (
                <div key={line.label} className="flex items-baseline gap-2 py-[3px] text-[12px]">
                  <dt className="min-w-0 flex-1 truncate text-muted">{line.label}</dt>
                  <Amount value={line.ml} sign={index > 0} currency={currency} />
                  <Amount value={line.direct} sign={index > 0} currency={currency} />
                </div>
              ))}
              <div className="mt-1 flex items-baseline gap-2 pt-1.5 text-[12.5px] font-semibold">
                <dt className="min-w-0 flex-1">Te queda</dt>
                <dd className="num m-0 w-[84px] text-right">{money(ml.pocket, currency)}</dd>
                <dd className="num m-0 w-[84px] text-right">{money(direct.pocket, currency)}</dd>
              </div>
            </dl>
          ) : null}
          <p className="mt-2 text-[11.5px] leading-snug text-muted">
            Son estimaciones: comisión, cuotas y envío pueden variar según la categoría y tu
            cuenta. Embalaje ({money(ml.extra, currency)}) y regateo (
            {pct(state.settings.directHagglePct)}) son supuestos tuyos.{' '}
            <button
              type="button"
              onClick={commands.openSettings}
              className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-2"
            >
              Cambiarlos
            </button>
          </p>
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
  if (delta === 0) return 'La plata no cambia: elegí por comodidad.'
  const share = `${pct(Math.round(deltaPct))} del precio`
  if (goal === 'speed') {
    return moneyWinner === 'ml'
      ? `Y te deja ${money(delta, currency)} más que mano a mano.`
      : `Ir más rápido te cuesta ${money(delta, currency)} (${share}).`
  }
  return `Una diferencia del ${share}.`
}

function Amount({
  value,
  sign,
  currency,
}: {
  value: number | null
  sign: boolean
  currency: Comparison['currency']
}) {
  return (
    <dd className={cx('num m-0 w-[84px] text-right', value === null ? 'text-faint' : 'text-ink')}>
      {value === null ? '—' : `${sign ? '−' : ''}${money(Math.abs(value), currency)}`}
    </dd>
  )
}

function Channel({
  name,
  pocket,
  currency,
  tag,
  note,
  bad,
}: {
  name: string
  pocket: number
  currency: Comparison['currency']
  tag: string | null
  note: string
  bad?: boolean
}) {
  const total = money(pocket, currency)
  return (
    <div
      className={cx(
        'relative flex min-w-0 flex-col rounded-xl px-3 py-2 transition-colors duration-200',
        tag ? 'bg-accent-soft' : 'bg-paper-2',
      )}
    >
      {tag ? (
        <span className="pop absolute -top-2.5 right-3 inline-flex items-center gap-0.5 rounded-full bg-accent px-2 py-[3px] text-[10.5px] font-bold leading-none text-accent-ink shadow-panel">
          <Check className="size-2.5" strokeWidth={3.5} />
          {tag}
        </span>
      ) : null}
      <span className="truncate text-[12px] font-semibold">{name}</span>
      <span
        className={cx(
          'display num mt-1 block whitespace-nowrap leading-none',
          total.length > 11 ? 'text-[18px]' : 'text-[22px]',
        )}
      >
        {total}
      </span>
      <p className={cx('mt-1 text-[11px] leading-tight', bad ? 'text-bad' : 'text-good')}>{note}</p>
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
      <p className="mt-3 flex items-center gap-1.5 rounded-2xl bg-good-soft px-3.5 py-3 text-[13px] font-semibold text-good">
        <Check className="size-4" strokeWidth={3} /> Vendido. Buen negocio.
      </p>
    )
  }

  if (state.decisions[item.id] === 'discarded') {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-2xl bg-paper-2 py-1.5 pl-3.5 pr-1.5">
        <p className="mr-auto text-[12px] text-muted">Lo descartaste.</p>
        <Button variant="secondary" size="sm" onClick={() => commands.decide(item.id, 'pending')}>
          Quiero venderlo
        </Button>
      </div>
    )
  }

  if (item.status === 'published') {
    return (
      <div className="mt-3">
        <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-good">
          <Check className="size-3.5" strokeWidth={3} /> Publicado en Mercado Libre
        </p>
        <div className="flex gap-1.5">
          <Button
            variant="primary"
            size="lg"
            className="min-w-0 flex-1"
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
    <div className="mt-2 flex gap-1.5">
      {winner === 'ml'
        ? [publishButton(true), kitButton(false)]
        : [kitButton(true), publishButton(false)]}
    </div>
  )
}
