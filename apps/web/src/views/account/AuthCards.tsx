import { CheckCircle2, Cloud, Loader2, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button, Card, Field, SectionTitle, TextInput } from '../../components/ui'
import { sendMagicLink } from '../../lib/cloud'
import { errorMessage } from './helpers'

export function SetupCard({
  onNavigate,
}: {
  onNavigate?: (path: '/' | '/cuenta' | '/ajustes') => void
}) {
  return (
    <Card className="space-y-3 p-4">
      <SectionTitle icon={Cloud} title="La cuenta online no está disponible acá" />
      <p className="text-[14px] leading-snug text-muted">
        Este sitio está funcionando en modo local. Podés escanear objetos de tu casa, calcular lo
        que te queda limpio y ensayar respuestas desde la pantalla principal sin crear una cuenta.
      </p>
      <div>
        <a
          href="/"
          onClick={(event) => {
            if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            onNavigate('/')
          }}
          className="inline-flex h-9 select-none items-center justify-center rounded-full bg-accent px-3.5 text-[14px] font-semibold text-accent-ink transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.97]"
        >
          Ir a la pantalla principal
        </a>
      </div>
    </Card>
  )
}

export function MagicLinkCard({
  onNavigate,
}: {
  onNavigate?: (path: '/' | '/cuenta' | '/ajustes') => void
}) {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!email.trim()) {
      setError('Escribí tu correo electrónico.')
      return
    }
    setSending(true)
    setError(null)
    try {
      await sendMagicLink(email)
      setSent(true)
    } catch (err: unknown) {
      setError(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
            <Mail className="size-5" />
          </span>
          <div>
            <h1 className="display text-[22px] leading-tight">Tu cuenta de Solva</h1>
            <p className="mt-1 text-[14px] leading-snug text-muted">
              Entrá sin contraseña. Te enviamos un enlace a tu correo para abrir tu espacio en este
              navegador.
            </p>
          </div>
        </div>

        {sent ? (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-2xl bg-good-soft px-3.5 py-3 text-[14px] leading-snug text-good">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <span>
                Te enviamos un enlace a <strong className="font-semibold">{email.trim()}</strong>.
                Abrilo desde este navegador para entrar.
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSent(false)
                setError(null)
              }}
            >
              Usar otro correo
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <Field label="Correo electrónico" htmlFor="cloud-email">
              <TextInput
                id="cloud-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="nombre@ejemplo.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={sending}
              />
            </Field>
            {error ? (
              <p className="text-[13px] leading-snug text-bad" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" size="lg" disabled={sending} className="w-full">
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
              {sending ? 'Enviando enlace…' : 'Recibir enlace por correo'}
            </Button>
          </form>
        )}

        <p className="text-[13px] leading-snug text-faint">
          ¿Solo querés probar? Podés volver a la{' '}
          <a
            href="/"
            onClick={(event) => {
              if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              onNavigate('/')
            }}
            className="font-semibold text-ink underline-offset-2 hover:underline"
          >
            pantalla principal sin cuenta
          </a>
          .
        </p>
      </div>
    </Card>
  )
}
