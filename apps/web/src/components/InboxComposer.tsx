import { Lock, Send, ShieldCheck } from 'lucide-react'
import { useMemo } from 'react'
import { detectAllContactLeaks, type BuyerQuestion } from '@solva/shared'
import { ANSWER_MAX_LENGTH, BLOCK_LABEL, REPLY_PRESETS } from './InboxShared'
import { AntiBanBanner, Button, cx } from './ui'

export function InboxComposer({
  question,
  text,
  onChange,
  onSend,
  sending,
  autoPilot,
}: {
  question: BuyerQuestion
  text: string
  onChange: (text: string) => void
  onSend: () => void
  sending: boolean
  autoPilot: boolean
}) {
  const leaks = useMemo(() => detectAllContactLeaks(text), [text])

  if (question.status === 'answered' || question.status === 'expired') {
    return (
      <div className="px-4 pb-4 pt-2">
        <textarea
          value={question.answer ?? ''}
          readOnly
          disabled
          rows={2}
          aria-label="Respuesta enviada"
          className="w-full resize-none rounded-2xl bg-paper-2 px-3 py-2.5 text-[14px] leading-snug text-muted"
        />
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-muted">
          <Lock className="size-3.5" />
          {question.status === 'answered' ? 'Ya la respondiste.' : 'La pregunta venció.'}
        </p>
      </div>
    )
  }

  const blocked = leaks.length > 0
  const canSend = text.trim().length > 0 && !blocked && !sending

  return (
    <div className="px-4 pb-4 pt-2">
      <div className="flex flex-wrap items-center gap-1">
        {REPLY_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange(preset.text)}
            className="h-8 rounded-full bg-paper-2 px-3 text-[13px] font-semibold text-muted transition-[background-color,color,transform] duration-150 hover:text-ink active:scale-95"
          >
            {preset.label}
          </button>
        ))}
        {text.length > ANSWER_MAX_LENGTH * 0.8 ? (
          <span className="num ml-auto text-[13px] text-muted" aria-live="off">
            {text.length}/{ANSWER_MAX_LENGTH}
          </span>
        ) : null}
      </div>
      <textarea
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && canSend) {
            event.preventDefault()
            onSend()
          }
        }}
        rows={2}
        maxLength={ANSWER_MAX_LENGTH}
        aria-label="Tu respuesta"
        aria-invalid={blocked}
        placeholder="Escribí tu respuesta…"
        className={cx(
          'field mt-1.5 w-full resize-none px-3 py-2 text-[14px] leading-snug outline-none placeholder:text-faint',
          blocked && 'bg-bad-soft!',
        )}
      />
      {blocked ? (
        <div role="alert" className="pop mt-1.5">
          <AntiBanBanner reasons={leaks.map((reason) => BLOCK_LABEL[reason])} />
        </div>
      ) : null}
      <div className="mt-2 flex items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] leading-snug text-muted">
          <ShieldCheck className="size-4 shrink-0" />
          Sin teléfonos ni links
        </span>
        <Button variant="primary" disabled={!canSend} onClick={onSend}>
          <Send className="size-4" />
          {sending ? 'Enviando…' : autoPilot ? 'Enviar ahora' : 'Aprobar y enviar'}
        </Button>
      </div>
    </div>
  )
}
