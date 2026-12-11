import { AlertCircle, Check, ShieldCheck } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import type { detectContactLeaks } from '@vendetodo/shared/contact'
import { cx } from '../lib/cx'
import { DEMO_QUESTION, HERO_OBJECT } from '../lib/demo'
import { Button } from './ui'

type Detector = typeof detectContactLeaks
type BlockReason = ReturnType<Detector>[number]

/**
 * El filtro vive en el módulo de acciones de Deska, que también define los
 * schemas zod. Se carga cuando esta sección se acerca, así zod no pesa en el
 * primer pintado. Es la misma función del panel y del servidor, no una copia.
 */
function useDetector(): Detector | null {
  const [detector, setDetector] = useState<Detector | null>(null)
  useEffect(() => {
    const section = document.getElementById('conversacion')
    if (!section) return
    let cancelled = false
    const load = () =>
      import('@vendetodo/shared/contact').then((module) => {
        if (!cancelled) setDetector(() => module.detectContactLeaks)
      })
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        observer.disconnect()
        void load()
      },
      { rootMargin: '900px 0px' },
    )
    observer.observe(section)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [])
  return detector
}

const REASON_LABEL: Record<BlockReason, string> = {
  phone: 'teléfono',
  whatsapp: 'WhatsApp',
  email: 'email',
  url: 'link',
  social: 'redes sociales',
  other_contact: 'datos de contacto',
}

// La primera es la del guion de la demo (docs/DEMO_SCRIPT.md).
const SAMPLES: { label: string; text: string }[] = [
  { label: 'Con teléfono', text: 'Te paso mi número 11 5555 1234 y coordinamos' },
  { label: 'Con WhatsApp', text: 'Escribime por WhatsApp y lo vemos' },
  { label: 'Con un link', text: 'Mirá más fotos en www.ejemplo.com' },
  {
    label: 'Sin contacto',
    text: 'Sí, hacemos envíos a Córdoba por Mercado Envíos. El plazo lo ves al calcular el envío en la publicación.',
  },
]

const FIRST_SAMPLE = SAMPLES[0]?.text ?? ''

function listReasons(reasons: BlockReason[]): string {
  const labels = reasons.map((reason) => REASON_LABEL[reason])
  if (labels.length <= 1) return labels.join('')
  return `${labels.slice(0, -1).join(', ')} y ${labels.at(-1)}`
}

export default function Guard() {
  return (
    <section id="conversacion" aria-labelledby="guard-title" className="page py-16 md:py-28">
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:gap-16">
        <div className="scroll-in lg:sticky lg:top-28">
          <p className="eyebrow">Cuidamos tu cuenta</p>
          <h2 id="guard-title" className="title mt-3">
            La conversación no sale de Mercado Libre.
          </h2>
          <p className="lede mt-4 max-w-[40ch]">
            Teléfonos, WhatsApp, emails, links y redes se bloquean antes de enviar. Mercado Libre sanciona a quien saca
            la venta del sitio; VendeTodo no te deja hacerlo ni por error.
          </p>
        </div>
        <Composer />
      </div>
    </section>
  )
}

/** El mismo filtro del panel y del servidor (`detectContactLeaks`), corriendo en vivo. */
function Composer() {
  const fieldId = useId()
  const [text, setText] = useState(FIRST_SAMPLE)
  const [sent, setSent] = useState(false)
  const detect = useDetector()
  const reasons = useMemo(() => (detect ? detect(text) : []), [detect, text])
  const blocked = reasons.length > 0
  const empty = text.trim().length === 0

  const update = (next: string) => {
    setText(next)
    setSent(false)
  }

  return (
    <div className="scroll-in rounded-[20px] bg-card p-4 shadow-panel md:p-5">
      <div className="flex items-center gap-2">
        <span className="text-[14px] font-semibold">{DEMO_QUESTION.asker}</span>
        <span className="text-[13px] text-faint">· {HERO_OBJECT.name}</span>
      </div>
      <p className="mt-2 rounded-[12px] bg-paper-2 px-3 py-2 text-[15px] leading-snug">{DEMO_QUESTION.text}</p>

      <label htmlFor={fieldId} className="label mt-5 block">
        Tu respuesta
      </label>
      <textarea
        id={fieldId}
        value={text}
        onChange={(event) => update(event.target.value)}
        rows={3}
        aria-invalid={blocked}
        aria-describedby={`${fieldId}-status`}
        className="field mt-1.5 block w-full resize-none px-3 py-2.5 text-[15px] leading-snug text-ink outline-none placeholder:text-faint"
        placeholder="Escribí como le contestarías"
      />

      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Probar con un ejemplo">
        {SAMPLES.map((sample) => (
          <button
            key={sample.label}
            type="button"
            onClick={() => update(sample.text)}
            aria-pressed={text === sample.text}
            className={cx(
              'inline-flex h-8 items-center rounded-full px-3 text-[13px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97]',
              text === sample.text
                ? 'bg-ink text-paper'
                : 'bg-paper-2 text-muted hover:bg-[color-mix(in_srgb,var(--vt-paper-2)_82%,var(--vt-ink))] hover:text-ink',
            )}
          >
            {sample.label}
          </button>
        ))}
      </div>

      <div id={`${fieldId}-status`} className="mt-4 min-h-[44px]" aria-live="polite">
        {blocked ? (
          <p
            key={reasons.join()}
            className="pop flex items-start gap-2 rounded-xl bg-bad-soft px-3 py-2 text-[14px] leading-snug text-bad"
          >
            <AlertCircle className="mt-px size-4 shrink-0" strokeWidth={2.4} />
            <span>
              <span className="font-semibold">Bloqueado: {listReasons(reasons)}.</span> Sacá el dato de contacto para
              poder enviar.
            </span>
          </p>
        ) : sent ? (
          <p className="rise inline-flex items-center gap-1.5 py-2 text-[14px] font-semibold text-good">
            <Check className="size-4" strokeWidth={3} />
            Enviada. Es una demo: no salió a ningún lado.
          </p>
        ) : !detect ? (
          <p className="flex items-center gap-2 py-2 text-[14px] text-muted">
            <span className="h-1 w-8 overflow-hidden rounded-full bg-paper-2">
              <span className="scanning block h-full w-full" />
            </span>
            Revisando la respuesta…
          </p>
        ) : empty ? (
          <p className="py-2 text-[14px] text-muted">Escribí una respuesta para probar el filtro.</p>
        ) : (
          <p className="fade inline-flex items-center gap-1.5 py-2 text-[14px] font-medium text-good">
            <ShieldCheck className="size-4" strokeWidth={2.4} />
            Sin datos de contacto. Lista para enviar.
          </p>
        )}
      </div>

      <div className="mt-2 flex justify-end">
        <Button variant="primary" size="md" disabled={!detect || blocked || empty || sent} onClick={() => setSent(true)}>
          <Check className="size-4" strokeWidth={2.6} />
          Aprobar y enviar
        </Button>
      </div>
    </div>
  )
}
