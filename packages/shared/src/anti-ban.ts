/**
 * Solva — Shared Mercado Libre anti-ban contact-leak detection & redaction (additive v1).
 *
 * Single source of truth for Unicode normalization, homoglyph/obfuscation evasion
 * detection, price-safe phone matching, and contact-leak redaction across server,
 * cloud, panel, and web surfaces.
 *
 * IMPORTANT: Never delegate phone matching to `detectContactLeaks` in `deska-actions.ts`,
 * because its legacy phone regex false-positives on large formatted prices like `$12.500.000`.
 */
import type { BlockReason } from './schemas.js'

const ZERO_WIDTH_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g

const CYRILLIC_HOMOGLYPHS: Readonly<Record<string, string>> = {
  '\u0430': 'a', // а
  '\u0410': 'A', // А
  '\u0412': 'B', // В
  '\u0435': 'e', // е
  '\u0415': 'E', // Е
  '\u043E': 'o', // о
  '\u041E': 'O', // О
  '\u0440': 'p', // р
  '\u0420': 'P', // Р
  '\u0441': 'c', // с
  '\u0421': 'C', // С
  '\u0445': 'x', // х
  '\u0425': 'X', // Х
  '\u0443': 'y', // у
  '\u0423': 'Y', // У
  '\u0456': 'i', // і
  '\u0406': 'I', // І
  '\u0458': 'j', // ј
  '\u0408': 'J', // Ј
  '\u0455': 's', // ѕ
  '\u0405': 'S', // Ѕ
  '\u043A': 'k', // к
  '\u041A': 'K', // К
  '\u043C': 'm', // м
  '\u041C': 'M', // М
  '\u043D': 'h', // н
  '\u041D': 'H', // Н
  '\u0442': 't', // т
  '\u0422': 'T', // Т
}

const CYRILLIC_HOMOGLYPH_RE = /[\u0405\u0406\u0408\u0410\u0412\u0415\u041A\u041C\u041D\u041E\u0420\u0421\u0422\u0423\u0425\u0430\u0435\u043A\u043C\u043D\u043E\u0440\u0441\u0442\u0443\u0445\u0455\u0456\u0458]/g

/**
 * Normalizes fullwidth/compatibility Unicode characters (NFKC), strips invisible
 * zero-width/control evasion characters, and folds common Cyrillic homoglyphs to ASCII.
 */
export function normalizeForInspection(text: string): string {
  return text
    .normalize('NFKC')
    .replace(ZERO_WIDTH_RE, '')
    .replace(CYRILLIC_HOMOGLYPH_RE, (ch) => CYRILLIC_HOMOGLYPHS[ch] ?? ch)
}

// ---------------------------------------------------------------------------
// Non-phone contact-leak patterns (baseline + obfuscation / evasion corpus)
// ---------------------------------------------------------------------------

interface ContactPattern {
  readonly reason: BlockReason
  readonly re: RegExp
}

const EMAIL_PATTERNS: readonly RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.]{2,}/i,
  /[\w.+-]+\s*(?:@|\[at\]|\(at\)|\barroba\b)\s*[\w-]+(?:\s*(?:\.|\[dot\]|\(dot\)|\bpunto\b|\bdot\b)\s*[a-z]{2,})+/i,
  /\b(?:arroba|\[at\]|\(at\))\s*(?:gmail|hotmail|outlook|yahoo|live|icloud|proton(?:mail)?)\b/i,
]

const URL_PATTERNS: readonly RegExp[] = [
  /\b(?:https?:\/\/|www\.)\S+/i,
  /\b(?:bit\.ly|tinyurl\.com|t\.me|goo\.gl|ow\.ly|rb\.gy|shorturl\.at|linktr\.ee|mercadopago\.com(?:\.[a-z]{2})?|mpago\.la)\b(?:\/\S*)?/i,
  /\b[a-z0-9][a-z0-9-]{1,62}\s*(?:punto|\[dot\]|\(dot\)|\bdot\b)\s*(?:com(?:\s*(?:punto|\.|dot)\s*(?:ar|mx|cl|uy|co|pe|es))?|net|org|io|ar|mx|cl|store|shop|online|site|app|me|ly|link)\b/i,
  /(?<!@)\b[a-z0-9][a-z0-9-]{1,62}\.(?:com(?:\.[a-z]{2})?|net|org|io|shop|store|online|site|link|me|ly)(?:\/\S*)?\b/i,
]

const WHATSAPP_PATTERNS: readonly RegExp[] = [
  /\b(?:wa\.link|wa\.me|chat\.whatsapp(?:\.com)?|api\.whatsapp(?:\.com)?)(?:\/\S*)?/i,
  /\b(?:w[\s._-]*h[\s._-]*[a4@][\s._-]*t[\s._-]*s?[\s._-]*[a4@][\s._-]*p[\s._-]*p?|w[\s._-]*[a4@][\s._-]*s[\s._-]*[a4@][\s._-]*p[\s._-]*p?|g[\s._-]*u[\s._-]*[a4][\s._-]*s[\s._-]*[a4][\s._-]*p[\s._-]*p?|w[\s._-]*s[\s._-]*p|w[\s._-]*p[\s._-]*p)\b/i,
  /\b(?:por|al|mi|tu|mand[aá](?:me)?|escrib[ií](?:me)?|pas[aá](?:me)?)\s+w\.?p\.?\b/i,
]

