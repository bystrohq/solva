/**
 * Ticket efímero para EventSource.
 *
 * `EventSource` no permite mandar `Authorization`. En vez de poner el access
 * token de Supabase en la query (queda en logs e historial), la Web App pide
 * un ticket HMAC de 60 s y lo usa una sola vez para abrir el stream.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { deriveTicketKey, safeEqual } from './crypto.js'

const TicketPayloadSchema = z.object({
  sub: z.string().min(1).max(64),
  tid: z.string().min(1).max(64),
  exp: z.number().int().positive(),
  nonce: z.string().min(8).max(64),
})

export type TicketPayload = z.infer<typeof TicketPayloadSchema>

export function createTicket(
  input: { userId: string; tenantId: string },
  rawKey: string,
  ttlMs: number,
  now: number = Date.now(),
): { ticket: string; expiresAt: string } {
  const payload: TicketPayload = {
    sub: input.userId,
    tid: input.tenantId,
    exp: now + ttlMs,
    nonce: randomBytes(12).toString('base64url'),
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const signature = sign(body, rawKey)
  return {
    ticket: `${body}.${signature}`,
    expiresAt: new Date(payload.exp).toISOString(),
  }
}

export function verifyTicket(
  ticket: string,
  rawKey: string,
  now: number = Date.now(),
): TicketPayload | null {
  const [body, signature] = ticket.split('.')
  if (!body || !signature) return null
  if (!safeEqual(sign(body, rawKey), signature)) return null

  try {
    const parsed = TicketPayloadSchema.safeParse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')))
    if (!parsed.success) return null
    if (parsed.data.exp <= now) return null
    return parsed.data
  } catch {
    return null
  }
}

function sign(body: string, rawKey: string): string {
  return createHmac('sha256', deriveTicketKey(rawKey)).update(body).digest('base64url')
}
