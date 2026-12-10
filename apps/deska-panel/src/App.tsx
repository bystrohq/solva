import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  MessageSquare,
  Plug,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Store,
  Tag,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ApplyEvaluationInputSchema,
  FocusItemInputSchema,
  PushQuestionInputSchema,
  SetNegotiationPolicyInputSchema,
  StageAnswerInputSchema,
  currencyForSite,
  detectContactLeaks,
  formatMoney,
} from '@vendetodo/shared'
import type { ItemStatus, BuyerQuestion, Currency, NegotiationPolicy } from '@vendetodo/shared'
import {
  API_BASE,
  ApiHttpError,
  STATE_KEY,
  fetchState,
  isServerUp,
  postPublish,
  postReply,
  subscribeEvents,
} from './api'
import type { EvaluationView, PanelState } from './api'
import { getBridge } from './deska'
import type { AgentActionCall, DeskaBridge, DeskaInit } from './deska'
import { createSeedState } from './seed'

type Runtime = 'boot' | 'local' | 'deska' | 'mock'
type Tone = 'muted' | 'good' | 'bad' | 'info' | 'accent'

const STATUS_META: Record<ItemStatus, { label: string; dot: string; text: string }> = {
  draft: { label: 'Borrador', dot: 'bg-muted', text: 'text-muted' },
  scanning: { label: 'Escaneando', dot: 'bg-info', text: 'text-info' },
  evaluated: { label: 'Tasado', dot: 'bg-accent', text: 'text-accent' },
  publishing: { label: 'Publicando', dot: 'bg-info', text: 'text-info' },
  published: { label: 'Publicado', dot: 'bg-good', text: 'text-good' },
  paused: { label: 'Pausado', dot: 'bg-muted', text: 'text-muted' },
  sold: { label: 'Vendido', dot: 'bg-good', text: 'text-good' },
  delisted: { label: 'Baja', dot: 'bg-muted', text: 'text-muted' },
  error: { label: 'Error', dot: 'bg-bad', text: 'text-bad' },
}

const TONE_CLASS: Record<Tone, string> = {
  muted: 'border-line bg-surface-2 text-muted',
  good: 'border-good/30 bg-good/10 text-good',
  bad: 'border-bad/30 bg-bad/10 text-bad',
  info: 'border-info/30 bg-info/10 text-info',
  accent: 'border-accent/30 bg-accent/10 text-accent',
}

const RUNTIME_LABEL: Record<Runtime, string> = {
  boot: 'Conectando…',
  local: 'Local · REST + SSE',
  deska: 'Deska · sin red',
  mock: 'Sin host',
}

