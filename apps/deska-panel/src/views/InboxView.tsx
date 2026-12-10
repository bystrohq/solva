import { MessageSquare } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { currencyForSite, type BuyerQuestion } from '@vendetodo/shared'
import { InboxComposer } from '../components/InboxComposer'
import { InboxConversation, type InboxItemContext } from '../components/InboxConversation'
import { InboxList } from '../components/InboxList'
import { counterOffers, policyFor, useNow, type InboxFilter } from '../components/InboxShared'
import { EmptyState, Switch } from '../components/ui'
import { priceOf } from '../lib/model'
import { stageFor } from '../lib/stage'
import { comparisonFor, useStore } from '../lib/store'

/** Abre la bandeja en la pregunta abierta del ítem activo, si la hay. */
function initialFocus(
  questions: BuyerQuestion[],
  activeItemId: string | null,
): { filter: InboxFilter; id: string | null } {
  const open = questions.filter(
    (question) => question.status !== 'answered' && question.status !== 'expired',
  )
  const focus =
    open.find((question) => question.itemId === activeItemId) ??
    open.find((question) => question.status === 'pending') ??
    open[0]
  if (!focus) return { filter: 'all', id: null }
  return { filter: focus.status === 'pending' ? 'pending' : 'all', id: focus.id }
}

export default function InboxView() {
  const { state, commands } = useStore()
  const { questions, items, policy, activeItemId } = state.snapshot
  const now = useNow()
  const [initial] = useState(() => initialFocus(questions, activeItemId))
  const [filter, setFilter] = useState<InboxFilter>(initial.filter)
  const [selectedId, setSelectedId] = useState<string | null>(initial.id)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [suggestingId, setSuggestingId] = useState<string | null>(null)
  const [sendingId, setSendingId] = useState<string | null>(null)
  const idsBeforeSimulation = useRef<Set<string> | null>(null)

  const sorted = useMemo(
    () => [...questions].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    [questions],
  )
  const counts = useMemo(() => {
    const total: Record<InboxFilter, number> = {
      pending: 0,
      drafted: 0,
      answered: 0,
      blocked: 0,
      all: questions.length,
    }
    for (const question of questions) {
      if (question.status !== 'expired') total[question.status] += 1
    }
    return total
  }, [questions])
  const visible = useMemo(
    () => (filter === 'all' ? sorted : sorted.filter((question) => question.status === filter)),
    [sorted, filter],
  )

  const selected =
    questions.find((question) => question.id === selectedId) ?? visible[0] ?? null

  // Fija la selección: una pregunta nueva no debe cambiar lo que se está escribiendo.
  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id)
  }, [selected, selectedId])

  useEffect(() => {
    const known = idsBeforeSimulation.current
    if (!known) return
    const fresh = questions.find((question) => !known.has(question.id))
    if (!fresh) return
    idsBeforeSimulation.current = null
    setFilter('all')
    setSelectedId(fresh.id)
  }, [questions])

  const item = selected ? items.find((candidate) => candidate.id === selected.itemId) : undefined
  const currency = currencyForSite(state.snapshot.ml.siteId)
  const context: InboxItemContext | null = item
    ? {
        item,
        price: priceOf(item, state.evaluations),
        comparison: comparisonFor(state, item),
        stage: stageFor(item, questions, state.decisions[item.id]),
      }
    : null
  const itemPolicy = item ? policyFor(policy, item.id) : null
  const offers = context
    ? counterOffers({ price: context.price, policy: itemPolicy, currency })
    : []
  const text = selected ? (edits[selected.id] ?? selected.draft ?? '') : ''
  const autoPilot = state.settings.autoPilot

  const setText = (questionId: string, value: string) =>
    setEdits((previous) => ({ ...previous, [questionId]: value }))

  const suggest = async (questionId: string) => {
    // Sugerir y enviar cambian el estado: con un filtro puesto, la fila desaparecería.
    setFilter('all')
    setSuggestingId(questionId)
    try {
      const draft = await commands.generateDraft(questionId)
      if (draft) setText(questionId, draft)
    } finally {
      setSuggestingId(null)
    }
  }

  const send = async (questionId: string, value: string) => {
    setFilter('all')
    setSendingId(questionId)
    // Guarda el texto enviado: si el servidor lo bloquea, sigue en el editor.
    setText(questionId, value)
    try {
      await commands.sendReply(questionId, value)
    } finally {
      setSendingId(null)
    }
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,2fr)_minmax(0,3fr)] gap-2.5 p-3 md:grid-cols-[290px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col gap-2">
        <Switch
          checked={autoPilot}
          onChange={(value) => commands.setSettings({ autoPilot: value })}
          label={autoPilot ? 'Piloto automático' : 'Aprobar antes de responder'}
          hint={
            autoPilot
              ? 'Las preguntas nuevas se responden solas si pasan el filtro.'
              : 'Nada se envía hasta que vos lo apruebes.'
          }
        />
        <InboxList
          questions={visible}
          counts={counts}
          filter={filter}
          onFilter={(next) => {
            setFilter(next)
            const first =
              next === 'all' ? sorted[0] : sorted.find((question) => question.status === next)
            setSelectedId(first?.id ?? null)
          }}
          items={items}
          photo={state.photo}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
          onSimulate={() => {
            idsBeforeSimulation.current = new Set(questions.map((question) => question.id))
            void commands.simulateQuestion()
          }}
          now={now}
        />
      </div>

      <section className="flex min-h-0 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
        {selected ? (
          <>
            <InboxConversation
              question={selected}
              context={context}
              photo={state.photo}
              policy={itemPolicy}
              offers={offers}
              currency={currency}
              editorText={text}
              suggesting={suggestingId === selected.id}
              onUseText={(value) => setText(selected.id, value)}
              onSuggest={() => void suggest(selected.id)}
              onOpenItem={(itemId) => {
                commands.selectItem(itemId)
                commands.setTab('room')
              }}
              now={now}
            />
            <InboxComposer
              question={selected}
              text={text}
              onChange={(value) => setText(selected.id, value)}
              onSend={() => void send(selected.id, text)}
              sending={sendingId === selected.id}
              autoPilot={autoPilot}
            />
          </>
        ) : (
          <div className="grid h-full place-items-center">
            <EmptyState
              icon={MessageSquare}
              title={questions.length > 0 ? 'Nada en este filtro' : 'Tu bandeja está al día'}
              body={
                questions.length > 0
                  ? 'Cambiá de filtro para ver las otras preguntas.'
                  : 'Cuando un comprador pregunte algo, vas a ver acá la pregunta y un borrador para responder.'
              }
            />
          </div>
        )}
      </section>
    </div>
  )
}
