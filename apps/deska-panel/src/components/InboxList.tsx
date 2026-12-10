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
  return { text: 'Sin publicar', className: 'text-faint' }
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
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
      <div role="tablist" aria-label="Filtrar preguntas" className="flex flex-wrap gap-1 border-b border-line p-2">
        {INBOX_FILTERS.map((option) => {
          const active = option.value === filter
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onFilter(option.value)}
              className={cx(
                'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10px] font-semibold transition-colors',
                active
                  ? 'border-ink bg-ink text-paper'
                  : 'border-line text-muted hover:border-line-strong hover:text-ink',
              )}
            >
              {option.label}
              <span className={cx('tabular-nums', active ? 'text-accent' : 'text-faint')}>
                {counts[option.value]}
              </span>
            </button>
          )
        })}
      </div>

      <ul className="scroll-y min-h-0 flex-1 divide-y divide-line">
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
                  'flex w-full items-start gap-2 px-2.5 py-2 text-left transition-colors',
                  active ? 'highlight-edge bg-paper-2' : 'hover:bg-paper-2/50',
                )}
              >
                <ItemThumb photo={photo} bbox={item?.bbox} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">
                      {item?.name ?? 'Objeto quitado'}
                    </span>
                    <Chip tone={status.tone}>{status.label}</Chip>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug">
                    {question.text}
                  </span>
                  <span className="mt-1 flex items-center gap-1 text-[9.5px] text-muted">
                    <span className="truncate">{question.asker ?? 'Comprador'}</span>
                    <span>·</span>
                    <span className="shrink-0">{relativeTime(question.receivedAt, now)}</span>
                    <span className={cx('ml-auto shrink-0 font-semibold', listing.className)}>
                      {listing.text}
                    </span>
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

      <div className="flex items-center gap-2 border-t border-line bg-paper-2/50 px-2.5 py-1.5">
        <Chip tone="accent">Demo</Chip>
        <Button size="sm" variant="quiet" className="ml-auto" onClick={onSimulate}>
          <FlaskConical className="size-3" /> Simular pregunta
        </Button>
      </div>
    </section>
  )
}
