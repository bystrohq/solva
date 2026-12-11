/**
 * Cuenta cloud de Solva.
 *
 * Ruta `/cuenta`. Vive fuera del shell de la app para no mezclar el estado
 * demo/local con una sesión real. Si las variables VITE_* no están definidas,
 * la página explica el setup y deja volver a la app.
 */
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Package,
  Plug,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type {
  BuyerQuestion,
  CloudHealthResponse,
  CloudMe,
  PanelSnapshot,
  RoomItem,
} from '@solva/shared'
import { STATUS_LABEL } from '../lib/constants'
import {
  CloudApiError,
  cloudConnectMlUrl,
  cloudDisconnectMl,
  cloudHealth,
  cloudMe,
  cloudQuestions,
  cloudReplyQuestion,
  cloudState,
  cloudSyncMl,
  getCloudSession,
  isCloudConfigured,
  sendMagicLink,
  signOutCloud,
  subscribeCloudAuth,
  type CloudSession,
} from '../lib/cloud'
import { money, relativeTime } from '../lib/format'
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Field,
  SectionTitle,
  Stat,
  TextInput,
  cx,
} from '../components/ui'

type Busy = 'refresh' | 'sync' | 'connect' | 'disconnect' | 'reply' | null

export default function AccountPage() {
  const [sessionReady, setSessionReady] = useState(false)
  const [session, setSession] = useState<CloudSession | null>(null)
  const [health, setHealth] = useState<CloudHealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [me, setMe] = useState<CloudMe | null>(null)
  const [snapshot, setSnapshot] = useState<PanelSnapshot | null>(null)
  const [questions, setQuestions] = useState<BuyerQuestion[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const busyRef = useRef(false)
  const autoSyncedRef = useRef(false)

  useEffect(() => {
    document.title = 'Cuenta · Solva'
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const authError =
      params.get('error_description') ??
      hashParams.get('error_description') ??
      params.get('error') ??
      hashParams.get('error')
    if (authError) {
      setError('El link mágico expiró o ya se usó. Pedí uno nuevo desde esta página.')
    }

    const ml = params.get('ml')
    if (ml === 'connected') {
      setNotice('Mercado Libre conectado. Sincronizando tus publicaciones…')
    } else if (ml === 'error') {
      setError(mlReasonMessage(params.get('reason')))
    }
    if (ml) {
      params.delete('ml')
      params.delete('reason')
      params.delete('site')
      const query = params.toString()
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`,
      )
    }
  }, [])

  useEffect(() => {
    let active = true
    void cloudHealth()
      .then((body) => {
        if (active) setHealth(body)
      })
      .catch((err: unknown) => {
        if (active) setHealthError(errorMessage(err))
      })

    void getCloudSession()
      .then((current) => {
        if (active) {
          setSession(current)
          setSessionReady(true)
        }
      })
      .catch(() => {
        if (active) setSessionReady(true)
      })

    const unsubscribe = subscribeCloudAuth((next) => {
      setSession(next)
      setSessionReady(true)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const refreshAll = useCallback(async () => {
    if (!session) return
    setBusy('refresh')
    setError(null)
    try {
      const [meBody, stateBody, questionsBody] = await Promise.all([
        cloudMe(),
        cloudState(),
        cloudQuestions(),
      ])
      setMe(meBody)
      setSnapshot(stateBody)
      setQuestions(questionsBody.questions)
    } catch (err: unknown) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }, [session])

  useEffect(() => {
    if (!session) {
      setMe(null)
      setSnapshot(null)
      setQuestions([])
      autoSyncedRef.current = false
      return
    }
    void refreshAll()
  }, [session, refreshAll])

  const syncNow = useCallback(
    async (silent = false) => {
      if (busyRef.current) return
      busyRef.current = true
      if (!silent) setBusy('sync')
      setError(null)
      try {
        const result = await cloudSyncMl()
        setNotice(
          `Sincronizamos ${plural(result.items, 'publicación', 'publicaciones')} y ${plural(
            result.questions,
            'pregunta',
            'preguntas',
          )}.`,
        )
        await refreshAll()
      } catch (err: unknown) {
        // El sync automático también avisa: si falla, el "Sincronizando…" quedaría colgado.
        setNotice(null)
        setError(errorMessage(err))
      } finally {
        busyRef.current = false
        if (!silent) setBusy(null)
      }
    },
    [refreshAll],
  )

  // Primera vez que hay conexión ML sin sync: traemos las publicaciones solas.
  useEffect(() => {
    if (!session || !snapshot?.ml.connected || snapshot.ml.lastSyncAt) return
    if (autoSyncedRef.current) return
    autoSyncedRef.current = true
    void syncNow(true)
  }, [session, snapshot, syncNow])

  const connectMl = useCallback(async () => {
    setBusy('connect')
    setError(null)
    try {
      const url = await cloudConnectMlUrl()
      window.location.assign(url)
    } catch (err: unknown) {
      setError(errorMessage(err))
      setBusy(null)
    }
  }, [])

  const disconnectMl = useCallback(async () => {
    if (!window.confirm('¿Desconectar Mercado Libre de esta cuenta? Vas a tener que autorizar de nuevo.')) {
      return
    }
    setBusy('disconnect')
    setError(null)
    try {
      await cloudDisconnectMl()
      setNotice('Mercado Libre desconectado.')
      await refreshAll()
    } catch (err: unknown) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }, [refreshAll])

  const reply = useCallback(
    async (questionId: string, answer: string) => {
      setBusy('reply')
      setError(null)
      try {
        const updated = await cloudReplyQuestion(questionId, answer)
        setQuestions((current) =>
          current.map((question) => (question.id === updated.id ? updated : question)),
        )
        setNotice('Respuesta enviada.')
        await refreshAll()
      } catch (err: unknown) {
        setError(errorMessage(err))
        throw err
      } finally {
        setBusy(null)
      }
    },
    [refreshAll],
  )

  const logout = useCallback(async () => {
    await signOutCloud()
    setMe(null)
    setSnapshot(null)
    setQuestions([])
    setNotice('Sesión cerrada.')
  }, [])

  return (
    <div className="page bg-paper text-ink">
      <header className="sticky top-0 z-10 bg-paper/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[760px] items-center gap-3 px-4 pt-[var(--solva-safe-top)]">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[13px] font-semibold text-muted transition-colors hover:bg-paper-2 hover:text-ink"
          >
            <ArrowLeft className="size-4" />
            Volver a la app
          </a>
          <span className="ml-auto inline-flex items-center gap-2 text-[13px] font-semibold text-muted">
            <span className="grid size-7 place-items-center rounded-full bg-accent text-accent-ink">
              <Cloud className="size-4" />
            </span>
            Cuenta cloud
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[760px] space-y-4 px-4 pb-[calc(28px+var(--solva-safe-bottom))] pt-2">
        {!isCloudConfigured() ? <SetupCard /> : null}

        {healthError && isCloudConfigured() ? (
          <Banner tone="bad" title="No pude hablar con el API cloud" body={healthError} />
        ) : null}

        {health && !health.supabase.configured ? (
          <Banner
            tone="bad"
            title="Falta Supabase en el API cloud"
            body="El server no tiene SUPABASE_URL, SUPABASE_ANON_KEY o SUPABASE_SERVICE_ROLE_KEY."
          />
        ) : null}

        {error ? <Banner tone="bad" title="Algo no salió" body={error} onClose={() => setError(null)} /> : null}
        {notice ? <Banner tone="good" title={notice} onClose={() => setNotice(null)} /> : null}

        {!sessionReady ? (
          <Card className="flex items-center justify-center gap-2 px-4 py-12 text-[14px] text-muted">
            <Loader2 className="size-4 animate-spin" />
            Cargando tu cuenta…
          </Card>
        ) : session ? (
          <Dashboard
            session={session}
            health={health}
            me={me}
            snapshot={snapshot}
            questions={questions}
            busy={busy}
            onRefresh={() => void refreshAll()}
            onConnect={() => void connectMl()}
            onSync={() => void syncNow()}
            onDisconnect={() => void disconnectMl()}
            onReply={reply}
            onLogout={() => void logout()}
          />
        ) : isCloudConfigured() ? (
          <MagicLinkCard />
        ) : null}

        <p className="px-1 text-center text-[13px] leading-snug text-muted">
          Solva nunca pide tu contraseña de Mercado Libre. La autorización se hace en el sitio de ML y
          los tokens quedan cifrados en el servidor.
        </p>
      </main>
    </div>
  )
}

function SetupCard() {
  return (
    <Card className="space-y-3 p-4">
      <SectionTitle icon={Cloud} title="La cuenta cloud no está configurada" />
      <p className="text-[14px] leading-snug text-muted">
        Para activar Supabase Auth y la conexión de Mercado Libre por usuario, definí estas variables
        en Vercel y volvé a desplegar:
      </p>
      <ul className="space-y-1 rounded-2xl bg-paper-2 p-3 text-[13px] leading-relaxed">
        <li>
          <code className="font-semibold">VITE_SUPABASE_URL</code>
        </li>
        <li>
          <code className="font-semibold">VITE_SUPABASE_ANON_KEY</code>
        </li>
        <li>
          <code className="font-semibold">VITE_CLOUD_API_BASE</code>
        </li>
      </ul>
      <p className="text-[13px] leading-snug text-muted">
        El service role y el secreto de Mercado Libre van sólo en el API cloud, nunca acá.
      </p>
      <a
        href="/"
        className="inline-flex h-9 items-center justify-center rounded-full bg-accent px-3.5 text-[14px] font-semibold text-accent-ink"
      >
        Seguir en modo demo
      </a>
    </Card>
  )
}

function MagicLinkCard() {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!email.trim()) {
      setError('Escribí tu email.')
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
              Entrá con un link mágico. Sin contraseñas: te mandamos un correo y volvés acá con tu
              sesión.
            </p>
          </div>
        </div>

        {sent ? (
          <div className="flex items-start gap-2 rounded-2xl bg-good-soft px-3.5 py-3 text-[14px] leading-snug text-good">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>
              Te mandamos el link a <strong className="font-semibold">{email.trim()}</strong>. Abrilo
              en este mismo navegador para entrar.
            </span>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <Field label="Email" htmlFor="cloud-email">
              <TextInput
                id="cloud-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="vos@ejemplo.com"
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
              {sending ? 'Enviando…' : 'Enviar link mágico'}
            </Button>
          </form>
        )}

        <p className="text-[13px] leading-snug text-faint">
          ¿Sólo querés probar? Podés volver a la{' '}
          <a href="/" className="font-semibold text-ink underline-offset-2 hover:underline">
            app en modo demo
          </a>
          .
        </p>
      </div>
    </Card>
  )
}

function Dashboard({
  session,
  health,
  me,
  snapshot,
  questions,
  busy,
  onRefresh,
  onConnect,
  onSync,
  onDisconnect,
  onReply,
  onLogout,
}: {
  session: CloudSession
  health: CloudHealthResponse | null
  me: CloudMe | null
  snapshot: PanelSnapshot | null
  questions: BuyerQuestion[]
  busy: Busy
  onRefresh: () => void
  onConnect: () => void
  onSync: () => void
  onDisconnect: () => void
  onReply: (questionId: string, answer: string) => Promise<void>
  onLogout: () => void
}) {
  const ml = me?.ml ?? snapshot?.ml ?? null
  const items = snapshot?.items ?? []
  const pendingQuestions = questions.filter(
    (question) => question.status === 'pending' || question.status === 'drafted',
  )
  const published = items.filter((item) => item.status === 'published').length
  const currency = me?.tenant.currency ?? 'ARS'

  return (
    <>
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-paper-2 text-ink">
          <ShieldCheck className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">
            {me?.user.displayName ?? session.user.name ?? session.user.email ?? 'Tu cuenta'}
          </p>
          <p className="truncate text-[13px] text-muted">
            {session.user.email ?? 'Sesión activa'} · {me?.tenant.name ?? 'Cargando espacio…'}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onLogout}>
          <LogOut className="size-4" />
          Cerrar sesión
        </Button>
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <span
            className={cx(
              'grid size-10 shrink-0 place-items-center rounded-full',
              ml?.connected ? 'bg-good-soft text-good' : 'bg-paper-2 text-muted',
            )}
          >
            <Plug className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">Mercado Libre</p>
            <p className="text-[13px] leading-snug text-muted">
              {ml?.connected
                ? `${ml.nickname ?? 'Cuenta conectada'} · ${ml.siteId} · ${tokenHealthLabel(ml.tokenHealth)}`
                : 'Conectá tu cuenta para traer publicaciones y preguntas reales.'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Chip tone={ml?.connected ? 'good' : 'neutral'}>
                {ml?.connected ? 'Conectada' : 'Sin conectar'}
              </Chip>
              {ml?.lastSyncAt ? (
                <Chip tone="neutral">Sincronizada {relativeTime(ml.lastSyncAt)}</Chip>
              ) : null}
              {health ? <Chip tone="neutral">API cloud ok</Chip> : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onConnect} disabled={busy === 'connect'}>
            {busy === 'connect' ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plug className="size-4" />
            )}
            {ml?.connected ? 'Reconectar' : 'Conectar Mercado Libre'}
          </Button>
          {ml?.connected ? (
            <Button onClick={onSync} disabled={busy === 'sync'}>
              {busy === 'sync' ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              Sincronizar
            </Button>
          ) : null}
          {ml?.connected ? (
            <Button variant="ghost" onClick={onDisconnect} disabled={busy === 'disconnect'}>
              <Unplug className="size-4" />
              Desconectar
            </Button>
          ) : null}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Objetos" value={String(items.length)} />
        <Stat label="Publicados" value={String(published)} tone="good" />
        <Stat label="Preguntas" value={String(pendingQuestions.length)} tone={pendingQuestions.length ? 'bad' : undefined} />
        <Stat label="Sitio" value={ml?.siteId ?? 'MLA'} hint={currency} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
          <SectionTitle icon={Package} title="Tus publicaciones" hint={`${items.length}`} />
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={onRefresh}
            disabled={busy === 'refresh'}
            aria-label="Actualizar publicaciones"
          >
            <RefreshCw className={cx('size-4', busy === 'refresh' && 'animate-spin')} />
          </Button>
        </div>
        {items.length === 0 ? (
          <EmptyState
            icon={Package}
            title={ml?.connected ? 'Todavía no trajimos publicaciones' : 'Conectá Mercado Libre'}
            body={
              ml?.connected
                ? 'Tocá Sincronizar para leer tus publicaciones activas y pausadas.'
                : 'Cuando conectes tu cuenta, acá aparecen tus publicaciones reales.'
            }
          />
        ) : (
          <ul className="divide-y divide-line/60">
            {items.map((item) => (
              <ItemRow key={item.id} item={item} currency={currency} site={ml?.siteId ?? 'MLA'} />
            ))}
          </ul>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
          <SectionTitle
            icon={MessageCircle}
            title="Preguntas de compradores"
            hint={`${pendingQuestions.length} sin responder`}
          />
        </div>
        {questions.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="No hay preguntas todavía"
            body={
              ml?.connected
                ? 'Sincronizá Mercado Libre para buscar preguntas sin responder.'
                : 'Conectá Mercado Libre para leer y responder preguntas.'
            }
          />
        ) : (
          <div className="space-y-2 px-3 pb-3">
            {questions.map((question) => (
              <QuestionCard
                key={question.id}
                question={question}
                item={items.find((item) => item.id === question.itemId)}
                onReply={onReply}
                disabled={busy === 'reply'}
              />
            ))}
          </div>
        )}
      </Card>
    </>
  )
}

function ItemRow({
  item,
  currency,
  site,
}: {
  item: RoomItem
  currency: 'ARS' | 'MXN' | 'CLP'
  site: 'MLA' | 'MLM' | 'MLC'
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      {item.imageUrl ? (
        <img
          src={item.imageUrl}
          alt=""
          className="size-11 shrink-0 rounded-xl object-cover"
          loading="lazy"
        />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-paper-2 text-faint">
          <Package className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold">{item.name}</p>
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {item.price !== undefined ? money(item.price, currency) : 'Sin precio'} ·{' '}
          {STATUS_LABEL[item.status]}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {item.mlItemId ? (
          <a
            href={item.mlPermalink ?? mlPermalink(item.mlItemId, site)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1 rounded-full bg-paper-2 px-2.5 text-[13px] font-semibold text-ink transition-colors hover:bg-raise"
          >
            Ver en ML
            <ExternalLink className="size-3.5" />
          </a>
        ) : (
          <Chip tone="neutral">{STATUS_LABEL[item.status]}</Chip>
        )}
      </div>
    </li>
  )
}

function QuestionCard({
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
  const [open, setOpen] = useState(question.status === 'pending' || question.status === 'drafted')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const answered = question.status === 'answered'

  const send = async () => {
    const text = answer.trim()
    if (!text) {
      setError('Escribí una respuesta.')
      return
    }
    setSending(true)
    setError(null)
    try {
      await onReply(question.id, text)
      setOpen(false)
    } catch (err: unknown) {
      setError(errorMessage(err))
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
            {question.asker ?? 'Comprador'} · {item?.name ?? 'Objeto'} ·{' '}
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

      {!answered ? (
        open ? (
          <div className="mt-2 space-y-2">
            <textarea
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              rows={3}
              maxLength={2000}
              aria-label="Respuesta para el comprador"
              placeholder="Respondé sin teléfonos, emails ni links…"
              className="field w-full resize-none px-3 py-2 text-[14px] leading-snug outline-none placeholder:text-faint"
              disabled={sending || disabled}
            />
            {error ? (
              <p className="text-[13px] leading-snug text-bad" role="alert">
                {error}
              </p>
            ) : null}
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
                El filtro anti-ban bloquea datos de contacto antes de enviar.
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

function Banner({
  tone,
  title,
  body,
  onClose,
}: {
  tone: 'good' | 'bad'
  title: string
  body?: string
  onClose?: () => void
}) {
  return (
    <div
      role="status"
      className={cx(
        'flex items-start gap-2 rounded-2xl px-3.5 py-3 text-[14px] leading-snug',
        tone === 'good' ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad',
      )}
    >
      {tone === 'good' ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
      ) : (
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {body ? <p className="mt-0.5 opacity-90">{body}</p> : null}
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-1.5 text-[13px] font-semibold text-muted hover:text-ink"
          aria-label="Cerrar aviso"
        >
          Cerrar
        </button>
      ) : null}
    </div>
  )
}

function errorMessage(error: unknown): string {
  if (error instanceof CloudApiError) {
    if (error.code === 'contact_leak') {
      return 'La respuesta incluye un teléfono, email o link. Mercado Libre puede sancionar la cuenta, así que no se envió.'
    }
    if (error.code === 'ml_not_connected') {
      return 'Conectá Mercado Libre primero.'
    }
    if (error.code === 'ml_not_configured') {
      return 'Mercado Libre no está configurado en el API cloud.'
    }
    return error.message
  }
  if (error instanceof Error) return error.message
  return 'Ocurrió un error inesperado.'
}

function mlReasonMessage(reason: string | null): string {
  switch (reason) {
    case 'access_denied':
      return 'Cancelaste la autorización en Mercado Libre. Podés intentarlo de nuevo.'
    case 'invalid_state':
      return 'El link de conexión expiró. Volvé a tocar Conectar Mercado Libre.'
    case 'ml_not_configured':
      return 'Falta configurar Mercado Libre en el API cloud.'
    case 'ml_token_exchange':
      return 'Mercado Libre rechazó el código de autorización. Probá de nuevo.'
    default:
      return 'No se pudo conectar Mercado Libre. Probá de nuevo.'
  }
}

function tokenHealthLabel(health: 'ok' | 'expiring' | 'expired' | 'missing'): string {
  switch (health) {
    case 'ok':
      return 'sesión vigente'
    case 'expiring':
      return 'sesión por vencer'
    case 'expired':
      return 'sesión vencida'
    default:
      return 'sin credenciales'
  }
}

function questionStatusLabel(status: BuyerQuestion['status']): string {
  switch (status) {
    case 'pending':
      return 'Pendiente'
    case 'drafted':
      return 'Borrador'
    case 'answered':
      return 'Respondida'
    case 'blocked':
      return 'Bloqueada'
    default:
      return 'Vencida'
  }
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

function mlPermalink(mlItemId: string, site: 'MLA' | 'MLM' | 'MLC'): string {
  const host =
    site === 'MLM'
      ? 'articulo.mercadolibre.com.mx'
      : site === 'MLC'
        ? 'articulo.mercadolibre.cl'
        : 'articulo.mercadolibre.com.ar'
  const formatted = /^ML[A-Z]\d+$/i.test(mlItemId) ? `${mlItemId.slice(0, 3)}-${mlItemId.slice(3)}` : mlItemId
  return `https://${host}/${formatted}`
}
