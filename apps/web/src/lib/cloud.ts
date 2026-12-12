/**
 * Cliente de la cuenta cloud de Solva (`/cuenta`).
 *
 * La pantalla principal (`/`) puede seguir funcionando sin esto en modo local/demo.
 * Si las tres variables `VITE_*` están definidas, `/cuenta` habilita el acceso con
 * Supabase Auth y las operaciones de Mercado Libre contra `apps/cloud`. El token de
 * sesión vive en el navegador; ningún secreto de servidor viaja al cliente.
 */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type {
  BuyerQuestion,
  CloudHealthResponse,
  CloudMe,
  CloudQuestionsResponse,
  CloudSyncResult,
  PanelSnapshot,
} from '@solva/shared'
import {
  BuyerQuestionSchema,
  CloudAuthUrlSchema,
  CloudHealthResponseSchema,
  CloudMeSchema,
  CloudQuestionsResponseSchema,
  CloudSyncResultSchema,
  PanelSnapshotSchema,
} from '@solva/shared'

export type { CloudSyncResult }

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

/** URL base del API cloud, sin barra final. */
export const CLOUD_API_BASE = (import.meta.env.VITE_CLOUD_API_BASE ?? '').trim().replace(/\/+$/, '')

export function isCloudConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && CLOUD_API_BASE)
}

let supabase: SupabaseClient | null = null

function getSupabase(): SupabaseClient | null {
  if (!isCloudConfigured()) return null
  if (!supabase) {
    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  }
  return supabase
}

export interface CloudSession {
  accessToken: string
  user: {
    id: string
    email?: string
    name?: string
  }
}

export class CloudApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'CloudApiError'
  }
}

interface Parser<T> {
  safeParse(value: unknown):
    | { success: true; data: T }
    | { success: false; error: { issues: unknown[] } }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  auth?: boolean
  timeoutMs?: number
}

function toCloudSession(session: Session | null): CloudSession | null {
  if (!session?.access_token || !session.user) return null
  const metadata = session.user.user_metadata ?? {}
  const name =
    typeof metadata.full_name === 'string'
      ? metadata.full_name
      : typeof metadata.name === 'string'
        ? metadata.name
        : undefined
  return {
    accessToken: session.access_token,
    user: {
      id: session.user.id,
      ...(session.user.email ? { email: session.user.email } : {}),
      ...(name ? { name } : {}),
    },
  }
}

export async function getCloudSession(): Promise<CloudSession | null> {
  const client = getSupabase()
  if (!client) return null
  const { data } = await client.auth.getSession()
  return toCloudSession(data.session)
}

export function subscribeCloudAuth(
  onChange: (session: CloudSession | null) => void,
): () => void {
  const client = getSupabase()
  if (!client) return () => {}
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    onChange(toCloudSession(session))
  })
  return () => data.subscription.unsubscribe()
}

export async function sendMagicLink(email: string): Promise<void> {
  const client = getSupabase()
  if (!client) {
    throw new CloudApiError(
      503,
      'cloud_not_configured',
      'La cuenta online no está disponible en este sitio.',
    )
  }
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: `${window.location.origin}/cuenta`,
      shouldCreateUser: true,
    },
  })
  if (error) {
    throw new CloudApiError(400, 'magic_link_failed', error.message)
  }
}

export async function signOutCloud(): Promise<void> {
  await getSupabase()?.auth.signOut()
}

export async function cloudHealth(): Promise<CloudHealthResponse> {
  return requestJson('/health', CloudHealthResponseSchema, { auth: false, timeoutMs: 5_000 })
}

export async function cloudMe(): Promise<CloudMe> {
  return requestJson('/api/me', CloudMeSchema)
}

export async function cloudState(): Promise<PanelSnapshot> {
  return requestJson('/api/state', PanelSnapshotSchema, { timeoutMs: 20_000 })
}

export async function cloudQuestions(): Promise<CloudQuestionsResponse> {
  return requestJson('/api/questions', CloudQuestionsResponseSchema, { timeoutMs: 20_000 })
}

