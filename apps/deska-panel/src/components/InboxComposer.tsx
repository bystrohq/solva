import { Lock, Send, ShieldCheck } from 'lucide-react'
import { useMemo } from 'react'
import { detectContactLeaks, type BuyerQuestion } from '@vendetodo/shared'
import { ANSWER_MAX_LENGTH, BLOCK_LABEL, REPLY_PRESETS } from './InboxShared'
import { AntiBanBanner, Button } from './ui'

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
  const leaks = useMemo(() => detectContactLeaks(text), [text])

  if (question.status === 'answered' || question.status === 'expired') {
    return (
      <div className="border-t border-line bg-paper-2/50 px-3 py-2.5">
        <textarea
          value={question.answer ?? ''}
          readOnly
          disabled
          rows={2}
          aria-label="Respuesta enviada"
          className="w-full resize-none rounded-[10px] border border-line bg-paper-2 px-2.5 py-2 text-[12px] leading-snug text-muted"
        />
        <p className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-muted">
          <Lock className="size-3" />
          {question.status === 'answered'
            ? 'Ya respondiste esta pregunta. No se puede editar.'
            : 'La pregunta venció y ya no admite respuesta.'}
        </p>
      </div>
    )
  }

  const blocked = leaks.length > 0
  const canSend = text.trim().length > 0 && !blocked && !sending

  return (
    <div className="border-t border-line bg-paper-2/50 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1">
        {REPLY_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange(preset.text)}
            className="rounded-full border border-line bg-card px-2 py-1 text-[10px] font-semibold text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            {preset.label}
          </button>
        ))}
        <span className="num ml-auto text-[10px] text-faint" aria-live="off">
          {text.length}/{ANSWER_MAX_LENGTH}
        </span>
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
        rows={3}
        maxLength={ANSWER_MAX_LENGTH}
        aria-label="Tu respuesta"
        aria-invalid={blocked}
        placeholder="Escribí tu respuesta. Sin teléfono, email, links ni redes."
        className={`mt-1.5 w-full resize-none rounded-[10px] border bg-card px-2.5 py-2 text-[12px] leading-snug outline-none placeholder:text-faint ${
          blocked ? 'border-bad' : 'border-line focus:border-line-strong'
        }`}
      />
      {blocked ? (
        <div role="alert" className="mt-1">
          <AntiBanBanner reasons={leaks.map((reason) => BLOCK_LABEL[reason])} />
        </div>
      ) : null}
      <div className="mt-1.5 flex items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[10px] leading-snug text-muted">
          <ShieldCheck className="size-3.5 shrink-0" />
          El servidor vuelve a revisar el texto antes de enviarlo.
        </span>
        <Button variant="primary" disabled={!canSend} onClick={onSend}>
          <Send className="size-3.5" />
          {sending ? 'Enviando…' : autoPilot ? 'Enviar ahora' : 'Aprobar y enviar'}
        </Button>
      </div>
    </div>
  )
}
