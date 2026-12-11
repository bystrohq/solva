import { FlaskConical, MessageSquare } from 'lucide-react'
import { useState } from 'react'
import type { BuyerQuestion, RoomItem } from '@vendetodo/shared'
import { relativeTime } from '../lib/format'
import type { PhotoState } from '../lib/model'
import { INBOX_FILTERS, QUESTION_STATUS, type InboxFilter } from './InboxShared'
import { Button, Chip, EmptyState, ItemThumb, cx } from './ui'

function listingLabel(item: RoomItem | undefined): { text: string; className: string } {
  if (item?.status === 'published') return { text: 'Publicado', className: 'text-good' }
  if (item?.status === 'sold') return { text: 'Vendido', className: 'text-muted' }
  if (item?.status === 'paused') return { text: 'Pausado', className: 'text-muted' }
  return { text: 'Sin publicar', className: 'text-muted' }
}

export function InboxList({
  questions,
  counts,
  filter,
  onFilter,
  items,
  photo,
  selectedId,
  onSelect,
  onSimulate,
  now,
}: {
  /** Ya filtradas y ordenadas. */
  questions: BuyerQuestion[]
  counts: Record<InboxFilter, number>
  filter: InboxFilter
  onFilter: (filter: InboxFilter) => void
  items: RoomItem[]
  photo: PhotoState | null
  selectedId: string | null
  onSelect: (questionId: string) => void
  onSimulate: () => void
  now: number
}) {
  const [initialIds] = useState(() => new Set(questions.map((question) => question.id)))
  const emptyText = INBOX_FILTERS.find((option) => option.value === filter)?.empty

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] bg-card shadow-panel">
      <div role="tablist" aria-label="Filtrar preguntas" className="flex flex-wrap gap-1 px-3 pb-1 pt-3">
        {INBOX_FILTERS.map((option) => {
          const active = option.value === filter
          // Los filtros vacíos no aportan: sólo se muestran si están activos.
          if (!active && option.value !== 'all' && counts[option.value] === 0) return null
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onFilter(option.value)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-95',
                active ? 'bg-ink text-paper' : 'bg-paper-2 text-muted hover:text-ink',
              )}
            >
              {option.label}
              <span className="tabular-nums opacity-70">{counts[option.value]}</span>
            </button>
          )
        })}
      </div>

      <ul className="scroll-y m-0 min-h-0 flex-1 list-none px-2 py-1">
        {questions.map((question) => {
          const item = items.find((candidate) => candidate.id === question.itemId)
          const listing = listingLabel(item)
          const status = QUESTION_STATUS[question.status]
          const active = question.id === selectedId
          return (
            <li key={question.id} className={initialIds.has(question.id) ? undefined : 'rise'}>
              <button
                type="button"
                aria-current={active}
                onClick={() => onSelect(question.id)}
                className={cx(
                  'flex w-full items-start gap-2.5 rounded-2xl px-2 py-2 text-left transition-colors duration-150',
                  active ? 'bg-paper-2' : 'hover:bg-paper',
                )}
              >
                <ItemThumb photo={photo} bbox={item?.bbox} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                      {item?.name ?? 'Objeto quitado'}
                    </span>
                    {filter === 'all' ? <Chip tone={status.tone}>{status.label}</Chip> : null}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[14px] leading-snug">
                    {question.text}
                  </span>
                  <span
                    title={listing.text}
                    className="mt-1 flex items-center gap-1 text-[13px] text-muted"
                  >
                    <span className="truncate">{question.asker ?? 'Comprador'}</span>
                    <span>·</span>
                    <span className="shrink-0">{relativeTime(question.receivedAt, now)}</span>
                  </span>
                </span>
              </button>
            </li>
          )
        })}
        {questions.length === 0 ? (
          <li>
            <EmptyState icon={MessageSquare} title="Nada por acá" body={emptyText} />
          </li>
        ) : null}
      </ul>

      <div className="px-3 pb-3 pt-1">
        <Button
          variant="quiet"
          className="w-full"
          title="Demo: llega una pregunta de prueba"
          onClick={onSimulate}
        >
          <FlaskConical className="size-4" /> Simular pregunta
        </Button>
      </div>
    </section>
  )
}
