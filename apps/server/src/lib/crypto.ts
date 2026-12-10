/**
 * Cifrado simétrico de tokens OAuth con AES-256-GCM.
 *
 * - Clave: 32 bytes (base64 o hex) en `TOKEN_ENCRYPTION_KEY`.
 * - Cada token lleva IV aleatorio de 12 bytes; nunca se reutiliza.
 * - `aad` ata el ciphertext a este propósito: un token de otro contexto no
 *   descifra aunque compartan clave.
 * - Formato en disco: `v1.<iv>.<tag>.<ciphertext>` (base64url).
 *
 * Nunca loguear el plaintext ni la clave. Ver docs/SECURITY.md.
 */
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto'

const ALGORITHM = 'aes-256-gcm'
const VERSION = 'v1'
const IV_BYTES = 12
const AAD = Buffer.from('vendetodo:oauth-token:v1', 'utf8')

export function decodeKey(raw: string): Buffer {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('TOKEN_ENCRYPTION_KEY vacía: generá una con crypto.randomBytes(32).toString("base64")')
  }
  const isHex = /^[0-9a-f]{64}$/i.test(trimmed)
  const key = Buffer.from(trimmed, isHex ? 'hex' : 'base64')
  if (key.length !== 32) {
    throw new Error(`TOKEN_ENCRYPTION_KEY debe tener 32 bytes; tiene ${key.length}`)
  }
  return key
}

export function encryptToken(plaintext: string, rawKey: string): string {
  const key = decodeKey(rawKey)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  cipher.setAAD(AAD)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, b64u(iv), b64u(tag), b64u(ciphertext)].join('.')
}

export function decryptToken(payload: string, rawKey: string): string {
  const key = decodeKey(rawKey)
  const [version, ivPart, tagPart, cipherPart] = payload.split('.')
  if (version !== VERSION || !ivPart || !tagPart || !cipherPart) {
    throw new Error('token cifrado con formato desconocido')
  }
  const decipher = createDecipheriv(ALGORITHM, key, unb64u(ivPart))
  decipher.setAAD(AAD)
  decipher.setAuthTag(unb64u(tagPart))
  const plaintext = Buffer.concat([decipher.update(unb64u(cipherPart)), decipher.final()])
  return plaintext.toString('utf8')
}

/** Comparación constante para secrets de un solo uso (state, PKCE). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function b64u(buffer: Buffer): string {
  return buffer.toString('base64url')
}

function unb64u(value: string): Buffer {
  return Buffer.from(value, 'base64url')
}