function Chip({
  tone = 'muted',
  icon: Icon,
  children,
  title,
}: {
  tone?: Tone
  icon?: LucideIcon
  children: ReactNode
  title?: string
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-medium leading-none ${TONE_CLASS[tone]}`}
    >
      {Icon ? <Icon className="size-3" strokeWidth={2.4} /> : null}
      {children}
    </span>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
      <div className="truncate text-[10px] font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-0.5 text-[19px] font-semibold leading-none tabular-nums">{value}</div>
      {hint ? <div className="mt-1 truncate text-[10px] text-muted">{hint}</div> : null}
    </div>
  )
}

export default function App() {
  const bridgeRef = useRef<DeskaBridge | null>(null)
  const stateRef = useRef<PanelState>(createSeedState())

  const [init, setInit] = useState<DeskaInit | null>(null)
  const [runtime, setRuntime] = useState<Runtime>('boot')
  const [state, setState] = useState<PanelState>(stateRef.current)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [toast, setToast] = useState<{ kind: 'ok' | 'bad' | 'info'; text: string } | null>(null)

  const currency: Currency = currencyForSite(state.ml.siteId)
  const activeItem = state.items.find((item) => item.id === state.activeItemId) ?? state.items[0] ?? null
  const evaluation = state.evaluation && state.evaluation.itemId === activeItem?.id ? state.evaluation : null

  const counts = useMemo(() => {
    const pending = state.questions.filter((q) => q.status === 'pending').length
    const evaluated = state.items.filter((i) => i.status === 'evaluated').length
    const published = state.items.filter((i) => i.status === 'published').length
    return { pending, evaluated, published, total: state.items.length }
  }, [state.items, state.questions])

  const commit = useCallback(
    (updater: (previous: PanelState) => PanelState) => {
      setState((previous) => {
        const next = updater(previous)
        stateRef.current = next
        if (runtime === 'deska') {
          void bridgeRef.current?.storage.set(STATE_KEY, next).catch(() => {})
        }
        return next
      })
    },
    [runtime],
  )

  useEffect(() => {
    stateRef.current = state
  }, [state])

  // --- Boot: handshake con Deska + detección de runtime -------------------
  useEffect(() => {
    let cancelled = false
    const { bridge, mock } = getBridge()
    bridgeRef.current = bridge

    void (async () => {
      let ready: DeskaInit
      try {
        ready = await bridge.ready()
      } catch {
        if (!cancelled) setRuntime('mock')
        return
      }
      if (cancelled) return
      setInit(ready)

      if (mock) {
        setRuntime('mock')
        setState(createSeedState())
        return
      }

      const serverUp = await isServerUp()
      if (cancelled) return

      if (serverUp) {
        setRuntime('local')
        try {
          const live = await fetchState()
          if (!cancelled) setState(live)
        } catch {
          /* el server puede estar arrancando: el SSE reintenta */
        }
        return
      }

      setRuntime('deska')
      try {
        const saved = await bridge.storage.get<PanelState>(STATE_KEY)
        if (saved && Array.isArray(saved.items)) {
          setState(saved)
          return
        }
        const seed = createSeedState()
        setState(seed)
        await bridge.storage.set(STATE_KEY, seed)
      } catch {
        setState(createSeedState())
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  // --- Acciones MCP del panel (las llama el agente / Dex) -----------------
  useEffect(() => {
    const bridge = bridgeRef.current
    if (!bridge) return

    const off = bridge.on('agent.action', (call: AgentActionCall) => {
      void (async () => {
        const { next, result } = runAgentAction(call, stateRef.current)
        if (next) {
          stateRef.current = next
          setState(next)
          try {
            await bridge.storage.set(STATE_KEY, next)
          } catch {
            /* storage lleno o panel cerrado */
          }
        }
        try {
          await bridge.agent?.respond(call.callId, result)
        } catch {
          /* la llamada expiró (30 s) */
        }
      })()
    })

    return off
  }, [])

  // --- Modo local: snapshot + SSE como invalidación -----------------------
  useEffect(() => {
    if (runtime !== 'local') return
    let alive = true

    const refresh = () => {
      void fetchState()
        .then((live) => {
          if (!alive) return
          stateRef.current = live
          setState(live)
        })
        .catch(() => {})
    }

    refresh()
    const stop = subscribeEvents(refresh)
    return () => {
      alive = false
      stop()
    }
  }, [runtime])

  // Título del panel en el canvas (máx. 60 chars; Deska lo trunca solo).
  useEffect(() => {
    const bridge = bridgeRef.current
    if (!bridge) return
    void bridge.setTitle(`${counts.total} ítems · ${counts.pending} preguntas`).catch(() => {})
  }, [counts.total, counts.pending])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4200)
    return () => clearTimeout(timer)
  }, [toast])

  // --- Handlers de UI -----------------------------------------------------
  const selectItem = (itemId: string) => {
    commit((previous) => ({ ...previous, activeItemId: itemId }))
  }

  const publish = async (itemId: string) => {
    if (!evaluation) return
    if (runtime !== 'local') {
      setToast({ kind: 'info', text: 'Modo Deska: el agente publica vía MCP.' })
      return
    }
    try {
      const updated = await postPublish(itemId, evaluation.listPrice)
      commit((previous) => ({
        ...previous,
        items: previous.items.map((item) => (item.id === updated.id ? updated : item)),
      }))
      setToast({ kind: 'ok', text: 'Publicado en Mercado Libre.' })
    } catch (error) {
      if (error instanceof ApiHttpError && error.status === 501) {
        setToast({ kind: 'info', text: 'El agente publica por MCP. Endpoint ML todavía pendiente.' })
      } else {
        setToast({ kind: 'bad', text: 'No se pudo publicar. Revisá el server.' })
      }
    }
  }

  const sendReply = async (question: BuyerQuestion) => {
    const text = draft.trim()
    if (!text) return
    const leaks = detectContactLeaks(text)
    if (leaks.length > 0) {
      setToast({
        kind: 'bad',
        text: `Bloqueado (${leaks.join(', ')}): ML prohíbe compartir contacto.`,
      })
      return
    }

    if (runtime === 'local') {
      try {
        const updated = await postReply(question.id, text)
        commit((previous) => ({
          ...previous,
          questions: previous.questions.map((q) => (q.id === updated.id ? updated : q)),
        }))
        setToast({ kind: 'ok', text: 'Respuesta enviada a Mercado Libre.' })
      } catch (error) {
        if (error instanceof ApiHttpError && error.status === 422) {
          setToast({ kind: 'bad', text: 'El servidor bloqueó la respuesta: datos de contacto.' })
        } else {
          setToast({ kind: 'bad', text: 'El server rechazó la respuesta.' })
        }
      }
    } else {
      commit((previous) => ({
        ...previous,
        questions: previous.questions.map((q) =>
          q.id === question.id ? { ...q, draft: text, status: 'drafted' as const } : q,
        ),
      }))
      setToast({ kind: 'info', text: 'Borrador guardado. El agente lo envía por MCP.' })
    }
    setDraft('')
    setReplyTo(null)
  }

  const agentDeclined = init?.declined.includes('agent') ?? false

  return (
    <div className="panel-bg relative flex h-full min-h-0 flex-col bg-ink text-text">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-ink">
          <Store className="size-5" strokeWidth={2.4} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-[15px] font-semibold tracking-tight">VendeTodo</h1>
            <span className="rounded-full border border-line px-1.5 py-0.5 text-[9px] font-medium text-muted">
              v0.1
            </span>
          </div>
          <p className="truncate text-[11px] text-muted">Consignación asistida · {state.roomName}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          <Chip tone={runtime === 'local' ? 'info' : runtime === 'deska' ? 'accent' : 'muted'} icon={Zap}>
            {RUNTIME_LABEL[runtime]}
          </Chip>
          <Chip
            tone={state.ml.connected ? 'good' : 'bad'}
            icon={Plug}
            title={state.ml.nickname ?? undefined}
          >
            ML {state.ml.siteId} · {state.ml.tokenHealth}
          </Chip>
          <Chip tone={agentDeclined ? 'bad' : 'good'} icon={agentDeclined ? AlertTriangle : CheckCircle2}>
            {agentDeclined ? 'MCP off' : 'MCP on'}
          </Chip>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] gap-3 p-3">
        {/* ---------------- Sala ---------------- */}
        <section className="flex min-h-0 flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Ítems" value={String(counts.total)} hint="en la sala" />
            <Stat label="Tasados" value={String(counts.evaluated)} hint={`${counts.published} publicados`} />
            <Stat label="Preguntas" value={String(counts.pending)} hint="sin responder" />
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Camera className="size-3.5 text-accent" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Sala</span>
              <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">
                {state.items.length}
              </span>
              <span className="ml-auto text-[10px] text-muted">{state.roomId}</span>
            </div>

            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
              {state.items.map((item) => {
                const meta = STATUS_META[item.status]
                const selected = item.id === activeItem?.id
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectItem(item.id)}
                      className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                        selected ? 'bg-surface-2' : 'hover:bg-surface-2/60'
                      }`}
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-ink text-[11px] font-semibold text-muted">
                        {item.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium leading-tight">
                          {item.name}
                        </span>
                        <span className="mt-1 flex items-center gap-1.5 text-[10px] text-muted">
                          <span className={`size-1.5 rounded-full ${meta.dot}`} />
                          <span className={meta.text}>{meta.label}</span>
                          <span className="text-line">·</span>
                          <span>{item.condition === 'used' ? 'usado' : 'nuevo'}</span>
                          {item.mlItemId ? (
                            <>
                              <span className="text-line">·</span>
                              <span className="truncate">{item.mlItemId}</span>
                            </>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[12px] font-semibold tabular-nums">
                          {item.price !== undefined ? formatMoney(item.price, currency) : '—'}
                        </span>
                      </span>
                      <ChevronRight
                        className={`size-3.5 shrink-0 ${selected ? 'text-accent' : 'text-line'}`}
                      />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>

        {/* ---------------- Tasación + preguntas ---------------- */}
        <section className="flex min-h-0 flex-col gap-3">
          <div className="rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Sparkles className="size-3.5 text-accent" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Tasación</span>
              {evaluation ? (
                <span className="ml-auto text-[10px] text-muted">
                  conf. {Math.round(evaluation.confidence * 100)}%
                </span>
              ) : null}
            </div>

            {evaluation ? (
              <div className="px-3 py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium">{activeItem?.name ?? 'Ítem'}</p>
                    <p className="mt-0.5 text-[10px] text-muted">
                      {evaluation.comparableCount ?? 0} comparables · lista{' '}
                      {formatMoney(evaluation.listPrice, evaluation.currency)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[20px] font-semibold leading-none tabular-nums text-accent">
                      {formatMoney(evaluation.suggestedPrice, evaluation.currency)}
                    </div>
                    <div className="mt-1 text-[10px] text-muted">sugerido</div>
                  </div>
                </div>

                <div className="mt-2.5 space-y-1">
                  {evaluation.fees.map((fee) => (
                    <div key={fee.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-muted">{fee.label}</span>
                      <span className="shrink-0 tabular-nums text-bad">
                        −{formatMoney(fee.amount, fee.currency)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-2 border-t border-line pt-1.5 text-[12px] font-semibold">
                    <span>Neto por unidad</span>
                    <span className="tabular-nums text-good">
                      {formatMoney(evaluation.netPerUnit, evaluation.currency)}
                    </span>
                  </div>
                </div>

                <p className="mt-2 line-clamp-2 text-[10px] leading-relaxed text-muted">
                  {evaluation.rationale}
                </p>

                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void publish(activeItem?.id ?? evaluation.itemId)}
                    disabled={!activeItem}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-ink transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <Tag className="size-3.5" strokeWidth={2.6} />
                    Publicar en ML
                  </button>
                  <span className="text-[10px] text-muted">
                    {evaluation.priceRange
                      ? `${formatMoney(evaluation.priceRange.low, evaluation.currency)} – ${formatMoney(
                          evaluation.priceRange.high,
                          evaluation.currency,
                        )}`
                      : ''}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1 px-3 py-6 text-center">
                <Sparkles className="size-4 text-muted" />
                <p className="text-[11px] text-muted">Sin tasación para este ítem.</p>
                <p className="text-[10px] text-line">Pedile al agente: apply_evaluation</p>
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <MessageSquare className="size-3.5 text-accent" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Preguntas</span>
              <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">
                {counts.pending}
              </span>
              <span className="ml-auto text-[10px] text-muted">anti-ban activo</span>
            </div>

            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
              {state.questions.length === 0 ? (
                <li className="px-3 py-5 text-center text-[11px] text-muted">Sin preguntas.</li>
              ) : null}
              {state.questions.map((question) => {
                const item = state.items.find((candidate) => candidate.id === question.itemId)
                const open = replyTo === question.id
                return (
                  <li key={question.id} className="px-3 py-2.5">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[10px] text-muted">
                          <span className="truncate font-medium text-text/80">
                            {item?.name ?? question.itemId}
                          </span>
                          <span className="text-line">·</span>
                          <span>{question.asker ?? 'comprador'}</span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug">{question.text}</p>
                        {question.answer ? (
                          <p className="mt-1 line-clamp-1 text-[10px] text-good">↳ {question.answer}</p>
                        ) : null}
                        {question.blockReasons.length > 0 ? (
                          <p className="mt-1 flex items-center gap-1 text-[10px] text-bad">
                            <ShieldAlert className="size-3" />
                            bloqueada: {question.blockReasons.join(', ')}
                          </p>
                        ) : null}
                      </div>
                      {question.status === 'pending' || question.status === 'drafted' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo(open ? null : question.id)
                            setDraft(question.draft ?? '')
                          }}
                          className="shrink-0 rounded-md border border-line px-1.5 py-1 text-[10px] text-muted hover:border-accent/40 hover:text-accent"
                        >
                          {open ? 'Cerrar' : 'Responder'}
                        </button>
                      ) : null}
                    </div>

                    {open ? (
                      <div className="mt-2 flex items-end gap-1.5">
                        <textarea
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          rows={2}
                          maxLength={2000}
                          placeholder="Respuesta (sin teléfono, email ni links)…"
                          className="min-h-[44px] flex-1 resize-none rounded-lg border border-line bg-ink px-2 py-1.5 text-[11px] outline-none placeholder:text-muted/60 focus:border-accent/50"
                        />
                        <button
                          type="button"
                          onClick={() => void sendReply(question)}
                          className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-ink disabled:opacity-40"
                          disabled={!draft.trim()}
                          aria-label="Enviar respuesta"
                        >
                          <Send className="size-3.5" strokeWidth={2.6} />
                        </button>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>

            <div className="flex items-center gap-2 border-t border-line px-3 py-2 text-[10px] text-muted">
              <RefreshCw className={`size-3 ${runtime === 'local' ? 'text-info' : 'text-line'}`} />
              {runtime === 'local'
                ? `SSE ${API_BASE}/api/events`
                : 'El agente empuja datos con panel_action'}
            </div>
          </div>
        </section>
      </div>

      {toast ? (
        <div
          className={`pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg border px-3 py-1.5 text-[11px] shadow-lg ${
            toast.kind === 'ok'
              ? 'border-good/40 bg-good/15 text-good'
              : toast.kind === 'bad'
                ? 'border-bad/40 bg-bad/15 text-bad'
                : 'border-info/40 bg-info/15 text-info'
          }`}
          role="status"
        >
          {toast.text}
        </div>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Acciones MCP: misma lógica para el panel abierto y para la página oculta
// (`place: 'connector'`) que Deska arranca cuando el panel no está en pantalla.
// Es una función pura: no toca React, sólo devuelve el estado siguiente.
// ---------------------------------------------------------------------------

interface ActionResult {
  next: PanelState | null
  result: unknown
}

function writeOk(revision: string): { ok: true; revision: string } {
  return { ok: true, revision }
}

function writeError(error: 'invalid' | 'conflict' | 'not_found' | 'failed'): { ok: false; error: string } {
  return { ok: false, error }
}

function runAgentAction(call: AgentActionCall, current: PanelState): ActionResult {
  const now = new Date().toISOString()

  switch (call.action) {
    case 'read_state': {
      const pending = current.questions.filter(
        (question) => question.status === 'pending' || question.status === 'drafted',
      )
      return {
        next: null,
        result: {
          roomId: current.roomId,
          roomName: current.roomName,
          items: current.items.map((item) => ({
            id: item.id,
            name: item.name,
            status: item.status,
            condition: item.condition,
            ...(item.price !== undefined ? { price: item.price } : {}),
            ...(item.mlItemId ? { mlItemId: item.mlItemId } : {}),
          })),
          pendingQuestions: pending.map((question) => ({
            id: question.id,
            itemId: question.itemId,
            text: question.text,
            status: question.status,
            ...(question.receivedAt ? { receivedAt: question.receivedAt } : {}),
          })),
          ml: {
            connected: current.ml.connected,
            siteId: current.ml.siteId,
            ...(current.ml.nickname ? { nickname: current.ml.nickname } : {}),
            tokenHealth: current.ml.tokenHealth,
          },
          updatedAt: current.updatedAt,
        },
      }
    }

    case 'focus_item': {
      const parsed = FocusItemInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: writeError('invalid') }
      const target = current.items.find((item) => item.id === parsed.data.itemId)
      if (!target) return { next: null, result: writeError('not_found') }
      return {
        next: { ...current, activeItemId: target.id, updatedAt: now },
        result: writeOk(`focus-${target.id}`),
      }
    }

    case 'apply_evaluation': {
      const parsed = ApplyEvaluationInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: writeError('invalid') }
      const input = parsed.data
      const evaluation: EvaluationView = {
        itemId: input.itemId,
        listPrice: input.listPrice,
        suggestedPrice: input.suggestedPrice,
        netPerUnit: input.netPerUnit,
        totalFees: input.totalFees,
        currency: input.currency,
        confidence: input.confidence ?? 0.6,
        rationale: input.rationale ?? 'Tasación aplicada por el agente.',
        fees: [
          {
            id: 'costs',
            label: 'Comisión, envío e impuestos',
            kind: 'commission',
            channel: 'ml',
            amount: input.totalFees,
            currency: input.currency,
          },
        ],
        updatedAt: now,
      }
      return {
        next: {
          ...current,
          activeItemId: input.itemId,
          evaluation,
          items: current.items.map((item) =>
            item.id === input.itemId
              ? { ...item, price: input.suggestedPrice, status: 'evaluated', updatedAt: now }
              : item,
          ),
          updatedAt: now,
        },
        result: writeOk(`eval-${input.itemId}-${Math.round(input.suggestedPrice)}`),
      }
    }

    case 'set_negotiation_policy': {
      const parsed = SetNegotiationPolicyInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: writeError('invalid') }
      const input = parsed.data
      if (input.floorPrice > input.targetPrice) return { next: null, result: writeError('invalid') }
      const policy: NegotiationPolicy = {
        itemId: input.itemId ?? null,
        floorPrice: input.floorPrice,
        targetPrice: input.targetPrice,
        maxAutoDiscountPct: input.maxAutoDiscountPct ?? current.policy?.maxAutoDiscountPct ?? 15,
        minMarginPct: current.policy?.minMarginPct ?? 20,
        autoReply: input.autoReply ?? current.policy?.autoReply ?? false,
        tone: input.tone ?? current.policy?.tone ?? 'friendly',
        blockedTerms: current.policy?.blockedTerms ?? [],
        updatedAt: now,
      }
      return {
        next: { ...current, policy, updatedAt: now },
        result: writeOk(`policy-${policy.floorPrice}-${policy.targetPrice}`),
      }
    }

    case 'push_question': {
      const parsed = PushQuestionInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: writeError('invalid') }
      const input = parsed.data
      if (!current.items.some((item) => item.id === input.itemId)) {
        return { next: null, result: writeError('not_found') }
      }
      const question: BuyerQuestion = {
        id: input.questionId ?? `q-${Date.now()}`,
        itemId: input.itemId,
        text: input.text,
        ...(input.asker ? { asker: input.asker } : {}),
        status: 'pending',
        receivedAt: input.receivedAt ?? now,
        blockReasons: [],
      }
      return {
        next: {
          ...current,
          questions: [question, ...current.questions].slice(0, 100),
          activeItemId: input.itemId,
          updatedAt: now,
        },
        result: writeOk(`question-${question.id}`),
      }
    }

    case 'stage_answer': {
      const parsed = StageAnswerInputSchema.safeParse(call.input)
      if (!parsed.success) return { next: null, result: writeError('invalid') }
      const input = parsed.data
      const target = current.questions.find((question) => question.id === input.questionId)
      if (!target) return { next: null, result: writeError('not_found') }

      const leaks = detectContactLeaks(input.answer)
      if (leaks.length > 0) {
        return {
          next: {
            ...current,
            questions: current.questions.map((question) =>
              question.id === input.questionId
                ? { ...question, status: 'blocked', blockReasons: leaks }
                : question,
            ),
            updatedAt: now,
          },
          result: writeError('invalid'),
        }
      }

      return {
        next: {
          ...current,
          questions: current.questions.map((question) =>
            question.id === input.questionId
              ? { ...question, status: 'drafted', draft: input.answer, blockReasons: [] }
              : question,
          ),
          updatedAt: now,
        },
        result: writeOk(`answer-${input.questionId}`),
      }
    }

    default:
      return { next: null, result: writeError('invalid') }
  }
}
