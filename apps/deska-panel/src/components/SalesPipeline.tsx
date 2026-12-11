import { PackageCheck } from 'lucide-react'
import { useState } from 'react'
import type { ListingLink, PanelCommands } from '../lib/model'
import { SalesItemCard, type SalesGroup, type SalesRow } from './SalesItemCard'
import { EmptyState } from './ui'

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

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-[22px] bg-card shadow-panel">
      <div className="scroll-y min-h-0 flex-1 px-2 py-2">
        {shown.map((group) => {
          const mine = rows.filter((row) => row.group === group.value)
          if (filter === 'all' && mine.length === 0) return null
          return (
            <div key={group.value}>
              <h3 className="sticky top-0 z-10 flex items-center bg-card px-2 pb-1 pt-1.5 text-[14px] font-semibold text-muted">
                {group.label}
                {filter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => onFilter('all')}
                    className="ml-auto rounded-full px-2.5 py-1 text-[13px] font-semibold text-ink transition-colors hover:bg-paper-2"
                  >
                    Ver todo
                  </button>
                ) : null}
              </h3>
              {mine.length === 0 ? (
                <EmptyState icon={PackageCheck} title="Nada en esta etapa" body={group.empty} />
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
          <p className="px-2 pt-3 text-[13px] text-faint">
            {discardedCount === 1
              ? '1 objeto descartado no se muestra.'
              : `${discardedCount} objetos descartados no se muestran.`}
          </p>
        ) : null}
      </div>
    </section>
  )
}
