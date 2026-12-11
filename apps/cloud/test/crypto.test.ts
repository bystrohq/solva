import { describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import {
  decodeKey,
  decryptToken,
  encryptToken,
  safeEqual,
  tokenAad,
} from '../src/lib/crypto.js'
import { createTicket, verifyTicket } from '../src/lib/ticket.js'

const KEY = randomBytes(32).toString('base64')

describe('token encryption', () => {
  it('roundtrip con AAD del tenant', () => {
    const aad = tokenAad('tenant-a', 'access')
    const encrypted = encryptToken('ML_ACCESS_TOKEN', KEY, aad)
    expect(encrypted.startsWith('v1.')).toBe(true)
    expect(decryptToken(encrypted, KEY, aad)).toBe('ML_ACCESS_TOKEN')
  })

  it('no descifra con el AAD de otro tenant', () => {
    const encrypted = encryptToken('secret', KEY, tokenAad('tenant-a', 'refresh'))
    expect(() =>
      decryptToken(encrypted, KEY, tokenAad('tenant-b', 'refresh')),
    ).toThrow()
  })

  it('no descifra access con AAD de refresh', () => {
    const encrypted = encryptToken('secret', KEY, tokenAad('tenant-a', 'access'))
    expect(() =>
      decryptToken(encrypted, KEY, tokenAad('tenant-a', 'refresh')),
    ).toThrow()
  })

  it('rechaza ciphertext alterado', () => {
    const aad = tokenAad('tenant-a', 'access')
    const encrypted = encryptToken('secret', KEY, aad)
    const parts = encrypted.split('.')
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]?.slice(0, -2)}AA`
    expect(() => decryptToken(tampered, KEY, aad)).toThrow()
  })

  it('decodeKey acepta base64 y hex de 32 bytes', () => {
    expect(decodeKey(KEY)).toHaveLength(32)
    expect(decodeKey(randomBytes(32).toString('hex'))).toHaveLength(32)
    expect(() => decodeKey('short')).toThrow()
  })

  it('safeEqual compara sin cortar por longitud', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('SSE ticket', () => {
  it('firma y verifica un ticket vigente', () => {
    const now = Date.now()
    const { ticket, expiresAt } = createTicket(
      { userId: 'user-1', tenantId: 'tenant-1' },
      KEY,
      60_000,
      now,
    )
    expect(Date.parse(expiresAt)).toBe(now + 60_000)
    const payload = verifyTicket(ticket, KEY, now + 1_000)
    expect(payload?.sub).toBe('user-1')
    expect(payload?.tid).toBe('tenant-1')
  })

  it('rechaza ticket vencido', () => {
    const now = Date.now()
    const { ticket } = createTicket(
      { userId: 'user-1', tenantId: 'tenant-1' },
      KEY,
      5_000,
      now,
    )
    expect(verifyTicket(ticket, KEY, now + 6_000)).toBeNull()
  })

  it('rechaza firma de otra clave o ticket alterado', () => {
    const now = Date.now()
    const { ticket } = createTicket(
      { userId: 'user-1', tenantId: 'tenant-1' },
      KEY,
      60_000,
      now,
    )
    expect(verifyTicket(ticket, randomBytes(32).toString('base64'), now)).toBeNull()
    expect(verifyTicket(`${ticket}x`, KEY, now)).toBeNull()
    expect(verifyTicket('no-es-un-ticket', KEY, now)).toBeNull()
  })
})
