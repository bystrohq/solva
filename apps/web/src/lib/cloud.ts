/**
 * Cliente de la cuenta cloud de Solva.
 *
 * La Web App puede seguir funcionando sin esto (modo demo/local). Si las tres
 * variables `VITE_*` están definidas, aparece la cuenta con Supabase Auth y el
 * API cloud. El token de Supabase vive en la sesión del cliente; el API nunca
 * recibe el service role.
 */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type {
  BuyerQuestion,
  CloudAuthUrl,
  CloudEventTicket,
  CloudHealthResponse,
  CloudItemsResponse,
  CloudMe,
  CloudQuestionsResponse,
  CloudSyncResult,
  EvaluationResult,
  NegotiationPolicy,
  PanelSnapshot,
  RoomItem,
} from '@solva/shared'
import {
  BuyerQuestionSchema,
  CloudAuthUrlSchema,
  CloudEventTicketSchema,
  CloudHealthResponseSchema,
  CloudItemsResponseSchema,
  CloudMeSchema,
  CloudQuestionsResponseSchema,
  CloudSyncResultSchema,
  EvaluationResultSchema,
  NegotiationPolicySchema,
  PanelSnapshotSchema,
  RoomItemSchema,
} from '@solva/shared'

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

/** URL del API cloud. Sin barra final. */
export const CLOUD_API_BASE = (import.meta.env.VITE_CLOUD_API_BASE ?? '').trim().replace(/\/+$/, '')

export function isCloudConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && CLOUD_API_BASE)
}

let supabase: SupabaseClient | null = null

export function getSupabase(): SupabaseClient | null {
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

export function toCloudSession(session: Session | null): CloudSession | null {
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
      'La cuenta cloud no está configurada en este deploy.',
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
  return request('/health', CloudHealthResponseSchema, { auth: false, timeoutMs: 5_000 })
}

export async function cloudMe(): Promise<CloudMe> {
  return request('/api/me', CloudMeSchema)
}

export async function cloudState(): Promise<PanelSnapshot> {
  return request('/api/state', PanelSnapshotSchema, { timeoutMs: 20_000 })
}

export async function cloudItems(): Promise<CloudItemsResponse> {
  return request('/api/items', CloudItemsResponseSchema, { timeoutMs: 20_000 })
}

export async function cloudQuestions(): Promise<CloudQuestionsResponse> {
  return request('/api/questions', CloudQuestionsResponseSchema, { timeoutMs: 20_000 })
}

export async function cloudConnectMlUrl(): Promise<string> {
  const body = await request('/api/ml/auth?format=json', CloudAuthUrlSchema)
  return body.url
}

export async function cloudSyncMl(): Promise<CloudSyncResult> {
  return request('/api/ml/sync', CloudSyncResultSchema, {
    method: 'POST',
    timeoutMs: 45_000,
  })
}

export async function cloudDisconnectMl(): Promise<void> {
  await request('/api/ml/disconnect', EmptySchema, { method: 'POST' })
}

export async function cloudReplyQuestion(
  questionId: string,
  answer: string,
): Promise<BuyerQuestion> {
  return request(`/api/questions/${encodeURIComponent(questionId)}/reply`, BuyerQuestionSchema, {
    method: 'POST',
    body: { answer },
  })
}

export async function cloudCreateItem(input: {
  name: string
  price?: number
  brand?: string
  notes?: string
}): Promise<RoomItem> {
  return request('/api/items', RoomItemSchema, {
    method: 'POST',
    body: input,
  })
}

export async function cloudEvaluateItem(
  itemId: string,
  input: { price?: number; size?: 'small' | 'medium' | 'large'; costBasis?: number },
): Promise<EvaluationResult> {
  return request(`/api/items/${encodeURIComponent(itemId)}/evaluate`, EvaluationResultSchema, {
    method: 'POST',
    body: input,
    timeoutMs: 25_000,
  })
}

export async function cloudPublishItem(
  itemId: string,
  input: {
    price?: number
    categoryId?: string
    description?: string
    pictures?: string[]
  },
): Promise<RoomItem> {
  return request(`/api/items/${encodeURIComponent(itemId)}/publish`, RoomItemSchema, {
    method: 'POST',
    body: input,
    timeoutMs: 45_000,
  })
}

export async function cloudSavePolicy(input: {
  itemId?: string | null
  floorPrice: number
  targetPrice: number
  maxAutoDiscountPct?: number
  minMarginPct?: number
  autoReply?: boolean
  tone?: 'friendly' | 'firm' | 'neutral'
  blockedTerms?: string[]
}): Promise<NegotiationPolicy> {
  return request('/api/policy', NegotiationPolicySchema, {
    method: 'PUT',
    body: input,
  })
}

export async function cloudEventTicket(): Promise<CloudEventTicket> {
  return request('/api/events/ticket', CloudEventTicketSchema, { method: 'POST' })
}

const EmptySchema: Parser<unknown> = {
  safeParse: (value) => ({ success: true, data: value }),
}

async function request<T>(
  path: string,
  schema: Parser<T>,
  options: RequestOptions = {},
): Promise<T> {
  const client = getSupabase()
  if (!client || !CLOUD_API_BASE) {
    throw new CloudApiError(
      503,
      'cloud_not_configured',
      'La cuenta cloud no está configurada en este deploy.',
    )
  }

  const requiresAuth = options.auth !== false
  let session = requiresAuth ? (await client.auth.getSession()).data.session : null
  if (requiresAuth && !session?.access_token) {
    throw new CloudApiError(401, 'no_session', 'Volvé a iniciar sesión con tu link mágico.')
  }

  const execute = async (accessToken: string | undefined): Promise<Response> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000)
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
    } catch {
      throw new CloudApiError(
        0,
        'offline',
        `No pude llegar al API cloud en ${CLOUD_API_BASE}.`,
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
        : `El API cloud respondió HTTP ${response.status}.`,
      error?.details,
    )
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new CloudApiError(
      502,
      'invalid_response',
      'El API cloud devolvió una respuesta inesperada.',
      parsed.error.issues.slice(0, 5),
    )
  }
  return parsed.data
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}
