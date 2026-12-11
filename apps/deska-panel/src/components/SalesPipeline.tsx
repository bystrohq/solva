import { PackageCheck } from 'lucide-react'
import { useState } from 'react'
import type { ListingLink, PanelCommands } from '../lib/model'
import { SalesItemCard, type SalesGroup, type SalesRow } from './SalesItemCard'
import { EmptyState, Segmented } from './ui'

export type SalesFilter = SalesGroup | 'all'

const GROUPS: { value: SalesGroup; label: string; empty: string }[] = [
  { value: 'preparing', label: 'Preparando', empty: 'Nada esperando para publicarse.' },
  { value: 'live', label: 'En vivo', empty: 'Todavía no hay publicaciones activas.' },
  { value: 'closed', label: 'Cerrado', empty: 'Lo que vendas o pauses queda acá.' },
]

export function SalesPipeline({
  rows,
  filter,
  onFilter,
  discardedCount,
  listings,
  busy,
  canOpenLinks,
  commands,
}: {
  rows: SalesRow[]
  filter: SalesFilter
  onFilter: (filter: SalesFilter) => void
  discardedCount: number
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
    <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card shadow-panel">
      <div className="scroll-x px-3 pb-1 pt-3">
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

      <div className="scroll-y min-h-0 flex-1 px-2 pb-2">
        {shown.map((group) => {
          const mine = rows.filter((row) => row.group === group.value)
          return (
            <div key={group.value}>
              {filter === 'all' ? (
                <h3 className="sticky top-0 z-10 bg-card px-2 pb-0.5 pt-2 text-[12px] font-semibold text-muted">
                  {group.label}
                </h3>
              ) : null}
              {mine.length === 0 ? (
                filter === 'all' ? (
                  <p className="px-2 pb-1 text-[12px] text-faint">{group.empty}</p>
                ) : (
                  <EmptyState icon={PackageCheck} title="Nada en esta etapa" body={group.empty} />
                )
              ) : (
                <ul className="m-0 list-none p-0">
                  {mine.map((row) => (
                    <SalesItemCard
                      key={row.item.id}
                      {...row}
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
          <p className="px-2 pt-3 text-[11px] text-faint">
            {discardedCount === 1
              ? '1 objeto descartado no se muestra.'
              : `${discardedCount} objetos descartados no se muestran.`}
          </p>
        ) : null}
      </div>
    </section>
  )
}
