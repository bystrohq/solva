import { AlertCircle, Info, Loader2, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import type { BuyerQuestion, RoomItem } from '@solva/shared'
import { Button, Card, Chip, EmptyState, SectionTitle, cx } from '../../components/ui'
import { CloudApiError } from '../../lib/cloud'
import { relativeTime } from '../../lib/format'
import { errorMessage, questionStatusLabel } from './helpers'

export interface QuestionsSectionProps {
  questions: BuyerQuestion[]
  items: RoomItem[]
  mlConnected: boolean
  replying: boolean
  onReply: (questionId: string, answer: string) => Promise<void>
}

export function QuestionsSection({
  questions,
  items,
  mlConnected,
  replying,
  onReply,
}: QuestionsSectionProps) {
  const pendingCount = questions.filter(
    (question) => question.status === 'pending' || question.status === 'drafted',
  ).length

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
        <SectionTitle
          icon={MessageCircle}
          title="Preguntas de compradores"
          hint={`${pendingCount} sin responder`}
        />
      </div>
      {questions.length === 0 ? (
        <EmptyState
          icon={MessageCircle}
          title="No hay preguntas todavía"
          body={
            mlConnected
              ? 'Sincronizá Mercado Libre para buscar preguntas nuevas sin responder.'
              : 'Conectá Mercado Libre para leer y responder preguntas.'
          }
        />
      ) : (
        <div className="space-y-2 px-3 pb-3">
          {questions.map((question) => (
            <QuestionCard
              key={question.id}
              question={question}
              item={items.find((candidate) => candidate.id === question.itemId)}
              onReply={onReply}
              disabled={replying}
            />
          ))}
        </div>
      )}
    </Card>
  )
}

interface InlineFeedback {
  tone: 'bad' | 'info'
  message: string
}

const LEAK_REASON_LABEL: Record<string, string> = {
  phone: 'teléfono',
  whatsapp: 'WhatsApp',
  email: 'correo electrónico',
  url: 'enlace externo',
  social: 'red social',
}

function formatLeakReasons(reasons: readonly string[]): string {
  const translated = reasons
    .map((reason) => LEAK_REASON_LABEL[reason] ?? reason)
    .filter(Boolean)
  const unique = Array.from(new Set(translated))
  return unique.join(', ')
}

function extractErrorReasons(details: unknown): string[] {
  if (typeof details !== 'object' || details === null || !('reasons' in details)) {
    return []
  }
  const raw = (details as { reasons?: unknown }).reasons
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is string => typeof item === 'string')
}

export function QuestionCard({
  question,
  item,
  onReply,
  disabled,
}: {
  question: BuyerQuestion
  item?: RoomItem
  onReply: (questionId: string, answer: string) => Promise<void>
  disabled: boolean
}) {
  const [answer, setAnswer] = useState(question.draft ?? '')
  const [open, setOpen] = useState(
    question.status === 'pending' || question.status === 'drafted',
  )
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<InlineFeedback | null>(null)

  const answered = question.status === 'answered'
  const expired = question.status === 'expired'
  const blockedReasons =
    question.status === 'blocked' && question.blockReasons?.length
      ? formatLeakReasons(question.blockReasons)
      : ''

  const send = async () => {
    const text = answer.trim()
    if (!text) {
      setFeedback({ tone: 'bad', message: 'Escribí una respuesta antes de enviar.' })
      return
    }
    setSending(true)
    setFeedback(null)
    try {
      await onReply(question.id, text)
      setOpen(false)
    } catch (err: unknown) {
      if (err instanceof CloudApiError) {
        switch (err.code) {
          case 'contact_leak': {
            const detailList = formatLeakReasons(extractErrorReasons(err.details))
            const suffix = detailList ? ` (${detailList})` : ''
            setFeedback({
              tone: 'bad',
              message: `No se envió a Mercado Libre: detectamos datos de contacto${suffix}. Sacalos y volvé a enviar para proteger tu cuenta.`,
            })
            break
          }
          case 'already_answered':
            setFeedback({
              tone: 'info',
              message: 'Esta pregunta ya fue respondida en Mercado Libre. Actualizamos tu bandeja.',
            })
            setOpen(false)
            break
          case 'question_expired':
            setFeedback({
              tone: 'bad',
              message:
                'Esta pregunta ya no acepta respuesta en Mercado Libre porque venció o cerró la publicación.',
            })
            setOpen(false)
            break
          case 'reply_sync_failed':
            setFeedback({
              tone: 'info',
              message:
                'La respuesta ya se envió a Mercado Libre, pero faltó actualizar el estado en Solva. Tocá Sincronizar antes de volver a enviar.',
            })
            setOpen(false)
            break
          default:
            setFeedback({ tone: 'bad', message: errorMessage(err) })
            break
        }
      } else {
        setFeedback({ tone: 'bad', message: errorMessage(err) })
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="rounded-2xl bg-paper p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] leading-snug">{question.text}</p>
          <p className="mt-1 text-[13px] text-muted">
            {question.asker ?? 'Comprador'} · {item?.name ?? 'Publicación'} ·{' '}
            {relativeTime(question.receivedAt)}
          </p>
        </div>
        <Chip
          tone={
            answered
              ? 'good'
              : question.status === 'blocked'
                ? 'bad'
                : question.status === 'drafted'
                  ? 'accent'
                  : 'neutral'
          }
        >
          {questionStatusLabel(question.status)}
        </Chip>
      </div>

      {answered && question.answer ? (
        <p className="mt-2 rounded-xl bg-card px-3 py-2 text-[13px] leading-snug text-muted">
          <strong className="font-semibold text-ink">Respondiste:</strong> {question.answer}
        </p>
      ) : null}

      {!feedback && !answered && blockedReasons ? (
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-bad-soft px-3 py-2 text-[13px] leading-snug text-bad">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>
            El envío anterior se frenó porque incluía {blockedReasons}. Editalo sin datos de
            contacto para responder en Mercado Libre.
          </span>
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.tone === 'bad' ? 'alert' : 'status'}
          className={cx(
            'mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-[13px] leading-snug',
            feedback.tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-info-soft text-info',
          )}
        >
          {feedback.tone === 'bad' ? (
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {expired && !answered ? (
        <p className="mt-2 text-[13px] leading-snug text-muted">
          Esta pregunta ya no admite respuesta en Mercado Libre.
        </p>
      ) : null}

      {!answered && !expired ? (
        open ? (
          <div className="mt-2 space-y-2">
            <textarea
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              rows={3}
              maxLength={2000}
              aria-label="Respuesta para el comprador"
              placeholder="Respondé sin teléfonos, correos ni enlaces externos…"
              className="field w-full resize-none px-3 py-2 text-[14px] leading-snug outline-none placeholder:text-faint"
              disabled={sending || disabled}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => void send()}
                disabled={sending || disabled}
              >
                {sending ? <Loader2 className="size-4 animate-spin" /> : null}
                Responder en Mercado Libre
              </Button>
              <span className="text-[13px] text-muted">
                El filtro anti-ban frena datos de contacto antes de enviar.
              </span>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => setOpen(true)}>
            Responder
          </Button>
        )
      ) : null}
    </div>
  )
}
