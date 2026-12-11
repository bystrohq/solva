/**
 * Local/Deska CORS origin policy and structured log redaction helpers.
 *
 * Deska panels run with an opaque origin (`Origin: null`), while local dev/demo
 * panels run on `http://localhost:<port>` or `http://127.0.0.1:<port>`.
 */

const LOCALHOST_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/

/** Public origins that host the OAuth callback bridge (HTTPS -> localhost). */
const TRUSTED_PUBLIC_ORIGINS: ReadonlySet<string> = new Set([
  'https://vendetodoo.vercel.app',
])

function isStrictLocalhostOrigin(origin: string): boolean {
  if (!LOCALHOST_ORIGIN_RE.test(origin)) return false
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:') return false
    if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') return false
    if (parsed.username || parsed.password) return false
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) return false
    if (parsed.port) {
      const port = Number(parsed.port)
      if (!Number.isInteger(port) || port < 1 || port > 65535) return false
    }
    return true
  } catch {
    return false
  }
}

/**
 * Evaluates whether an incoming `Origin` header is allowed under `configuredOrigin`.
 *
 * - When `configuredOrigin === '*'`: returns `'*'` (supports Deska `Origin: null` and localhost).
 * - Otherwise allows exact matches from comma-separated `configuredOrigin`, PLUS `'null'`
 *   (Deska sandbox), the Vercel OAuth callback origin and strict localhost
 *   (`http://localhost:<port>`, `http://127.0.0.1:<port>`).
 * - Rejects arbitrary remote internet origins (`https://evil.com` -> `null`).
 */
export function isAllowedOrigin(
  origin: string | undefined,
  configuredOrigin: string,
): string | null {
  const trimmedConfig = configuredOrigin.trim()
  if (trimmedConfig === '*') return '*'

  if (!origin) return null

  const allowedEntries = trimmedConfig
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)

  if (allowedEntries.includes('*')) return '*'
  if (origin === 'null') return 'null'
  if (TRUSTED_PUBLIC_ORIGINS.has(origin)) return origin
  if (allowedEntries.includes(origin)) return origin
  if (isStrictLocalhostOrigin(origin)) return origin

  return null
}

// ---------------------------------------------------------------------------
// Log sanitization & secret redaction
// ---------------------------------------------------------------------------

/** Normalized lowercase keys whose values MUST be redacted in all logs. */
export const REDACT_KEYS: ReadonlySet<string> = new Set([
  'authorization',
  'access_token',
  'accesstoken',
  'access_token_enc',
  'refresh_token',
  'refreshtoken',
  'refresh_token_enc',
  'client_secret',
  'clientsecret',
  'ml_client_secret',
  'token_encryption_key',
  'tokenencryptionkey',
  'api_key',
  'apikey',
  'llm_api_key',
  'openai_api_key',
  'google_generative_ai_api_key',
  'search_api_key',
  'tavily_api_key',
  'serpapi_api_key',
  'password',
  'cookie',
  'set_cookie',
  'code_verifier',
  'codeverifier',
])

const REDACTED = '[REDACTED]'

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/-/g, '_')
}

function redactStringSecrets(input: string): string {
  return input
    .replace(/\bAPP_USR-[A-Za-z0-9._-]+/g, 'APP_USR-[REDACTED]')
    .replace(/\bTG-[A-Za-z0-9._-]+/g, 'TG-[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bv1\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{4,}/g, 'v1.[REDACTED]')
}

function sanitizeInternal(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value

  if (typeof value === 'string') {
    return redactStringSecrets(value)
  }

  if (typeof value !== 'object') {
    return value
  }

  if (seen.has(value)) {
    return '[Circular]'
  }
  seen.add(value)

  if (value instanceof Error) {
    const sanitizedError: Record<string, unknown> = {
      name: value.name,
      message: redactStringSecrets(value.message),
    }
    if (value.stack) {
      sanitizedError.stack = redactStringSecrets(value.stack)
    }
    return sanitizedError
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeInternal(item, seen))
  }

  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (REDACT_KEYS.has(normalizeKey(key))) {
      out[key] = REDACTED
    } else {
      out[key] = sanitizeInternal(entry, seen)
    }
  }
  return out
}

/**
 * Recursively clones and redacts sensitive keys (`REDACT_KEYS`) and inline
 * token patterns (`APP_USR-*`, `TG-*`, `Bearer *`, `v1.*`) for safe structured logging.
 */
export function sanitizeForLog(value: unknown): unknown {
  return sanitizeInternal(value, new WeakSet<object>())
}
