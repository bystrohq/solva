import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BuyerQuestion,
  CloudHealthResponse,
  CloudMe,
  PanelSnapshot,
} from '@solva/shared'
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
  signOutCloud,
  subscribeCloudAuth,
  type CloudSession,
} from '../../lib/cloud'
import { errorMessage, mlReasonMessage, plural } from './helpers'

export type AccountBusy = 'refresh' | 'sync' | 'connect' | 'disconnect' | 'reply' | null

export interface AccountNotice {
  tone: 'good' | 'info'
  title: string
  body?: string
  transientSync?: boolean
}

const POLL_INTERVAL_MS = 30_000

export interface AccountStateResult {
  sessionReady: boolean
  session: CloudSession | null
  health: CloudHealthResponse | null
  healthError: string | null
  me: CloudMe | null
  snapshot: PanelSnapshot | null
  questions: BuyerQuestion[]
  busy: AccountBusy
  error: string | null
  notice: AccountNotice | null
  clearError: () => void
  clearNotice: () => void
  refreshAll: () => Promise<void>
  syncNow: () => Promise<void>
  connectMl: () => Promise<void>
  disconnectMl: () => Promise<void>
  reply: (questionId: string, answer: string) => Promise<void>
  logout: () => Promise<void>
}

export function useAccountState(): AccountStateResult {
  const [sessionReady, setSessionReady] = useState(false)
  const [session, setSession] = useState<CloudSession | null>(null)
  const [health, setHealth] = useState<CloudHealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [me, setMe] = useState<CloudMe | null>(null)
  const [snapshot, setSnapshot] = useState<PanelSnapshot | null>(null)
  const [questions, setQuestions] = useState<BuyerQuestion[]>([])
  const [busy, setBusy] = useState<AccountBusy>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<AccountNotice | null>(null)

  const mountedRef = useRef(true)
  const sessionRef = useRef<CloudSession | null>(null)
  const busyRef = useRef(false)
  const foregroundBusyRef = useRef(false)
  const pollPromiseRef = useRef<Promise<void> | null>(null)
  const actionSeqRef = useRef(0)
  const autoSyncedRef = useRef(false)
  const justConnectedMlRef = useRef(false)

  sessionRef.current = session

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Lee parámetros de retorno de magic link y OAuth de Mercado Libre.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const authError =
      params.get('error_description') ??
      hashParams.get('error_description') ??
      params.get('error') ??
      hashParams.get('error')
    if (authError) {
      setError('El enlace de acceso venció o ya se usó. Pedí uno nuevo desde esta página.')
    }

    const ml = params.get('ml')
    if (ml === 'connected') {
      justConnectedMlRef.current = true
      setNotice({
        tone: 'info',
        title: 'Mercado Libre conectado. Sincronizando tus publicaciones…',
        transientSync: true,
      })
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

  // Salud del servidor + sesión inicial + suscripción de Auth.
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

  const waitForSilentPoll = useCallback(async () => {
    actionSeqRef.current += 1
    if (pollPromiseRef.current) {
      await pollPromiseRef.current.catch(() => {})
    }
  }, [])

  const loadDashboardData = useCallback(async (expectedSeq: number) => {
    const [meBody, stateBody, questionsBody] = await Promise.all([
      cloudMe(),
      cloudState(),
      cloudQuestions(),
    ])
    if (!mountedRef.current || !sessionRef.current || actionSeqRef.current !== expectedSeq) {
      return
    }
    setMe(meBody)
    setSnapshot(stateBody)
    setQuestions(questionsBody.questions)
  }, [])

  const refreshAll = useCallback(async () => {
    if (!sessionRef.current || foregroundBusyRef.current) return
    foregroundBusyRef.current = true
    await waitForSilentPoll()
    const seq = actionSeqRef.current
    busyRef.current = true
    setBusy('refresh')
    setError(null)
    try {
      await loadDashboardData(seq)
    } catch (err: unknown) {
      if (mountedRef.current) setError(errorMessage(err))
    } finally {
      busyRef.current = false
      foregroundBusyRef.current = false
      if (mountedRef.current) setBusy(null)
    }
  }, [loadDashboardData, waitForSilentPoll])

  useEffect(() => {
    if (!session) {
      actionSeqRef.current += 1
      setMe(null)
      setSnapshot(null)
      setQuestions([])
      autoSyncedRef.current = false
      return
    }
    void refreshAll()
  }, [session, refreshAll])

  const syncNow = useCallback(async () => {
    if (!sessionRef.current || foregroundBusyRef.current) return
    foregroundBusyRef.current = true
    await waitForSilentPoll()
    const seq = actionSeqRef.current
    busyRef.current = true
    setBusy('sync')
    setError(null)
    try {
      const result = await cloudSyncMl()
      const errorCount = result.errors ?? 0
      const isPartial = Boolean(result.partial) || errorCount > 0

      if (mountedRef.current) {
        if (isPartial) {
          setNotice({
            tone: 'info',
            title: `Sincronización parcial: se actualizaron ${plural(
              result.items,
              'publicación',
              'publicaciones',
            )} y ${plural(result.questions, 'pregunta', 'preguntas')}.`,
            body:
              errorCount > 0
                ? `${plural(
                    errorCount,
                    'elemento no respondió',
                    'elementos no respondieron',
                  )} en Mercado Libre. Probá sincronizar de nuevo en unos minutos.`
                : 'Algunos elementos no respondieron a tiempo en Mercado Libre. Probá sincronizar de nuevo en unos minutos.',
          })
        } else {
          setNotice({
            tone: 'good',
            title: `Sincronizamos ${plural(
              result.items,
              'publicación',
              'publicaciones',
            )} y ${plural(result.questions, 'pregunta', 'preguntas')}.`,
          })
        }
      }

      await loadDashboardData(seq)
    } catch (err: unknown) {
      if (mountedRef.current) {
        setNotice((current) => (current?.transientSync ? null : current))
        setError(errorMessage(err))
      }
    } finally {
      busyRef.current = false
      foregroundBusyRef.current = false
      if (mountedRef.current) setBusy(null)
    }
  }, [loadDashboardData, waitForSilentPoll])

  // Primera vez que hay conexión ML sin sync (o tras volver de OAuth): sincroniza sola
  // mostrando errores visibles si algo falla.
  useEffect(() => {
    if (!session || !snapshot?.ml.connected) return
    if (!justConnectedMlRef.current && snapshot.ml.lastSyncAt) return
    if (busy !== null || busyRef.current) return
    if (autoSyncedRef.current) return
    autoSyncedRef.current = true
    justConnectedMlRef.current = false
    void syncNow()
  }, [session, snapshot, busy, syncNow])

  const pollSilently = useCallback(async () => {
    if (busyRef.current || foregroundBusyRef.current) return
    if (!mountedRef.current || !sessionRef.current) return
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return

    const seq = actionSeqRef.current
    busyRef.current = true
    const run = (async () => {
      try {
        const [stateBody, questionsBody] = await Promise.all([cloudState(), cloudQuestions()])
        if (!mountedRef.current || !sessionRef.current || actionSeqRef.current !== seq) {
          return
        }
        setSnapshot(stateBody)
        setQuestions(questionsBody.questions)
        setMe((current) => (current ? { ...current, ml: stateBody.ml } : current))
      } catch {
        // Silencioso por diseño: no pisa banners de error ni avisos activos del usuario.
      } finally {
        busyRef.current = false
        pollPromiseRef.current = null
      }
    })()

    pollPromiseRef.current = run
    await run
  }, [])

  const mlConnected = Boolean(snapshot?.ml.connected ?? me?.ml.connected)

  // Polling automático cada 30 s sólo con pestaña visible + sesión + ML activos.
  useEffect(() => {
    if (!session || !mlConnected || typeof document === 'undefined') return

    let timerId: ReturnType<typeof setInterval> | null = null

    const stopTimer = () => {
      if (timerId !== null) {
        clearInterval(timerId)
        timerId = null
      }
    }

    const startTimer = () => {
      if (timerId !== null || document.visibilityState !== 'visible') return
      timerId = setInterval(() => {
        if (document.visibilityState === 'visible') {
          void pollSilently()
        }
      }, POLL_INTERVAL_MS)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void pollSilently()
        startTimer()
      } else {
        stopTimer()
      }
    }

    startTimer()
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      stopTimer()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [session, mlConnected, pollSilently])

  const connectMl = useCallback(async () => {
    if (foregroundBusyRef.current) return
    foregroundBusyRef.current = true
    await waitForSilentPoll()
    busyRef.current = true
    setBusy('connect')
    setError(null)
    try {
      const url = await cloudConnectMlUrl()
      window.location.assign(url)
    } catch (err: unknown) {
      busyRef.current = false
      foregroundBusyRef.current = false
      if (mountedRef.current) {
        setError(errorMessage(err))
        setBusy(null)
      }
    }
  }, [waitForSilentPoll])

  const disconnectMl = useCallback(async () => {
    if (foregroundBusyRef.current) return
    if (
      !window.confirm(
        '¿Desconectar Mercado Libre de este espacio? Vas a tener que autorizar la cuenta de nuevo.',
      )
    ) {
      return
    }
    foregroundBusyRef.current = true
    await waitForSilentPoll()
    const seq = actionSeqRef.current
    busyRef.current = true
    setBusy('disconnect')
    setError(null)
    try {
      await cloudDisconnectMl()
      if (mountedRef.current) {
        setNotice({ tone: 'good', title: 'Mercado Libre desconectado.' })
      }
      await loadDashboardData(seq)
    } catch (err: unknown) {
      if (mountedRef.current) setError(errorMessage(err))
    } finally {
      busyRef.current = false
      foregroundBusyRef.current = false
      if (mountedRef.current) setBusy(null)
    }
  }, [loadDashboardData, waitForSilentPoll])

  const reply = useCallback(
    async (questionId: string, answer: string) => {
      if (foregroundBusyRef.current) {
        throw new CloudApiError(409, 'busy', 'Esperá a que termine la acción en curso.')
      }
      foregroundBusyRef.current = true
      await waitForSilentPoll()
      const seq = actionSeqRef.current
      busyRef.current = true
      setBusy('reply')
      setError(null)
      try {
        const updated = await cloudReplyQuestion(questionId, answer)
        if (mountedRef.current) {
          setQuestions((current) =>
            current.map((question) => (question.id === updated.id ? updated : question)),
          )
          setNotice({ tone: 'good', title: 'Respuesta enviada a Mercado Libre.' })
        }
        await loadDashboardData(seq)
      } catch (err: unknown) {
        if (mountedRef.current) {
          setError(errorMessage(err))
        }
        if (
          err instanceof CloudApiError &&
          (err.code === 'already_answered' ||
            err.code === 'question_expired' ||
            err.code === 'reply_sync_failed' ||
            err.code === 'contact_leak')
        ) {
          await loadDashboardData(seq).catch(() => {})
        }
        throw err
      } finally {
        busyRef.current = false
        foregroundBusyRef.current = false
        if (mountedRef.current) setBusy(null)
      }
    },
    [loadDashboardData, waitForSilentPoll],
  )

  const logout = useCallback(async () => {
    actionSeqRef.current += 1
    await signOutCloud()
    if (!mountedRef.current) return
    setMe(null)
    setSnapshot(null)
    setQuestions([])
    setError(null)
    setNotice({ tone: 'good', title: 'Sesión cerrada.' })
  }, [])

  const clearError = useCallback(() => setError(null), [])
  const clearNotice = useCallback(() => setNotice(null), [])

  return {
    sessionReady,
    session,
    health,
    healthError,
    me,
    snapshot,
    questions,
    busy,
    error,
    notice,
    clearError,
    clearNotice,
    refreshAll,
    syncNow,
    connectMl,
    disconnectMl,
    reply,
    logout,
  }
}
