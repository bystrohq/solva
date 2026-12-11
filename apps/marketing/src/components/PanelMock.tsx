/**
 * El panel de Deska reconstruido con sus mismas primitivas: header de 56 px,
 * segmentado en píldora, tarjetas de 20 px. Es una ilustración (aria-hidden):
 * el texto de cada paso dice lo mismo para lectores de pantalla.
 */
import { Camera, Check, MessageSquare, ShieldCheck, Store } from 'lucide-react'
import { cx } from '../lib/cx'
import {
  DEMO_EVALUATION,
  DEMO_ITEMS,
  DEMO_QUESTION,
  DEMO_SITE,
  DEMO_STATUS_LABEL,
  HERO_OBJECT,
} from '../lib/demo'
import { computeNetBreakdown, money, percent } from '../lib/net'
import RoomStage, { SCAN_DONE } from './RoomStage'
import { Chip } from './ui'

export type MockStage = 0 | 1 | 2

const TABS = [
  { label: 'Cuarto', icon: Camera },
  { label: 'Ventas', icon: Store },
  { label: 'Bandeja', icon: MessageSquare },
]

const STAGE_TAB: Record<MockStage, number> = { 0: 0, 1: 0, 2: 2 }

const HERO_NET = computeNetBreakdown({
  site: DEMO_SITE,
  channel: 'ml',
  price: HERO_OBJECT.price,
  size: HERO_OBJECT.size,
})

// El borrador es de esta landing: el snapshot de demo trae la pregunta pendiente sin borrador.
const DRAFT_ANSWER =
  'Hola, Mariana. Sí, hacemos envíos a Córdoba por Mercado Envíos. El plazo exacto lo ves al calcular el envío en la publicación.'

export default function PanelMock({ stage, className }: { stage: MockStage; className?: string }) {
  const activeTab = STAGE_TAB[stage]
  return (
    <div aria-hidden="true" className={cx('overflow-hidden rounded-[20px] bg-paper shadow-lift', className)}>
      <div className="flex h-14 items-center gap-2 px-3">
        <div className="relative inline-flex items-center gap-0.5 rounded-full bg-paper-2 p-1">
          {TABS.map((tab, index) => {
            const Icon = tab.icon
            const active = index === activeTab
            return (
              <span
                key={tab.label}
                className={cx(
                  'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold transition-[background-color,color,box-shadow] duration-200 sm:px-3',
                  active ? 'bg-raise text-ink shadow-panel' : 'text-muted',
                )}
              >
                <Icon className="size-4" />
                <span className={cx(!active && 'hidden min-[420px]:inline')}>{tab.label}</span>
                {index === 2 ? (
                  <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-bold leading-none text-accent-ink">
                    1
                  </span>
                ) : null}
              </span>
            )
          })}
        </div>
        <span className="ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-paper-2 px-3 text-[14px] font-semibold">
          <span className="live-dot size-2 rounded-full bg-good" />
          {DEMO_SITE}
        </span>
      </div>

      <div key={stage} className="view-in px-3 pb-3">
        {stage === 0 ? <RoomView /> : stage === 1 ? <EvaluationView /> : <InboxView />}
      </div>
    </div>
  )
}

function RoomView() {
  const items = DEMO_ITEMS.filter((item) => item.price !== undefined).slice(0, 3)
  return (
    <div className="space-y-2">
      <div className="rounded-[20px] bg-card p-2 shadow-panel">
        <RoomStage step={SCAN_DONE} selectedId={HERO_OBJECT.id} interactive={false} />
      </div>
      {items.map((item) => (
        <div
          key={item.id}
          className={cx(
            'flex items-center gap-3 rounded-[20px] bg-card px-3.5 py-3 shadow-panel',
            item.id === HERO_OBJECT.id && 'ring-2 ring-accent',
          )}
        >
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{item.name}</span>
          <Chip tone={item.status === 'published' ? 'good' : 'neutral'}>{DEMO_STATUS_LABEL[item.status]}</Chip>
        </div>
      ))}
    </div>
  )
}

function EvaluationView() {
  const evaluation = DEMO_EVALUATION
  const range = evaluation?.priceRange
  const span = range ? range.high - range.low : 0
  const suggestedAt =
    range && span > 0 && evaluation ? ((evaluation.suggestedPrice - range.low) / span) * 100 : 50

  return (
    <div className="space-y-2">
      <div className="rounded-[20px] bg-card px-3.5 py-3 shadow-panel">
        <p className="text-[15px] font-semibold">{HERO_OBJECT.name}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {evaluation ? (
            <>
              <Chip tone="neutral">
                <span className="num">{evaluation.comparableCount}</span> comparables
              </Chip>
              <Chip tone="neutral">Confianza {percent(evaluation.confidence)}</Chip>
            </>
          ) : null}
        </div>
        {range && evaluation ? (
          <div className="mt-4">
            <div className="relative h-2 rounded-full bg-paper-2">
              <span
                className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink ring-4 ring-card"
                style={{ left: `${Math.min(100, Math.max(0, suggestedAt))}%` }}
              />
            </div>
            <div className="num mt-2 flex justify-between text-[13px] text-muted">
              <span>{money(range.low, evaluation.currency)}</span>
              <span className="font-semibold text-ink">Sugerido {money(evaluation.suggestedPrice, evaluation.currency)}</span>
              <span>{money(range.high, evaluation.currency)}</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="rounded-[20px] bg-card px-3.5 py-3 shadow-panel">
        <div className="flex items-baseline justify-between text-[14px]">
          <span className="text-muted">Publicado a</span>
          <span className="num font-semibold">{money(HERO_NET.listPrice, HERO_NET.currency)}</span>
        </div>
        <ul className="mt-2 space-y-1.5 text-[14px]">
          {HERO_NET.fees.map((fee) => (
            <li key={fee.id} className="flex items-baseline justify-between gap-3">
              <span className="truncate text-muted">{fee.label}</span>
              <span className="num shrink-0">−{money(fee.amount, fee.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-end justify-between rounded-[12px] bg-accent-soft px-3 py-2.5">
          <span className="text-[14px] font-semibold">Neto ML</span>
          <span className="figure text-[26px]">{money(HERO_NET.netPerUnit, HERO_NET.currency)}</span>
        </div>
      </div>
    </div>
  )
}

function InboxView() {
  return (
    <div className="space-y-2">
      <div className="rounded-[20px] bg-card px-3.5 py-3 shadow-panel">
        <div className="flex items-center gap-2">
          <span className="text-[14px] font-semibold">{DEMO_QUESTION.asker}</span>
          <span className="text-[13px] text-faint">· {HERO_OBJECT.label}</span>
          <Chip tone="accent" className="ml-auto">
            Pendiente
          </Chip>
        </div>
        <p className="mt-2 rounded-[12px] bg-paper-2 px-3 py-2 text-[14px] leading-snug">{DEMO_QUESTION.text}</p>
      </div>

      <div className="rounded-[20px] bg-card px-3.5 py-3 shadow-panel">
        <p className="label">Borrador del agente</p>
        <p className="mt-1.5 text-[14px] leading-snug">{DRAFT_ANSWER}</p>
        <p className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-good">
          <ShieldCheck className="size-3.5" strokeWidth={2.4} />
          Sin datos de contacto
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <span className="inline-flex h-9 items-center rounded-full bg-paper-2 px-3.5 text-[14px] font-semibold">
            Editar
          </span>
          <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[14px] font-semibold text-accent-ink">
            <Check className="size-4" strokeWidth={2.6} />
            Aprobar y enviar
          </span>
        </div>
      </div>
    </div>
  )
}
