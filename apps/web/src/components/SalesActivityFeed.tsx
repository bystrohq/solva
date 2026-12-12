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
import { Dot, EmptyState, cx } from './ui'

const KIND_META: Record<ActivityEvent['kind'], { icon: LucideIcon; className: string }> = {
  scan: { icon: ScanLine, className: 'bg-paper-2 text-ink' },
  evaluate: { icon: Calculator, className: 'bg-info-soft text-info' },
  publish: { icon: Store, className: 'bg-accent-soft text-ink' },
  question: { icon: MessageCircle, className: 'bg-bad-soft text-bad' },
  answer: { icon: Send, className: 'bg-good-soft text-good' },
  sold: { icon: BadgeDollarSign, className: 'bg-good text-on-solid' },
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

function ConnectionBadge({
  mode,
  connection,
  aiCloud,
}: {
  mode: DataMode
  connection: Connection
  aiCloud: boolean
}) {
  if (mode === 'mock') {
    if (aiCloud) {
      return (
        <span
          title="Visión y precios con IA real en la nube; tus datos quedan en este navegador"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-good"
        >
          <Dot className="live-dot bg-good" /> IA en la nube
        </span>
      )
    }
    return (
      <span title="Datos de ejemplo: nada sale a internet" className="text-[13px] font-medium text-muted">
        Simulación
      </span>
    )
  }
  if (connection === 'live') {
    return (
      <span title="Las novedades llegan solas" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-good">
        <Dot className="live-dot bg-good" /> En vivo
      </span>
    )
  }
  return (
    <span className={cx('text-[13px] font-medium', connection === 'connecting' ? 'text-muted' : 'text-bad')}>
      {connection === 'connecting' ? 'Conectando' : 'Sin conexión'}
    </span>
  )
}

export const SalesActivityFeed = memo(function SalesActivityFeed({
  activity,
  mode,
  connection,
  aiCloud,
}: {
  activity: ActivityEvent[]
  mode: DataMode
  connection: Connection
  aiCloud: boolean
}) {
  const now = useNow()
  const [initialIds] = useState(() => new Set(activity.map((entry) => entry.id)))

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card shadow-panel">
      <div className="flex items-center px-4 pb-1 pt-3.5">
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold">Actividad</h3>
        <ConnectionBadge mode={mode} connection={connection} aiCloud={aiCloud} />
      </div>
      {activity.length === 0 ? (
        <div className="scroll-y min-h-0 flex-1">
          <EmptyState
            icon={Activity}
            title="Todo tranquilo"
            body="Acá aparece lo que pasa con tus publicaciones."
          />
        </div>
      ) : (
        <ol className="scroll-y m-0 min-h-0 flex-1 list-none px-2 pb-2" aria-live="polite">
          {activity.slice(0, 40).map((entry) => {
            const meta = KIND_META[entry.kind]
            const Icon = meta.icon
            const detail = readableDetail(entry)
            return (
              <li
                key={entry.id}
                className={cx('flex gap-2.5 rounded-2xl px-2 py-2', !initialIds.has(entry.id) && 'rise')}
              >
                <span
                  className={cx(
                    'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full',
                    meta.className,
                  )}
                >
                  <Icon className="size-3.5" strokeWidth={2.4} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium leading-snug">{entry.text}</p>
                  {detail ? (
                    <p className="line-clamp-2 text-[13px] leading-snug text-muted">{detail}</p>
                  ) : null}
                  <time dateTime={entry.at} className="text-[11.5px] text-faint">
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
