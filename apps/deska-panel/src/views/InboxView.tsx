import { Check, MessageSquare, Send, ShieldAlert, Sparkles, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { detectContactLeaks, type BlockReason, type BuyerQuestion } from '@vendetodo/shared'
import {
  AntiBanBanner,
  Button,
  Chip,
  EmptyState,
  ItemThumb,
  Segmented,
} from '../components/ui'
import { money, relativeTime } from '../lib/format'
import { useStore } from '../lib/store'

const BLOCK_LABEL: Record<BlockReason, string> = {
  phone: 'teléfono',
  whatsapp: 'WhatsApp',
  email: 'email',
  url: 'link',
  social: 'red social',
  other_contact: 'contacto',
}

export default function InboxView() {
  const { state, commands } = useStore()
  const questions = state.snapshot.questions
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const selected = useMemo(
    () =>
      questions.find((question) => question.id === selectedId) ??
      questions.find((question) => question.status === 'pending') ??
      questions[0] ??
      null,
    [questions, selectedId],
  )

  useEffect(() => {
    if (!selected) {
      setDraft('')
      return
    }
    setDraft(selected.draft ?? '')
  }, [selected?.id, selected?.draft])

  const leaks = detectContactLeaks(draft)
  const item = selected
    ? state.snapshot.items.find((candidate) => candidate.id === selected.itemId)
    : null
  const currency = state.snapshot.evaluation?.currency ?? 'ARS'
  const policy = state.snapshot.policy

  return (
    <div className="grid h-full min-h-0 gap-3 p-3 md:grid-cols-[0.9fr_1.1fr]">
      <section className="flex min-h-0 flex-col overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <MessageSquare className="size-3.5 text-muted" />
          <span className="label">Bandeja</span>
          <Chip tone={questions.some((question) => question.status === 'pending') ? 'bad' : 'good'} className="ml-auto">
            {questions.filter((question) => question.status === 'pending').length} sin responder
          </Chip>
        </div>
        <ul className="scroll-y min-h-0 flex-1 divide-y divide-line">
          {questions.map((question) => (
            <li key={question.id}>
              <button
                type="button"
                onClick={() => setSelectedId(question.id)}
                className={`flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors ${
                  selected?.id === question.id ? 'bg-paper-2' : 'hover:bg-paper-2/50'
                }`}
              >
                <ItemThumb
                  photo={state.photo}
                  bbox={state.snapshot.items.find((candidate) => candidate.id === question.itemId)?.bbox}
                  size="sm"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[11px] font-semibold">
                      {state.snapshot.items.find((candidate) => candidate.id === question.itemId)?.name ??
                        question.itemId}
                    </span>
                    <QuestionStatus status={question.status} />
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug">{question.text}</span>
                  <span className="mt-1 block text-[9.5px] text-muted">
                    {question.asker ?? 'Comprador'} · {relativeTime(question.receivedAt)}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {questions.length === 0 ? (
            <li>
              <EmptyState
                icon={MessageSquare}
                title="Sin preguntas"
                body="Cuando llegue una pregunta de Mercado Libre, aparece acá con un borrador listo."
                action={
                  <Button size="sm" variant="secondary" onClick={() => void commands.simulateQuestion()}>
                    <Sparkles className="size-3" /> Simular pregunta
                  </Button>
                }
              />
            </li>
          ) : null}
        </ul>
      </section>

      <section className="scroll-y flex min-h-0 flex-col gap-2.5 pr-0.5">
        <div className="flex items-center gap-2 rounded-[12px] border border-line bg-card px-3 py-2 shadow-panel">
          <span className="min-w-0">
            <span className="block text-[11.5px] font-semibold">Piloto automático</span>
            <span className="block text-[10px] leading-snug text-muted">
              Responde solo si el texto pasa el filtro anti-ban.
            </span>
          </span>
          <div className="ml-auto">
            <Segmented
              value={state.settings.autoPilot ? 'auto' : 'aprobar'}
              options={[
                { value: 'auto', label: 'Automático' },
                { value: 'aprobar', label: 'Aprobar antes' },
              ]}
              onChange={(value) => commands.setSettings({ autoPilot: value === 'auto' })}
            />
          </div>
        </div>

        {selected ? (
          <>
            <div className="rounded-[14px] border border-line bg-card p-3 shadow-panel">
              <div className="flex items-center gap-2 text-[10.5px] text-muted">
                <span className="font-semibold text-ink">{item?.name ?? selected.itemId}</span>
                <span>·</span>
                <span>{selected.asker ?? 'Comprador'}</span>
                <Chip tone="outline" className="ml-auto">
                  {selected.status === 'answered' ? 'Respondida' : selected.status === 'blocked' ? 'Bloqueada' : 'Pendiente'}
                </Chip>
              </div>
              <div className="mt-2 rounded-[11px] border border-line bg-paper-2/60 px-3 py-2 text-[12px] leading-snug">
                {selected.text}
              </div>
              {selected.status === 'answered' && selected.answer ? (
                <div className="mt-2 rounded-[11px] border border-good/25 bg-good-soft px-3 py-2 text-[11.5px] leading-snug text-good">
                  <Check className="mb-0.5 inline size-3.5" /> {selected.answer}
                </div>
              ) : null}
              {selected.blockReasons.length > 0 ? (
                <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-bad">
                  <ShieldAlert className="size-3.5" /> Bloqueada por: {selected.blockReasons.map((reason) => BLOCK_LABEL[reason]).join(', ')}
                </p>
              ) : null}
            </div>

            <div className="rounded-[14px] border border-line bg-card p-3 shadow-panel">
              <div className="flex items-center gap-2">
                <Wand2 className="size-3.5 text-muted" />
                <span className="label">Respuesta del broker</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => void commands.generateDraft(selected.id).then(setDraft)}
                >
                  <Sparkles className="size-3" /> Sugerir
                </Button>
              </div>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="Escribí la respuesta. Sin teléfono, email, links ni redes."
                className="mt-2 w-full resize-none rounded-[10px] border border-line bg-paper px-2.5 py-2 text-[12px] leading-snug outline-none placeholder:text-faint focus:border-line-strong"
              />
              {leaks.length > 0 ? (
                <div className="mt-1.5">
                  <AntiBanBanner reasons={leaks.map((reason) => BLOCK_LABEL[reason])} />
                </div>
              ) : (
                <p className="mt-1.5 text-[10px] text-muted">
                  Listo para enviar. El servidor vuelve a validar el filtro anti-ban.
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {[
                  { label: 'Sigue disponible', text: 'Sí, sigue disponible. Cualquier duda me escribís por acá.' },
                  { label: 'Envío', text: 'Sí, hacemos envíos a todo el país con Mercado Envíos.' },
                  { label: 'Ver en persona', text: 'Sí, se puede ver sin compromiso. Coordinamos por acá.' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setDraft(preset.text)}
                    className="rounded-full border border-line px-2 py-1 text-[10px] font-semibold text-muted hover:border-line-strong hover:text-ink"
                  >
                    {preset.label}
                  </button>
                ))}
                {policy ? (
                  <Chip tone="neutral" className="ml-auto">
                    piso {money(policy.floorPrice, currency)}
                  </Chip>
                ) : null}
              </div>

              <div className="mt-2 flex items-center gap-1.5">
                <Button
                  variant="primary"
                  className="flex-1"
                  disabled={!draft.trim() || leaks.length > 0 || selected.status === 'answered'}
                  onClick={() => void commands.sendReply(selected.id, draft)}
                >
                  <Send className="size-3.5" /> {state.settings.autoPilot ? 'Enviar ahora' : 'Aprobar y enviar'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDraft('')
                    void commands.generateDraft(selected.id).then(setDraft)
                  }}
                >
                  <Wand2 className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="rounded-[12px] border border-line bg-card px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="label">Probar la demo</span>
                <Button
                  size="sm"
                  variant="quiet"
                  className="ml-auto"
                  onClick={() => void commands.simulateQuestion(selected.itemId)}
                >
                  <Sparkles className="size-3" /> Simular pregunta
                </Button>
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            icon={MessageSquare}
            title="Elegí una pregunta"
            body="La bandeja muestra la conversación y el borrador del broker."
          />
        )}
      </section>
    </div>
  )
}

function QuestionStatus({ status }: { status: BuyerQuestion['status'] }) {
  if (status === 'pending') return <Chip tone="bad">Pendiente</Chip>
  if (status === 'drafted') return <Chip tone="info">Borrador</Chip>
  if (status === 'answered') return <Chip tone="good">Respondida</Chip>
  if (status === 'blocked') return <Chip tone="bad">Bloqueada</Chip>
  return <Chip tone="neutral">Vencida</Chip>
}
