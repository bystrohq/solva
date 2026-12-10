import { ArrowUpRight, CircleDollarSign, MessageSquare, PackageCheck, Tag, TrendingUp } from 'lucide-react'
import type { BuyerQuestion, RoomItem } from '@vendetodo/shared'
import { Chip, Dot, EmptyState, ItemThumb, SectionTitle, Stat } from '../components/ui'
import { STAGE_META } from '../lib/constants'
import { compactMoney, money, relativeTime } from '../lib/format'
import { priceOf } from '../lib/model'
import { isClosed, stageFor } from '../lib/stage'
import { comparisonFor, useStore } from '../lib/store'

export default function SalesView() {
  const { state, commands } = useStore()
  const currency = state.snapshot.evaluation?.currency ?? 'ARS'
  const items = state.snapshot.items
  const published = items.filter((item) => item.status === 'published')
  const sold = items.filter((item) => item.status === 'sold')
  const questions = state.snapshot.questions
  const pending = questions.filter((question) => question.status === 'pending')
  const active = items.filter((item) => !isClosed(item) && item.status !== 'published')
  const netTotal = sold.reduce(
    (sum, item) => sum + comparisonFor(state, item).ml.pocket,
    0,
  )

  return (
    <div className="grid h-full min-h-0 gap-3 p-3 lg:grid-cols-[1.45fr_1fr]">
      <section className="flex min-h-0 flex-col gap-2.5">
        <div className="grid grid-cols-4 gap-2">
          <Stat label="Preparando" value={String(active.length)} hint="por tasar o decidir" />
          <Stat label="En ML" value={String(published.length)} hint="publicados" tone="good" />
          <Stat label="Preguntas" value={String(pending.length)} hint="sin responder" tone={pending.length > 0 ? 'bad' : undefined} />
          <Stat label="Vendido" value={compactMoney(netTotal, currency)} hint={`${sold.length} ítems`} tone="accent" />
        </div>

        <div className="scroll-y min-h-0 flex-1 rounded-[14px] border border-line bg-card shadow-panel">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <SectionTitle icon={PackageCheck} title="Inventario" hint={`${items.length} objetos`} />
            <Chip tone="outline" className="ml-auto">
              ordenado por etapa
            </Chip>
          </div>
          {items.length === 0 ? (
            <EmptyState icon={PackageCheck} title="Nada para vender todavía" body="Subí una foto del cuarto para empezar." />
          ) : (
            <ul className="divide-y divide-line">
              {items.map((item) => (
                <Row key={item.id} item={item} />
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="flex min-h-0 flex-col gap-2.5">
        <div className="rounded-[14px] border border-line bg-card p-3 shadow-panel">
          <SectionTitle
            icon={MessageSquare}
            title="Bandeja"
            right={
              <button
                type="button"
                onClick={() => commands.setTab('inbox')}
                className="text-[10px] font-semibold text-muted underline decoration-dotted hover:text-ink"
              >
                Abrir
              </button>
            }
          />
          <ul className="mt-1.5 space-y-1.5">
            {questions.slice(0, 3).map((question) => {
              const item = items.find((candidate) => candidate.id === question.itemId)
              return (
                <li key={question.id} className="rounded-[9px] border border-line bg-paper-2/50 px-2 py-1.5">
                  <div className="flex items-center gap-1 text-[10px] text-muted">
                    <Dot className={question.status === 'pending' ? 'bg-bad' : 'bg-good'} />
                    <span className="truncate font-semibold text-ink/80">{item?.name ?? question.itemId}</span>
                    <span className="ml-auto shrink-0">{relativeTime(question.receivedAt)}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug">{question.text}</p>
                </li>
              )
            })}
            {questions.length === 0 ? (
              <li className="text-[11px] text-muted">Sin preguntas todavía.</li>
            ) : null}
          </ul>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
          <div className="border-b border-line px-3 py-2">
            <SectionTitle icon={TrendingUp} title="Actividad en vivo" />
          </div>
          <ul className="scroll-y min-h-0 flex-1 divide-y divide-line">
            {state.activity.slice(0, 14).map((entry) => (
              <li key={entry.id} className="px-3 py-1.5">
                <div className="flex items-center gap-1.5 text-[10px] text-muted">
                  <span className="font-semibold text-ink/80">{entry.text}</span>
                  <span className="ml-auto shrink-0">{relativeTime(entry.at)}</span>
                </div>
                {entry.detail ? (
                  <p className="mt-0.5 line-clamp-1 text-[10px] text-muted">{entry.detail}</p>
                ) : null}
              </li>
            ))}
            {state.activity.length === 0 ? (
              <li className="px-3 py-4 text-center text-[11px] text-muted">
                Los movimientos van a aparecer acá.
              </li>
            ) : null}
          </ul>
        </div>
      </section>
    </div>
  )
}

function Row({ item }: { item: RoomItem }) {
  const { state, commands } = useStore()
  const stage = stageFor(item, state.snapshot.questions, state.decisions[item.id])
  const meta = STAGE_META[stage]
  const comparison = comparisonFor(state, item)
  const price = priceOf(item, state.evaluations)
  const currency = comparison.currency
  const link = state.listings[item.id]?.url
  const question: BuyerQuestion | undefined = state.snapshot.questions.find(
    (candidate) => candidate.itemId === item.id && candidate.status === 'pending',
  )

  return (
    <li className="flex items-center gap-2.5 px-3 py-2">
      <ItemThumb photo={state.photo} bbox={item.bbox} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              commands.selectItem(item.id)
              commands.setTab('room')
            }}
            className="truncate text-left text-[12px] font-semibold hover:underline"
          >
            {item.name}
          </button>
          <span className="ml-auto inline-flex items-center gap-1 text-[9.5px]">
            <Dot className={meta.dot} />
            <span className={`font-semibold ${meta.tone}`}>{meta.label}</span>
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted">
          <span className="tabular-nums">{price ? money(price, currency) : 'sin precio'}</span>
          {item.mlItemId ? <span className="truncate">{item.mlItemId}</span> : null}
          {question ? <span className="truncate text-bad">“{question.text}”</span> : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="grid size-7 place-items-center rounded-[8px] border border-line text-muted hover:text-ink"
            title="Abrir publicación"
          >
            <ArrowUpRight className="size-3.5" />
          </a>
        ) : null}
        {item.status === 'published' ? (
          <button
            type="button"
            onClick={() => void commands.markSold(item.id)}
            className="inline-flex h-7 items-center gap-1 rounded-[8px] bg-good px-2 text-[10px] font-semibold text-white"
          >
            <CircleDollarSign className="size-3" /> Vendido
          </button>
        ) : item.status === 'draft' || item.status === 'evaluated' ? (
          <button
            type="button"
            onClick={() => void commands.publish(item.id)}
            className="inline-flex h-7 items-center gap-1 rounded-[8px] bg-ink px-2 text-[10px] font-semibold text-paper"
          >
            <Tag className="size-3" /> Publicar
          </button>
        ) : null}
        {question ? (
          <button
            type="button"
            onClick={() => commands.setTab('inbox')}
            className="grid size-7 place-items-center rounded-[8px] border border-line text-bad"
            title="Responder pregunta"
          >
            <MessageSquare className="size-3.5" />
          </button>
        ) : null}
      </div>
    </li>
  )
}
