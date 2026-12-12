import { getFeeTable, type FeeKind, type RoomItem } from '@solva/shared'
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Copy,
  ExternalLink,
  Loader2,
  Pause,
  Search,
  Send,
  Sparkles,
  Store,
} from 'lucide-react'
import { useMemo } from 'react'
import type { Comparison } from '../lib/compare'
import { money, pct } from '../lib/format'
import type { SalesGoal } from '../lib/model'
import { comparisonFor, useStore } from '../lib/store'
import { PRICE_INPUT_ID } from './ItemEditor'
import { Button, Chip, IconButton, Segmented, cx } from './ui'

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
  const decision = state.decisions[item.id] ?? 'pending'
  const choose = (next: 'sell_ml' | 'sell_direct') =>
    commands.decide(item.id, decision === next ? 'pending' : next)
  const costShare = price > 0 ? Math.round((ml.totalFees / price) * 100) : 0
  const evaluation =
    state.evaluations[item.id] ??
    (state.snapshot.evaluation?.itemId === item.id ? state.snapshot.evaluation : null)
  const meta = state.evalMeta[item.id] ?? null
  const evaluating = state.busy.includes(`evaluate:${item.id}`)
  const rationale = meta?.rationale ?? evaluation?.rationale
  const canOpenLinks = state.runtime !== 'deska'

  return (
    <section
      aria-label="Comparador: Mercado Libre contra mano a mano"
      className="compare rounded-[22px] bg-card p-4 shadow-panel"
    >
      <Segmented
        value={goal}
        options={GOALS}
        onChange={(next) => commands.setSettings({ goal: next })}
        className="mb-3"
      />
      {price <= 0 ? (
        <div className="px-2 py-6 text-center">
          <p className="display text-[19px] leading-tight">¿Cuánto vale?</p>
          <p className="mx-auto mt-1.5 max-w-[30ch] text-[14px] leading-snug text-muted">
            Buscamos comparables reales y calculamos cuánto te queda en cada canal.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="primary"
              size="lg"
              disabled={evaluating}
              onClick={() => void commands.evaluate(item.id)}
            >
              {evaluating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              {evaluating ? 'Tasando…' : 'Tasar con IA'}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => document.getElementById(PRICE_INPUT_ID)?.focus()}
            >
              Poner precio
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p
            key={`${comparison.headline}-${goal}`}
            aria-live="polite"
            className="display fade text-[18px] leading-[1.2]"
          >
            {comparison.delta === 0 && goal === 'money'
              ? 'Los dos caminos te dejan lo mismo'
              : comparison.headline}
          </p>
          {goal === 'speed' ? (
            <p className="num mt-1 text-[13px] leading-snug text-muted">{swing(comparison, goal)}</p>
          ) : null}

          {evaluation ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {meta && meta.comps.length > 0 ? (
                <Chip tone="info" icon={Search}>
                  Comparables web ({meta.comps.length})
                </Chip>
              ) : evaluation.comparableCount && evaluation.comparableCount > 0 ? (
                <Chip tone="neutral" icon={Search}>
                  Comparables ({evaluation.comparableCount})
                </Chip>
              ) : meta?.source === 'model' ? (
                <Chip tone="neutral" icon={Sparkles}>
                  Estimación IA
                </Chip>
              ) : null}

              {meta?.mlFeesConfirmed ? (
                <Chip tone="good" icon={CheckCircle2}>
                  Costos confirmados por ML
                </Chip>
              ) : (
                <Chip tone="neutral">Tabla oficial ML</Chip>
              )}
            </div>
          ) : null}

          <div role="group" aria-label="Dónde lo vendés" className="channel-grid mt-3">
            <Channel
              name="Mercado Libre"
              pocket={ml.pocket}
              currency={currency}
              winner={winner === 'ml' ? winnerTag : null}
              chosen={decision === 'sell_ml'}
              onChoose={() => choose('sell_ml')}
              note={ml.totalFees >= price ? 'Pierde plata' : `Costos ${pct(costShare)}`}
              tone="bad"
            />
            <Channel
              name="Mano a mano"
              pocket={direct.pocket}
              currency={currency}
              winner={winner === 'direct' ? winnerTag : null}
              chosen={decision === 'sell_direct'}
              onChoose={() => choose('sell_direct')}
              note="Sin costos"
              tone="good"
            />
          </div>

          <Actions item={item} winner={winner} />

          {meta && meta.comps.length > 0 ? (
            <div className="mt-3 rounded-2xl bg-paper px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 pb-1 text-[13px] font-medium text-muted">
                <span>Comparables encontrados</span>
                <span className="num">{meta.comps.length}</span>
              </div>
              <ul className="m-0 list-none space-y-1 p-0">
                {meta.comps.slice(0, 5).map((comp, index) => (
                  <li
                    key={`${comp.url ?? comp.title}-${index}`}
                    className="flex items-center gap-2 py-0.5 text-[14px]"
                  >
                    <span className="min-w-0 flex-1 truncate text-ink" title={comp.title}>
                      {comp.title}
                    </span>
                    <span className="num shrink-0 font-semibold text-ink">
                      {money(comp.price, comp.currency)}
                    </span>
                    {comp.url ? (
                      canOpenLinks ? (
                        <a
                          href={comp.url}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Abrir comparable: ${comp.title}`}
                          title="Abrir comparable"
                          className="grid size-7 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-paper-2 hover:text-ink"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      ) : (
                        <IconButton
                          label={`Copiar link de ${comp.title}`}
                          className="size-7!"
                          onClick={() => void commands.copy(comp.url ?? '', 'Link')}
                        >
                          <Copy className="size-3.5" />
                        </IconButton>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}

      <div className="mt-2">
        <details className="group">
          <summary className="flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-xl text-[14px] font-medium text-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform duration-200 group-open:rotate-90" />
            Cómo se calcula
          </summary>
          <div className="reveal mt-1">
            {price > 0 ? (
              <dl className="rounded-2xl bg-paper px-3.5 py-2.5">
                <div className="flex items-baseline gap-2 pb-1 text-[13px] font-medium text-muted">
                  <dt className="min-w-0 flex-1" />
                  <dd className="m-0 w-[84px] text-right">ML</dd>
                  <dd className="m-0 w-[84px] text-right">Mano</dd>
                </div>
                {lines.map((line, index) => (
                  <div key={line.label} className="flex items-baseline gap-2 py-[3px] text-[14px]">
                    <dt className="min-w-0 flex-1 truncate text-muted">{line.label}</dt>
                    <Amount value={line.ml} sign={index > 0} currency={currency} />
                    <Amount value={line.direct} sign={index > 0} currency={currency} />
                  </div>
                ))}
                <div className="mt-1 flex items-baseline gap-2 pt-1.5 text-[14px] font-semibold">
                  <dt className="min-w-0 flex-1">Te queda</dt>
                  <dd className="num m-0 w-[84px] text-right">{money(ml.pocket, currency)}</dd>
                  <dd className="num m-0 w-[84px] text-right">{money(direct.pocket, currency)}</dd>
                </div>
              </dl>
            ) : null}
            {rationale ? (
              <p className="mt-2 text-[13px] leading-snug text-muted">{rationale}</p>
            ) : null}
            <p className="mt-2 text-[13px] leading-snug text-muted">
              Estimado. Embalaje y regateo son supuestos tuyos.{' '}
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
      </div>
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
  winner,
  chosen,
  onChoose,
  note,
  tone,
}: {
  name: string
  pocket: number
  currency: Comparison['currency']
  winner: string | null
  chosen: boolean
  onChoose: () => void
  note: string
  tone: 'good' | 'bad'
}) {
  const total = money(pocket, currency)
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      title={chosen ? 'Elegido. Tocá para desmarcar.' : `Elegir ${name}`}
      aria-label={`${name}: te quedan ${total}${winner ? `. ${winner}` : ''}`}
      className={cx(
        'channel min-w-0 rounded-2xl px-3.5 py-3 text-left transition-[background-color,box-shadow,transform] duration-200 active:scale-[0.98]',
        winner ? 'bg-accent-soft' : 'bg-paper-2',
        chosen
          ? 'shadow-[inset_0_0_0_2px_var(--solva-ink)]'
          : 'hover:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--solva-ink)_18%,transparent)]',
      )}
    >
      <span className="channel-name truncate text-[13px] font-semibold text-muted">{name}</span>
      <span
        aria-hidden="true"
        className={cx(
          'channel-dot grid size-5 shrink-0 place-items-center rounded-full transition-colors duration-200',
          chosen
            ? 'bg-ink text-paper'
            : 'shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--solva-ink)_28%,transparent)]',
        )}
      >
        {chosen ? <Check className="pop size-3" strokeWidth={3.5} /> : null}
      </span>
      <span className="channel-amount figure whitespace-nowrap" data-long={total.length > 11 ? '' : undefined}>
        {total}
      </span>
      <span
        className={cx(
          'channel-note truncate text-[13px] font-medium leading-tight',
          tone === 'bad' ? 'text-bad' : 'text-good',
        )}
      >
        {note}
      </span>
    </button>
  )
}

function Actions({ item, winner }: { item: RoomItem; winner: 'ml' | 'direct' }) {
  const { state, commands } = useStore()
  const publishing =
    state.busy.includes(`publish:${item.id}`) || item.status === 'publishing'
  const delisting = state.busy.includes(`delist:${item.id}`)

  if (item.status === 'sold') {
    return (
      <p className="mt-3 flex h-11 items-center gap-2 rounded-full bg-good-soft px-4 text-[15px] font-semibold text-good">
        <Check className="size-4" strokeWidth={3} /> Vendido
      </p>
    )
  }

  // El descarte se resuelve abajo, en las opciones del objeto.
  if (state.decisions[item.id] === 'discarded') return null

  if (item.status === 'published') {
    return (
      <div className="mt-3 flex gap-2">
        <Button
          variant="primary"
          size="lg"
          className="min-w-0 flex-1"
          disabled={delisting}
          onClick={() => void commands.markSold(item.id)}
        >
          <CircleDollarSign className="size-[18px]" /> Ya lo vendí
        </Button>
        <Button
          variant="secondary"
          size="lg"
          aria-label="Pausar publicación"
          title="Pausar publicación"
          className="w-11 px-0!"
          disabled={delisting}
          onClick={() => void commands.delist(item.id, 'pause')}
        >
          <Pause className="size-[18px]" />
        </Button>
        <Button
          variant="secondary"
          size="lg"
          aria-label="Kit para Facebook y WhatsApp"
          title="Kit para Facebook y WhatsApp"
          className="w-11 px-0!"
          onClick={() => commands.openKit(item.id)}
        >
          <Send className="size-[18px]" />
        </Button>
      </div>
    )
  }

  const publishButton = (primary: boolean) => (
    <Button
      key="publish"
      variant={primary ? 'primary' : 'secondary'}
      size="lg"
      className="min-w-0 flex-1"
      disabled={publishing}
      onClick={() => void commands.publish(item.id)}
    >
      {publishing ? (
        <Loader2 className="size-[18px] animate-spin" />
      ) : (
        <Store className="size-[18px]" />
      )}
      <span className="truncate">
        {publishing ? 'Publicando…' : item.status === 'paused' ? 'Reactivar' : 'Publicar en ML'}
      </span>
    </Button>
  )

  const kitButton = (primary: boolean) => (
    <Button
      key="kit"
      variant={primary ? 'primary' : 'secondary'}
      size="lg"
      className="min-w-0 flex-1"
      title="Aviso listo para Facebook y WhatsApp"
      onClick={() => commands.openKit(item.id)}
    >
      <Send className="size-[18px]" />
      <span className="truncate">Kit FB/WA</span>
    </Button>
  )

  return (
    <div className="mt-3 flex gap-2">
      {winner === 'ml'
        ? [publishButton(true), kitButton(false)]
        : [kitButton(true), publishButton(false)]}
    </div>
  )
}
