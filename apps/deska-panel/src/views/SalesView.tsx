import { Camera, PackageCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { currencyForSite } from '@vendetodo/shared'
import { SalesActivityFeed } from '../components/SalesActivityFeed'
import type { SalesGroup, SalesRow } from '../components/SalesItemCard'
import { SalesPipeline, type SalesFilter } from '../components/SalesPipeline'
import { Button, EmptyState, cx } from '../components/ui'
import { money, plural } from '../lib/format'
import { priceOf, type Stage } from '../lib/model'
import { stageFor } from '../lib/stage'
import { comparisonFor, useStore } from '../lib/store'

/** Orden de las etapas dentro de cada grupo: lo que pide atención va primero. */
const STAGE_PLACE: Record<Exclude<Stage, 'descartado'>, { group: SalesGroup; order: number }> = {
  decidido: { group: 'preparing', order: 0 },
  tasado: { group: 'preparing', order: 1 },
  detectado: { group: 'preparing', order: 2 },
  pregunta: { group: 'live', order: 0 },
  negociando: { group: 'live', order: 1 },
  publicado: { group: 'live', order: 2 },
  error: { group: 'closed', order: 0 },
  pausado: { group: 'closed', order: 1 },
  vendido: { group: 'closed', order: 2 },
  despublicado: { group: 'closed', order: 3 },
}

export default function SalesView() {
  const { state, commands } = useStore()
  const [filter, setFilter] = useState<SalesFilter>('all')
  const { items, questions, ml } = state.snapshot
  const currency = currencyForSite(ml.siteId)

  const rows = useMemo(() => {
    const result: (SalesRow & { order: number })[] = []
    for (const item of items) {
      const stage = stageFor(item, questions, state.decisions[item.id])
      if (stage === 'descartado') continue
      const mine = questions.filter((question) => question.itemId === item.id)
      result.push({
        item,
        stage,
        ...STAGE_PLACE[stage],
        price: priceOf(item, state.evaluations),
        comparison: comparisonFor(state, item),
        openQuestion:
          mine.find((question) => question.status === 'pending') ??
          mine.find((question) => question.status === 'drafted') ??
          mine.find((question) => question.status === 'blocked') ??
          null,
      })
    }
    return result.sort((a, b) => a.order - b.order)
    // `comparisonFor` sólo lee estos campos del estado.
  }, [items, questions, state.decisions, state.evaluations, state.sizes, state.settings, ml.siteId])

  const preparing = rows.filter((row) => row.group === 'preparing').length
  const onMl = rows.filter((row) => row.group === 'live').length
  const unanswered = questions.filter(
    (question) => question.status !== 'answered' && question.status !== 'expired',
  )
  const drafted = unanswered.filter((question) => question.status === 'drafted').length
  const sold = rows.filter((row) => row.stage === 'vendido')
  const soldNet = sold.reduce((sum, row) => sum + row.comparison.ml.pocket, 0)

  if (items.length === 0) {
    return (
      <div className="grid h-full place-items-center">
        <EmptyState
          icon={PackageCheck}
          title="Nada para vender todavía"
          body="Subí una foto del cuarto y los objetos aparecen en esta mesa."
          action={
            <Button variant="primary" onClick={() => commands.setTab('room')}>
              <Camera className="size-3.5" /> Ir al Cuarto
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 p-3">
      <div className="grid grid-cols-4 divide-x divide-line overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
        <Figure
          label="En preparación"
          value={String(preparing)}
          hint="por publicar"
          onClick={() => setFilter('preparing')}
        />
        <Figure
          label="En ML"
          value={String(onMl)}
          hint={onMl === 1 ? 'publicación activa' : 'publicaciones activas'}
          onClick={() => setFilter('live')}
        />
        <Figure
          label="Preguntas sin responder"
          value={String(unanswered.length)}
          hint={drafted > 0 ? `${drafted} con borrador listo` : 'ir a la bandeja'}
          tone={unanswered.length > 0 ? 'bad' : undefined}
          onClick={() => commands.setTab('inbox')}
        />
        <Figure
          label="Neto vendido"
          value={money(soldNet, currency)}
          hint={`${plural(sold.length, 'vendido', 'vendidos')} · estimado en ML`}
          tone={sold.length > 0 ? 'good' : undefined}
          onClick={() => setFilter('closed')}
        />
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_150px] gap-2.5 md:grid-cols-[minmax(0,1fr)_236px] md:grid-rows-[minmax(0,1fr)]">
        <SalesPipeline
          rows={rows}
          filter={filter}
          onFilter={setFilter}
          discardedCount={items.length - rows.length}
          photo={state.photo}
          listings={state.listings}
          busy={state.busy}
          canOpenLinks={state.runtime !== 'deska'}
          commands={commands}
        />
        <SalesActivityFeed
          activity={state.activity}
          mode={state.mode}
          connection={state.connection}
        />
      </div>
    </div>
  )
}

function Figure({
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  label: string
  value: string
  hint: string
  tone?: 'good' | 'bad'
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-0 px-3 py-2 text-left transition-colors hover:bg-paper-2/60"
    >
      <span className="block truncate text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
        {label}
      </span>
      <span
        className={cx(
          'display num mt-0.5 block truncate text-[22px] leading-none',
          tone === 'good' && 'text-good',
          tone === 'bad' && 'text-bad',
        )}
      >
        {value}
      </span>
      <span className="mt-1 block truncate text-[10px] text-muted">{hint}</span>
    </button>
  )
}