export async function cloudConnectMlUrl(): Promise<string> {
  const body = await requestJson('/api/ml/auth?format=json', CloudAuthUrlSchema)
  return body.url
}

/**
 * Sincroniza publicaciones y preguntas reales de Mercado Libre.
 * Expone `partial?: boolean` y `errors?: number` cuando ML falla en ítems puntuales.
 */
export async function cloudSyncMl(): Promise<CloudSyncResult> {
  const parsed = await requestJson('/api/ml/sync', CloudSyncResultSchema, {
    method: 'POST',
    timeoutMs: 45_000,
  })
  return {
    items: parsed.items,
    questions: parsed.questions,
    syncedAt: parsed.syncedAt,
    ...(parsed.partial !== undefined ? { partial: parsed.partial } : {}),
    ...(parsed.errors !== undefined ? { errors: parsed.errors } : {}),
  }
}

export { cloudSyncMl as cloudSync }

export async function cloudDisconnectMl(): Promise<void> {
  await requestJson('/api/ml/disconnect', EmptySchema, { method: 'POST' })
}

export async function cloudReplyQuestion(
  questionId: string,
  answer: string,
): Promise<BuyerQuestion> {
  return requestJson(`/api/questions/${encodeURIComponent(questionId)}/reply`, BuyerQuestionSchema, {
    method: 'POST',
    body: { answer },
  })
}

const EmptySchema: Parser<unknown> = {
  safeParse: (value) => ({ success: true, data: value }),
}

async function requestJson<T>(
  path: string,
  schema: Parser<T>,
  options: RequestOptions = {},
): Promise<T> {
  const client = getSupabase()
  if (!client || !CLOUD_API_BASE) {
    throw new CloudApiError(
      503,
      'cloud_not_configured',
      'La cuenta online no está disponible en este sitio.',
    )
  }

  const requiresAuth = options.auth !== false
  let session = requiresAuth ? (await client.auth.getSession()).data.session : null
  if (requiresAuth && !session?.access_token) {
    throw new CloudApiError(401, 'no_session', 'Volvé a entrar con un enlace por correo.')
  }

  const execute = async (accessToken: string | undefined): Promise<Response> => {
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, options.timeoutMs ?? 20_000)
    try {
      return await fetch(`${CLOUD_API_BASE}${path}`, {
        method: options.method ?? 'GET',
        signal: controller.signal,
        headers: {
          accept: 'application/json',
          ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      })
    } catch (error: unknown) {
      if (timedOut || isAbortError(error)) {
        throw new CloudApiError(
          0,
          'timeout',
          'La solicitud tardó demasiado. Probá de nuevo.',
        )
      }
      throw new CloudApiError(
        0,
        'offline',
        'No pudimos conectar con el servidor de Solva. Revisá tu conexión e intentá de nuevo.',
      )
    } finally {
      clearTimeout(timer)
    }
  }

  let response = await execute(session?.access_token)

  if (response.status === 401 && requiresAuth) {
    const { data } = await client.auth.refreshSession()
    session = data.session
    if (session?.access_token) {
      response = await execute(session.access_token)
    }
  }

  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const record = asRecord(body)
    const error = asRecord(record?.error)
    throw new CloudApiError(
      response.status,
      typeof error?.code === 'string' ? error.code : `http_${response.status}`,
      typeof error?.message === 'string'
        ? error.message
        : `El servidor respondió con un error (${response.status}).`,
      error?.details,
    )
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new CloudApiError(
      502,
      'invalid_response',
      'El servidor devolvió una respuesta con formato inesperado.',
      parsed.error.issues.slice(0, 5),
    )
  }
  return parsed.data
}

function isAbortError(error: unknown): boolean {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name === 'AbortError'
  }
  if (error instanceof Error && error.name === 'AbortError') return true
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return (error as { name?: unknown }).name === 'AbortError'
  }
  return false
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}
