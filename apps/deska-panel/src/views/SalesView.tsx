import { Camera, Loader2, PackageCheck, Store } from 'lucide-react'
import { useMemo, useState } from 'react'
import { currencyForSite } from '@solva/shared'
import { SalesActivityFeed } from '../components/SalesActivityFeed'
import type { SalesGroup, SalesRow } from '../components/SalesItemCard'
import { SalesPipeline, type SalesFilter } from '../components/SalesPipeline'
import { Button, Chip, EmptyState, cx } from '../components/ui'
import { money } from '../lib/format'
import { priceOf, type Stage } from '../lib/model'
import { stageFor } from '../lib/stage'
import { comparisonFor, recommendedMlItems, useStore } from '../lib/store'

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
  const toggle = (next: SalesFilter) => setFilter((current) => (current === next ? 'all' : next))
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
  const recommended = useMemo(() => recommendedMlItems(state), [state])
  const recommendedNet = useMemo(
    () => recommended.reduce((sum, item) => sum + comparisonFor(state, item).ml.pocket, 0),
    [recommended, state],
  )
  const activeEstimatedNet = useMemo(
    () =>
      rows
        .filter((row) => row.group !== 'closed')
        .reduce(
          (sum, row) =>
            sum +
            (row.comparison.winner === 'ml'
              ? row.comparison.ml.pocket
              : row.comparison.direct.pocket),
          0,
        ),
    [rows],
  )
  const publishingBatch = state.busy.includes('publish:batch')

  if (items.length === 0) {
    return (
      <div className="grid h-full place-items-center">
        <EmptyState
          icon={PackageCheck}
          title="Nada para vender todavía"
          body="Subí una foto del cuarto y los objetos aparecen acá."
          action={
            <Button variant="primary" onClick={() => commands.setTab('room')}>
              <Camera className="size-4" /> Ir al Cuarto
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-3 pb-3">
      <section
        aria-label="Resumen de tienda armada"
        className="flex shrink-0 flex-wrap items-center gap-3 rounded-[20px] bg-card px-3.5 py-3 shadow-panel"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="display m-0 text-[16px] leading-tight">Tienda armada</h2>
            <span className="num text-[13px] text-muted">
              {rows.length === 1 ? '1 objeto' : `${rows.length} objetos`}
            </span>
          </div>
          <p className="num mt-0.5 truncate text-[13px] text-muted">
            {recommended.length > 0 ? (
              <>
                {recommended.length === 1
                  ? '1 recomendado para ML'
                  : `${recommended.length} recomendados para ML`}{' '}
                · neto estimado{' '}
                <strong className="font-semibold text-ink">
                  {money(recommendedNet, currency)}
                </strong>
              </>
            ) : (
              <>
                Neto estimado en cartera{' '}
                <strong className="font-semibold text-ink">
                  {money(activeEstimatedNet, currency)}
                </strong>
              </>
            )}
          </p>
        </div>

        {recommended.length > 0 ? (
          <Button
            variant="primary"
            size="md"
            disabled={publishingBatch}
            onClick={() => void commands.publishRecommended()}
          >
            {publishingBatch ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Store className="size-4" />
            )}
            {publishingBatch
              ? 'Publicando…'
              : `Publicar recomendados en ML (${recommended.length})`}
          </Button>
        ) : (
          <Chip tone="good">Recomendados al día</Chip>
        )}
      </section>

      <div className="grid shrink-0 grid-cols-2 gap-2 min-[520px]:grid-cols-4">
        <Figure
          label="Preparando"
          value={String(preparing)}
          hint="Por publicar"
          active={filter === 'preparing'}
          onClick={() => toggle('preparing')}
        />
        <Figure
          label="En ML"
          value={String(onMl)}
          hint={onMl === 1 ? '1 publicación activa' : `${onMl} publicaciones activas`}
          active={filter === 'live'}
          onClick={() => toggle('live')}
        />
        <Figure
          label="Preguntas"
          value={String(unanswered.length)}
          hint={drafted > 0 ? `${drafted} con borrador. Ir a la bandeja` : 'Ir a la bandeja'}
          tone={unanswered.length > 0 ? 'bad' : undefined}
          onClick={() => commands.setTab('inbox')}
        />
        <Figure
          label="Vendido"
          value={money(soldNet, currency)}
          hint={`Neto de ${sold.length === 1 ? '1 venta' : `${sold.length} ventas`}`}
          tone={sold.length > 0 ? 'good' : undefined}
          active={filter === 'closed'}
          onClick={() => toggle('closed')}
        />
      </div>

      {/* La actividad sólo entra con lugar: en la ventana chica de Deska manda la lista. */}
      <div className="grid min-h-0 flex-1 gap-2 min-[860px]:grid-cols-[minmax(0,1fr)_240px]">
        <SalesPipeline
          rows={rows}
          filter={filter}
          onFilter={setFilter}
          discardedCount={items.length - rows.length}
          listings={state.listings}
          busy={state.busy}
          canOpenLinks={state.runtime !== 'deska'}
          commands={commands}
        />
        <div className="hidden min-h-0 min-[860px]:flex min-[860px]:flex-col">
          <SalesActivityFeed
            activity={state.activity}
            mode={state.mode}
            connection={state.connection}
          />
        </div>
      </div>
    </div>
  )
}

function Figure({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string
  value: string
  hint: string
  tone?: 'good' | 'bad'
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-pressed={active}
      className={cx(
        'min-w-0 rounded-[18px] px-3.5 py-2.5 text-left transition-[background-color,box-shadow,transform] duration-150 active:scale-[0.98]',
        active
          ? 'bg-ink text-paper shadow-lift'
          : 'bg-card shadow-panel hover:-translate-y-0.5 hover:shadow-lift',
      )}
    >
      <span className={cx('block truncate text-[13px] font-medium', active ? 'opacity-75' : 'text-muted')}>
        {label}
      </span>
      <span
        className={cx(
          'figure mt-1.5 block truncate text-[24px]',
          !active && tone === 'good' && 'text-good',
          !active && tone === 'bad' && 'text-bad',
        )}
      >
        {value}
      </span>
    </button>
  )
}
