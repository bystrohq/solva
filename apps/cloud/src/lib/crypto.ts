/**
 * AES-256-GCM para tokens OAuth.
 *
 * A diferencia del servidor local, el AAD incluye el tenant y el propósito:
 * un access token del tenant A no descifra con el AAD del tenant B aunque
 * ambos compartan la misma clave. Formato: `v1.<iv>.<tag>.<ciphertext>`.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const ALGORITHM = 'aes-256-gcm'
const VERSION = 'v1'
const IV_BYTES = 12

export function decodeKey(raw: string): Buffer {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('TOKEN_ENCRYPTION_KEY vacía')
  }
  const isHex = /^[0-9a-f]{64}$/i.test(trimmed)
  const key = Buffer.from(trimmed, isHex ? 'hex' : 'base64')
  if (key.length !== 32) {
    throw new Error(`TOKEN_ENCRYPTION_KEY debe tener 32 bytes; tiene ${key.length}`)
  }
  return key
}

export function tokenAad(tenantId: string, purpose: 'access' | 'refresh'): string {
  return `solva:cloud:oauth:${purpose}:${tenantId}`
}

export function encryptToken(plaintext: string, rawKey: string, aad: string): string {
  const key = decodeKey(rawKey)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, b64u(iv), b64u(tag), b64u(ciphertext)].join('.')
}

export function decryptToken(payload: string, rawKey: string, aad: string): string {
  const key = decodeKey(rawKey)
  const [version, ivPart, tagPart, cipherPart] = payload.split('.')
  if (version !== VERSION || !ivPart || !tagPart || !cipherPart) {
    throw new Error('token cifrado con formato desconocido')
  }
  const decipher = createDecipheriv(ALGORITHM, key, unb64u(ivPart))
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(unb64u(tagPart))
  return Buffer.concat([decipher.update(unb64u(cipherPart)), decipher.final()]).toString('utf8')
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

/** Clave derivada para tickets SSE; nunca usa la clave de cifrado directo. */
export function deriveTicketKey(rawKey: string): Buffer {
  return createHmac('sha256', decodeKey(rawKey))
    .update('solva:cloud:sse-ticket:v1')
    .digest()
}

function b64u(buffer: Buffer): string {
  return buffer.toString('base64url')
}

function unb64u(value: string): Buffer {
  return Buffer.from(value, 'base64url')
}