const SOCIAL_HANDLE_RE = /(^|[\s(,:;])(@[a-z][a-z0-9._]{2,30}\b)/i

const SOCIAL_PATTERNS: readonly RegExp[] = [
  /\b(?:instagram|ig|facebook|fb|tiktok|telegram|twitter|x\.com)\b/i,
  /\b(?:inst[a4@]gr[a4@]m|f[a4@]c[e3]b[o0]{2}k|t[i1]k[\s._-]*t[o0]k|t[e3]l[e3]gr[a4@]m|tw[i1]tt[e3]r|sn[a4]pch[a4@]t|y[o0]utub[e3])\b/i,
  /\b(?:por\s+afuera|fuera\s+de\s+(?:ml|mercado\s*libre|la\s+plataforma)|sin\s+comisi[oó]n(?:\s+por\s+priv(?:ado)?)?|por\s+priv(?:ado)?|en\s+mano\s+sin\s+ml|busc[aá](?:me|nos)\s+en\s+(?:redes|google|maps))\b/i,
]

const NON_PHONE_PATTERNS: readonly ContactPattern[] = [
  ...EMAIL_PATTERNS.map((re) => ({ reason: 'email' as const, re })),
  ...URL_PATTERNS.map((re) => ({ reason: 'url' as const, re })),
  ...WHATSAPP_PATTERNS.map((re) => ({ reason: 'whatsapp' as const, re })),
  { reason: 'social', re: SOCIAL_HANDLE_RE },
  ...SOCIAL_PATTERNS.map((re) => ({ reason: 'social' as const, re })),
]

// ---------------------------------------------------------------------------
// Phone detection with strict formatted-price masking
// ---------------------------------------------------------------------------

/**
 * Matches legitimate formatted monetary prices with strict thousands grouping
 * (`$12.500.000`, `$12,500,000.00`, `USD 10.000.000`, `12.500.000 pesos`) so they
 * are never confused with 8+ digit phone numbers.
 */
const FORMATTED_PRICE_RE =
  /(?:(?<![A-Za-z0-9])(?:US\$|U\$S|U\$D|USD|ARS|MXN|CLP|\$)\s*\d{1,3}(?:(?:\.\d{3}){2,}(?:,\d{1,2})?|(?:,\d{3}){2,}(?:\.\d{1,2})?)(?![\d.,])|(?<![A-Za-z0-9])\d{1,3}(?:(?:\.\d{3}){2,}(?:,\d{1,2})?|(?:,\d{3}){2,}(?:\.\d{1,2})?)\s*(?:pesos?|ars|mxn|clp|usd|d[oó]lares?)\b)/gi

const OBFUSCATED_PHONE_RE =
  /(?:^|[^\dA-Za-z])(?:\+?\d(?:[\s().\-/·•–—_,|*]{0,3}\d){7,})(?!\d)/

const OBFUSCATED_PHONE_REDACT_RE =
  /(^|[^\dA-Za-z])(\+?\d(?:[\s().\-/·•–—_,|*]{0,3}\d){7,})(?!\d)/g

const SPANISH_DIGIT_WORDS: Readonly<Record<string, string>> = {
  cero: '0',
  uno: '1',
  una: '1',
  dos: '2',
  tres: '3',
  cuatro: '4',
  cinco: '5',
  seis: '6',
  siete: '7',
  ocho: '8',
  nueve: '9',
  diez: '10',
  once: '11',
  doce: '12',
  trece: '13',
  catorce: '14',
  quince: '15',
}

const PHONE_FILLER_WORDS = new Set([
  'guion',
  'guión',
  'espacio',
  'barra',
  'punto',
  'coma',
  'y',
  'con',
  'mas',
  'más',
])

const WORD_PHONE_TOKEN_RE = /[a-záéíóúñ]+|\d+|[^\s\w]+/gi
const PHONE_PUNCT_TOKEN_RE = /^[+().\-/·•–—_,|*]+$/

interface TextSpan {
  readonly start: number
  readonly end: number
}

function findWordsMixedPhoneSpans(input: string): TextSpan[] {
  const spans: TextSpan[] = []
  let spanStart = -1
  let lastDigitEnd = -1
  let digitCount = 0
  let nonDigitParts = 0
  let hasWordOrFiller = false

  const flush = () => {
    if (digitCount >= 8 && hasWordOrFiller && spanStart >= 0 && lastDigitEnd > spanStart) {
      spans.push({ start: spanStart, end: lastDigitEnd })
    }
    spanStart = -1
    lastDigitEnd = -1
    digitCount = 0
    nonDigitParts = 0
    hasWordOrFiller = false
  }

  for (const match of input.matchAll(WORD_PHONE_TOKEN_RE)) {
    const rawToken = match[0]
    const index = match.index ?? 0
    const token = rawToken.toLowerCase()

    if (/^\d+$/.test(token)) {
      if (spanStart === -1) spanStart = index
      digitCount += token.length
      nonDigitParts = 0
      lastDigitEnd = index + rawToken.length
      continue
    }

    const mapped = SPANISH_DIGIT_WORDS[token]
    if (mapped !== undefined) {
      if (spanStart === -1) spanStart = index
      digitCount += mapped.length
      nonDigitParts = 0
      hasWordOrFiller = true
      lastDigitEnd = index + rawToken.length
      continue
    }

    if (digitCount > 0 && (PHONE_FILLER_WORDS.has(token) || PHONE_PUNCT_TOKEN_RE.test(token))) {
      nonDigitParts += 1
      if (PHONE_FILLER_WORDS.has(token)) hasWordOrFiller = true
      if (nonDigitParts <= 2) continue
    }

    flush()
  }

  flush()
  return spans
}

function hasWordsMixedPhone(input: string): boolean {
  return findWordsMixedPhoneSpans(input).length > 0
}

/**
 * Detects all Mercado Libre anti-ban contact leaks across baseline and obfuscated
 * patterns without false-positiving on formatted monetary prices.
 * Returns a deduplicated list of `BlockReason`.
 */
export function detectAllContactLeaks(text: string): BlockReason[] {
  const normalized = normalizeForInspection(text)
  const reasons = new Set<BlockReason>()

  for (const pattern of NON_PHONE_PATTERNS) {
    if (pattern.re.test(normalized)) {
      reasons.add(pattern.reason)
    }
  }

  const phoneSurface = normalized.replace(FORMATTED_PRICE_RE, ' ')
  if (OBFUSCATED_PHONE_RE.test(phoneSurface) || hasWordsMixedPhone(phoneSurface)) {
    reasons.add('phone')
  }

  return Array.from(reasons)
}

/** Strict anti-ban safety check: `true` iff no baseline or obfuscated contact leaks are found. */
export function isAnswerSafeStrict(text: string): boolean {
  return detectAllContactLeaks(text).length === 0
}

const REDACTED_PLACEHOLDER = '[contacto bloqueado]'

function toGlobalRegex(re: RegExp): RegExp {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`
  return new RegExp(re.source, flags)
}

function encodeAlphaIndex(index: number): string {
  let n = index
  let out = ''
  do {
    out = String.fromCharCode(65 + (n % 26)) + out
    n = Math.floor(n / 26)
  } while (n > 0)
  return out
}

function redactWordsMixedPhones(input: string): string {
  const spans = findWordsMixedPhoneSpans(input)
  if (spans.length === 0) return input

  let result = ''
  let cursor = 0
  for (const span of spans) {
    result += input.slice(cursor, span.start) + REDACTED_PLACEHOLDER
    cursor = span.end
  }
  result += input.slice(cursor)
  return result
}

/**
 * Replaces detected contact leaks (including Unicode/homoglyph/obfuscated forms)
 * with `[contacto bloqueado]` while preserving legitimate formatted prices.
 */
export function redactContactLeaks(text: string): string {
  if (detectAllContactLeaks(text).length === 0) {
    return text
  }

  const normalized = normalizeForInspection(text)
  const preservedPrices: string[] = []

  // Protect legitimate formatted prices with digit-free private-use tokens.
  let redacted = normalized.replace(FORMATTED_PRICE_RE, (match) => {
    const token = `\uE000PRICE${encodeAlphaIndex(preservedPrices.length)}\uE001`
    preservedPrices.push(match)
    return token
  })

  for (const re of EMAIL_PATTERNS) {
    redacted = redacted.replace(toGlobalRegex(re), REDACTED_PLACEHOLDER)
  }

  for (const re of WHATSAPP_PATTERNS) {
    redacted = redacted.replace(toGlobalRegex(re), REDACTED_PLACEHOLDER)
  }

  for (const re of URL_PATTERNS) {
    redacted = redacted.replace(toGlobalRegex(re), REDACTED_PLACEHOLDER)
  }

  redacted = redacted.replace(
    toGlobalRegex(SOCIAL_HANDLE_RE),
    (_match, prefix: string) => `${prefix}${REDACTED_PLACEHOLDER}`,
  )

  for (const re of SOCIAL_PATTERNS) {
    redacted = redacted.replace(toGlobalRegex(re), REDACTED_PLACEHOLDER)
  }

  redacted = redacted.replace(
    OBFUSCATED_PHONE_REDACT_RE,
    (_match, prefix: string) => `${prefix}${REDACTED_PLACEHOLDER}`,
  )

  redacted = redactWordsMixedPhones(redacted)

  for (let i = 0; i < preservedPrices.length; i += 1) {
    const token = `\uE000PRICE${encodeAlphaIndex(i)}\uE001`
    const price = preservedPrices[i]
    if (price !== undefined) {
      redacted = redacted.replace(token, price)
    }
  }

  return redacted
}
