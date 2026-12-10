/**
 * OAuth 2.0 PKCE (S256) and timing-safe single-use state verification.
 *
 * Used by the Mercado Libre OAuth flow to prevent authorization code interception
 * and CSRF/state replay attacks.
 */
import { createHash, randomBytes } from 'node:crypto'
import { safeEqual } from '../lib/crypto.js'

/** Single-use OAuth state time-to-live (10 minutes). */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000

const CLOCK_SKEW_TOLERANCE_MS = 5_000

export interface PkcePair {
  codeVerifier: string
  codeChallenge: string
  method: 'S256'
}

export interface OAuthStateCandidate {
  state: string
  codeVerifier: string
  createdAt: string
  used: boolean
}

/**
 * Generates a high-entropy PKCE verifier (256 bits, base64url) and its S256 challenge.
 * Plain PKCE is never used.
 */
export function generatePkcePair(): PkcePair {
  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier, 'utf8').digest('base64url')
  return {
    codeVerifier,
    codeChallenge,
    method: 'S256',
  }
}

/** Generates a 256-bit single-use OAuth `state` nonce encoded as base64url. */
export function generateOAuthState(): string {
  return randomBytes(32).toString('base64url')
}

/** Verifies that `codeVerifier` hashes (SHA-256 base64url) to `codeChallenge` in constant time. */
export function verifyPkceChallenge(codeVerifier: string, codeChallenge: string): boolean {
  if (!codeVerifier || !codeChallenge) return false
  const expected = createHash('sha256').update(codeVerifier, 'utf8').digest('base64url')
  return safeEqual(expected, codeChallenge)
}

/**
 * Finds the matching unused, non-expired OAuth state entry using constant-time comparison.
 * Iterates through all eligible candidates without short-circuiting to avoid timing leaks.
 */
export function findValidOAuthState<T extends OAuthStateCandidate>(
  receivedState: string,
  candidates: readonly T[],
  now: number = Date.now(),
  ttlMs: number = OAUTH_STATE_TTL_MS,
): T | null {
  if (!receivedState) return null

  let matched: T | null = null
  for (const candidate of candidates) {
    if (candidate.used) continue
    const createdMs = Date.parse(candidate.createdAt)
    if (!Number.isFinite(createdMs)) continue
    const ageMs = now - createdMs
    if (ageMs > ttlMs || ageMs < -CLOCK_SKEW_TOLERANCE_MS) continue
    if (safeEqual(candidate.state, receivedState)) {
      matched = candidate
    }
  }
  return matched
}
