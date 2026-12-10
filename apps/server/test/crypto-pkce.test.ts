import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { decodeKey, decryptToken, encryptToken, safeEqual } from '../src/lib/crypto.js'
import {
  OAUTH_STATE_TTL_MS,
  REDACT_KEYS,
  findValidOAuthState,
  generateOAuthState,
  generatePkcePair,
  isAllowedOrigin,
  sanitizeForLog,
  verifyPkceChallenge,
} from '../src/security/index.js'

describe('AES-256-GCM token encryption', () => {
  const base64Key = randomBytes(32).toString('base64')
  const hexKey = randomBytes(32).toString('hex')
  const otherKey = randomBytes(32).toString('base64')

  it('cifra y descifra correctamente con clave base64 y clave hex', () => {
    const secret = 'APP_USR-1234567890-010101-abcdef1234567890-999999'

    const encB64 = encryptToken(secret, base64Key)
    expect(encB64.startsWith('v1.')).toBe(true)
    expect(encB64.split('.')).toHaveLength(4)
    expect(decryptToken(encB64, base64Key)).toBe(secret)

    const encHex = encryptToken(secret, hexKey)
    expect(decryptToken(encHex, hexKey)).toBe(secret)
    expect(decodeKey(base64Key).length).toBe(32)
    expect(decodeKey(hexKey).length).toBe(32)
  })

  it('genera IVs distintos en cada cifrado del mismo plaintext', () => {
    const first = encryptToken('same-token', base64Key)
    const second = encryptToken('same-token', base64Key)

    expect(first).not.toBe(second)
    expect(first.split('.')[1]).not.toBe(second.split('.')[1])
    expect(decryptToken(first, base64Key)).toBe('same-token')
    expect(decryptToken(second, base64Key)).toBe('same-token')
  })

  it('rechaza ciphertext adulterado, auth tag alterado, IV alterado o clave incorrecta', () => {
    const encrypted = encryptToken('TG-secret-refresh-token', base64Key)
    const [version, iv, tag, ciphertext] = encrypted.split('.')
    expect(version).toBe('v1')
    expect(iv).toBeTruthy()
    expect(tag).toBeTruthy()
    expect(ciphertext).toBeTruthy()

    const flipFirstChar = (part: string) => (part.startsWith('A') ? `B${part.slice(1)}` : `A${part.slice(1)}`)

    expect(() =>
      decryptToken([version, iv, tag, flipFirstChar(ciphertext!)].join('.'), base64Key),
    ).toThrow()

    expect(() =>
      decryptToken([version, iv, flipFirstChar(tag!), ciphertext].join('.'), base64Key),
    ).toThrow()

    expect(() =>
      decryptToken([version, flipFirstChar(iv!), tag, ciphertext].join('.'), base64Key),
    ).toThrow()

    expect(() => decryptToken(encrypted, otherKey)).toThrow()
    expect(() => decryptToken('v2.abc.def.ghi', base64Key)).toThrow()
    expect(() => decodeKey('')).toThrow()
    expect(() => decodeKey('too-short')).toThrow()
  })

  it('safeEqual compara strings en tiempo constante y valida longitud', () => {
    expect(safeEqual('abc123', 'abc123')).toBe(true)
    expect(safeEqual('abc123', 'abc124')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('OAuth 2.0 PKCE (S256) y validación de state', () => {
  it('genera pares PKCE S256 únicos y verifica el challenge', () => {
    const pairA = generatePkcePair()
    const pairB = generatePkcePair()

    expect(pairA.method).toBe('S256')
    expect(pairA.codeVerifier.length).toBeGreaterThanOrEqual(43)
    expect(pairA.codeChallenge.length).toBeGreaterThanOrEqual(43)
    expect(pairA.codeVerifier).not.toBe(pairA.codeChallenge)
    expect(pairA.codeVerifier).not.toBe(pairB.codeVerifier)

    expect(verifyPkceChallenge(pairA.codeVerifier, pairA.codeChallenge)).toBe(true)
    expect(verifyPkceChallenge(pairB.codeVerifier, pairA.codeChallenge)).toBe(false)
    expect(verifyPkceChallenge('', pairA.codeChallenge)).toBe(false)
    expect(verifyPkceChallenge(pairA.codeVerifier, '')).toBe(false)
  })

  it('valida OAuth state: un solo uso, TTL de 10 min y búsqueda timing-safe', () => {
    const now = Date.parse('2026-12-10T18:00:00.000Z')
    const validState = generateOAuthState()
    const usedState = generateOAuthState()
    const expiredState = generateOAuthState()

    expect(OAUTH_STATE_TTL_MS).toBe(10 * 60 * 1000)
    expect(validState.length).toBeGreaterThanOrEqual(43)
    expect(validState).not.toBe(usedState)

    const candidates = [
      {
        state: usedState,
        codeVerifier: 'verifier-used',
        createdAt: new Date(now - 60_000).toISOString(),
        used: true,
      },
      {
        state: expiredState,
        codeVerifier: 'verifier-expired',
        createdAt: new Date(now - OAUTH_STATE_TTL_MS - 1_000).toISOString(),
        used: false,
      },
      {
        state: validState,
        codeVerifier: 'verifier-valid',
        createdAt: new Date(now - 2 * 60_000).toISOString(),
        used: false,
      },
    ] as const

    const found = findValidOAuthState(validState, candidates, now)
    expect(found).not.toBeNull()
    expect(found?.codeVerifier).toBe('verifier-valid')

    // Rejects already-used, expired, unknown, and empty states
    expect(findValidOAuthState(usedState, candidates, now)).toBeNull()
    expect(findValidOAuthState(expiredState, candidates, now)).toBeNull()
    expect(findValidOAuthState('unknown-state', candidates, now)).toBeNull()
    expect(findValidOAuthState('', candidates, now)).toBeNull()

    // Respects custom TTL override
    expect(findValidOAuthState(validState, candidates, now, 30_000)).toBeNull()
  })
})

describe('CORS hardening (isAllowedOrigin)', () => {
  it('retorna * cuando configuredOrigin es *', () => {
    expect(isAllowedOrigin('null', '*')).toBe('*')
    expect(isAllowedOrigin(undefined, '*')).toBe('*')
    expect(isAllowedOrigin('http://localhost:5173', '*')).toBe('*')
    expect(isAllowedOrigin('https://any.example', '*')).toBe('*')
  })

  it('permite orígenes configurados, Origin: null (Deska) y localhost estricto, rechazando remotos arbitrarios', () => {
    const configured = 'https://panel.vendetodo.local, https://demo.vendetodo.local'

    expect(isAllowedOrigin('null', configured)).toBe('null')
    expect(isAllowedOrigin('http://localhost:5173', configured)).toBe('http://localhost:5173')
    expect(isAllowedOrigin('http://127.0.0.1:3456', configured)).toBe('http://127.0.0.1:3456')
    expect(isAllowedOrigin('http://localhost', configured)).toBe('http://localhost')
    expect(isAllowedOrigin('https://panel.vendetodo.local', configured)).toBe(
      'https://panel.vendetodo.local',
    )
    expect(isAllowedOrigin('https://demo.vendetodo.local', configured)).toBe(
      'https://demo.vendetodo.local',
    )

    // Must reject arbitrary remote origins and malformed localhost bypass attempts
    expect(isAllowedOrigin('https://evil.com', configured)).toBeNull()
    expect(isAllowedOrigin('http://localhost.evil.com', configured)).toBeNull()
    expect(isAllowedOrigin('http://localhost@evil.com', configured)).toBeNull()
    expect(isAllowedOrigin('http://localhost:99999', configured)).toBeNull()
    expect(isAllowedOrigin(undefined, configured)).toBeNull()
  })
})

describe('sanitizeForLog y REDACT_KEYS', () => {
  it('redacta recursivamente claves sensibles y enmascara tokens ML inline preservando campos seguros', () => {
    expect(REDACT_KEYS.has('authorization')).toBe(true)
    expect(REDACT_KEYS.has('access_token')).toBe(true)
    expect(REDACT_KEYS.has('refresh_token')).toBe(true)
    expect(REDACT_KEYS.has('code_verifier')).toBe(true)

    const payload = {
      authorization: 'Bearer APP_USR-111111-secret',
      access_token: 'APP_USR-222222-secret',
      refresh_token: 'TG-333333-secret',
      client_secret: 'ml-secret-value',
      token_encryption_key: 'base64-key-value',
      api_key: 'sk-live-secret',
      password: 'hunter2',
      cookie: 'sid=abc',
      code_verifier: 'pkce-verifier-value',
      nested: {
        tokenHealth: 'ok',
        message: 'Falló request con APP_USR-999999-abc y refresh TG-888888-xyz',
        encrypted: 'v1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbb.cccccccc',
      },
      items: ['Bearer my-secret-jwt', 'texto limpio'],
    }

    const sanitized = sanitizeForLog(payload) as Record<string, unknown>
    expect(sanitized.authorization).toBe('[REDACTED]')
    expect(sanitized.access_token).toBe('[REDACTED]')
    expect(sanitized.refresh_token).toBe('[REDACTED]')
    expect(sanitized.client_secret).toBe('[REDACTED]')
    expect(sanitized.token_encryption_key).toBe('[REDACTED]')
    expect(sanitized.api_key).toBe('[REDACTED]')
    expect(sanitized.password).toBe('[REDACTED]')
    expect(sanitized.cookie).toBe('[REDACTED]')
    expect(sanitized.code_verifier).toBe('[REDACTED]')

    const nested = sanitized.nested as Record<string, unknown>
    expect(nested.tokenHealth).toBe('ok')
    expect(nested.message).toBe('Falló request con APP_USR-[REDACTED] y refresh TG-[REDACTED]')
    expect(nested.encrypted).toBe('v1.[REDACTED]')

    const items = sanitized.items as string[]
    expect(items[0]).toBe('Bearer [REDACTED]')
    expect(items[1]).toBe('texto limpio')
  })

  it('maneja referencias circulares y objetos Error sin lanzar excepciones', () => {
    const circular: Record<string, unknown> = { ok: true }
    circular.self = circular

    const sanitizedCircular = sanitizeForLog(circular) as Record<string, unknown>
    expect(sanitizedCircular.ok).toBe(true)
    expect(sanitizedCircular.self).toBe('[Circular]')

    const err = new Error('Token inválido APP_USR-55555-leak')
    const sanitizedErr = sanitizeForLog(err) as { name: string; message: string }
    expect(sanitizedErr.name).toBe('Error')
    expect(sanitizedErr.message).toBe('Token inválido APP_USR-[REDACTED]')
  })
})
