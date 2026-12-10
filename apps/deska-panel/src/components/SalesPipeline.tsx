import { PackageCheck } from 'lucide-react'
import { useState } from 'react'
import type { ListingLink, PanelCommands, PhotoState } from '../lib/model'
import { SalesItemCard, type SalesGroup, type SalesRow } from './SalesItemCard'
import { EmptyState, Segmented } from './ui'

export type SalesFilter = SalesGroup | 'all'

const GROUPS: { value: SalesGroup; label: string; hint: string; empty: string }[] = [
  {
    value: 'preparing',
    label: 'Preparando',
    hint: 'por tasar, decidir o publicar',
    empty: 'No hay nada esperando para publicarse.',
  },
  {
    value: 'live',
    label: 'En vivo',
    hint: 'publicados en Mercado Libre',
    empty: 'Todavía no hay publicaciones activas. Publicá un objeto desde Preparando.',
  },
  {
    value: 'closed',
    label: 'Cerrado',
    hint: 'vendidos o fuera de venta',
    empty: 'Cuando vendas o pauses algo, queda acá.',
  },
]

export function SalesPipeline({
  rows,
  filter,
  onFilter,
  discardedCount,
  photo,
  listings,
  busy,
  canOpenLinks,
  commands,
}: {
  rows: SalesRow[]
  filter: SalesFilter
  onFilter: (filter: SalesFilter) => void
  discardedCount: number
  photo: PhotoState | null
  listings: Record<string, ListingLink>
  busy: string[]
  canOpenLinks: boolean
  commands: PanelCommands
}) {
  // Sólo se anima lo que cambia de grupo mientras la vista está abierta.
  const [initialKeys] = useState(() => new Set(rows.map((row) => `${row.item.id}:${row.group}`)))
  const shown = filter === 'all' ? GROUPS : GROUPS.filter((group) => group.value === filter)
  const countOf = (group: SalesGroup) => rows.filter((row) => row.group === group).length

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
      <div className="scroll-x border-b border-line p-2">
        <Segmented<SalesFilter>
          value={filter}
          onChange={onFilter}
          options={[
            { value: 'all', label: `Todo ${rows.length}` },
            ...GROUPS.map((group) => ({
              value: group.value,
              label: `${group.label} ${countOf(group.value)}`,
            })),
          ]}
        />
      </div>

      <div className="scroll-y min-h-0 flex-1">
        {shown.map((group) => {
          const mine = rows.filter((row) => row.group === group.value)
          return (
            <div key={group.value}>
              <div className="sticky top-0 z-10 flex items-baseline gap-2 border-b border-line bg-paper-2 px-3 py-1.5">
                <h3 className="display m-0 text-[13px]">{group.label}</h3>
                <span className="truncate text-[10px] text-muted">{group.hint}</span>
                <span className="num ml-auto text-[10px] font-semibold text-muted">{mine.length}</span>
              </div>
              {mine.length === 0 ? (
                filter === 'all' ? (
                  <p className="border-b border-line px-3 py-2.5 text-[11px] text-muted">
                    {group.empty}
                  </p>
                ) : (
                  <EmptyState icon={PackageCheck} title="Nada en esta etapa" body={group.empty} />
                )
              ) : (
                <ul className="m-0 list-none divide-y divide-line border-b border-line p-0">
                  {mine.map((row) => (
                    <SalesItemCard
                      key={row.item.id}
                      {...row}
                      photo={photo}
                      listingUrl={listings[row.item.id]?.url}
                      canOpenLinks={canOpenLinks}
                      publishing={busy.includes(`publish:${row.item.id}`)}
                      delisting={busy.includes(`delist:${row.item.id}`)}
                      isNew={!initialKeys.has(`${row.item.id}:${row.group}`)}
                      commands={commands}
                    />
                  ))}
                </ul>
              )}
            </div>
          )
        })}
        {discardedCount > 0 && filter === 'all' ? (
          <p className="px-3 py-2 text-[10px] text-faint">
            {discardedCount === 1
              ? '1 objeto descartado no se muestra.'
              : `${discardedCount} objetos descartados no se muestran.`}
          </p>
        ) : null}
      </div>
    </section>
  )
}
