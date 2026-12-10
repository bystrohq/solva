import {
  Activity,
  BadgeDollarSign,
  Calculator,
  CirclePause,
  Info,
  MessageCircle,
  ScanLine,
  Send,
  ShieldAlert,
  Store,
  type LucideIcon,
} from 'lucide-react'
import { memo, useState } from 'react'
import { relativeTime } from '../lib/format'
import type { ActivityEvent, Connection, DataMode } from '../lib/model'
import { BLOCK_LABEL, isBlockReason, useNow } from './InboxShared'
import { Chip, Dot, EmptyState, SectionTitle, cx } from './ui'

const KIND_META: Record<ActivityEvent['kind'], { icon: LucideIcon; className: string }> = {
  scan: { icon: ScanLine, className: 'bg-paper-2 text-ink' },
  evaluate: { icon: Calculator, className: 'bg-info-soft text-info' },
  publish: { icon: Store, className: 'bg-accent-soft text-ink' },
  question: { icon: MessageCircle, className: 'bg-bad-soft text-bad' },
  answer: { icon: Send, className: 'bg-good-soft text-good' },
  sold: { icon: BadgeDollarSign, className: 'bg-good text-paper' },
  delist: { icon: CirclePause, className: 'bg-paper-2 text-muted' },
  system: { icon: Info, className: 'bg-paper-2 text-muted' },
  error: { icon: ShieldAlert, className: 'bg-bad-soft text-bad' },
}

const REASON_DETAIL: Record<string, string> = {
  pause: 'Publicación pausada',
  sold: 'Venta confirmada',
  sold_elsewhere: 'Vendido por otro canal',
  error: 'Necesita tu atención',
}

/** El store guarda códigos internos en `detail`; acá se traducen. */
function readableDetail(entry: ActivityEvent): string | null {
  const detail = entry.detail
  if (!detail) return null
  if (entry.kind === 'delist' || entry.kind === 'sold') return REASON_DETAIL[detail] ?? detail
  if (entry.kind === 'publish') return `Publicación ${detail}`
  if (entry.kind === 'scan' && detail.includes('/api/')) return 'A partir de tu foto'
  if (entry.kind === 'error') {
    const parts = detail.split(', ')
    if (parts.every(isBlockReason)) {
      return `Incluía ${parts.map((part) => BLOCK_LABEL[part]).join(', ')}`
    }
  }
  return detail
}

function ConnectionBadge({ mode, connection }: { mode: DataMode; connection: Connection }) {
  if (mode === 'mock') {
    return (
      <Chip tone="accent" title="Datos de ejemplo: nada sale a internet">
        Simulación
      </Chip>
    )
  }
  if (connection === 'live') {
    return (
      <Chip tone="good" title="Las novedades llegan solas">
        <Dot className="live-dot bg-good" /> En vivo
      </Chip>
    )
  }
  return (
    <Chip tone={connection === 'connecting' ? 'neutral' : 'bad'}>
      {connection === 'connecting' ? 'Conectando' : 'Sin conexión'}
    </Chip>
  )
}

export const SalesActivityFeed = memo(function SalesActivityFeed({
  activity,
  mode,
  connection,
}: {
  activity: ActivityEvent[]
  mode: DataMode
  connection: Connection
}) {
  const now = useNow()
  const [initialIds] = useState(() => new Set(activity.map((entry) => entry.id)))

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
      <div className="flex items-center border-b border-line px-3 py-2">
        <SectionTitle title="Actividad en vivo" className="min-w-0 flex-1" />
        <ConnectionBadge mode={mode} connection={connection} />
      </div>
      {activity.length === 0 ? (
        <div className="scroll-y min-h-0 flex-1">
          <EmptyState
            icon={Activity}
            title="Todavía no pasó nada"
            body="Cuando tases, publiques, te pregunten algo o vendas, el movimiento aparece acá."
          />
        </div>
      ) : (
        <ol className="scroll-y m-0 min-h-0 flex-1 list-none p-0" aria-live="polite">
          {activity.slice(0, 40).map((entry) => {
            const meta = KIND_META[entry.kind]
            const Icon = meta.icon
            const detail = readableDetail(entry)
            return (
              <li
                key={entry.id}
                className={cx(
                  'flex gap-2 border-b border-line px-2.5 py-2 last:border-b-0',
                  !initialIds.has(entry.id) && 'rise',
                )}
              >
                <span
                  className={cx(
                    'grid size-6 shrink-0 place-items-center rounded-full',
                    meta.className,
                  )}
                >
                  <Icon className="size-3" strokeWidth={2.4} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold leading-snug">{entry.text}</p>
                  {detail ? (
                    <p className="num line-clamp-2 text-[10px] leading-snug text-muted">{detail}</p>
                  ) : null}
                  <time dateTime={entry.at} className="text-[9.5px] text-faint">
                    {relativeTime(entry.at, now)}
                  </time>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
})
