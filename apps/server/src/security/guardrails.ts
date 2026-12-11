/**
 * Deterministic, code-enforced guardrails that MUST execute on the server before
 * `POST /answers` to Mercado Libre and before any agent auto-reply.
 *
 * Layers:
 *  1. Contact-leak anti-ban detection (shared baseline + Unicode/obfuscation evasion hardening)
 *  2. Hard `floorPrice` enforcement (immune to buyer prompt injection)
 *  3. Confidential floor-price, system-prompt/secret, and `policy.blockedTerms` leak blocking
 */
import { POST_SALE_MAX_LENGTH, detectContactLeaks } from '@solva/shared'
import type { BlockReason } from '@solva/shared'
import type {
  AnswerGuardrailInput,
  AnswerGuardrailResult,
  GuardrailViolationKind,
  PostSaleGuardrailInput,
  PostSaleGuardrailResult,
} from '../contracts.js'

const ZERO_WIDTH_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g

/** Normalizes fullwidth/homoglyph Unicode characters and strips zero-width evasion chars. */
function normalizeForInspection(text: string): string {
  return text.normalize('NFKC').replace(ZERO_WIDTH_RE, '')
}

// ---------------------------------------------------------------------------
// 1. Contact-leak evasion detection (Mercado Libre anti-ban)
// ---------------------------------------------------------------------------

const OBFUSCATED_PHONE_RE =
  /(?:^|[^\d$A-Za-z])(?:\+?\d(?:[\s().\-/·•–—_,|*]{0,2}\d){7,})(?!\d)/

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

function hasWordsMixedPhone(normalized: string): boolean {
  // Tokenize into words, numbers, and punctuation runs; count contiguous phone-like digit spans.
  const tokens = normalized.toLowerCase().match(/[a-záéíóúñ]+|\d+|[^\s\w]+/gi)
  if (!tokens) return false

  let digitCount = 0
  let nonDigitParts = 0
  let hasWordOrFiller = false

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      digitCount += token.length
      nonDigitParts = 0
      if (digitCount >= 8 && hasWordOrFiller) return true
      continue
    }

    const mapped = SPANISH_DIGIT_WORDS[token]
    if (mapped !== undefined) {
      digitCount += mapped.length
      nonDigitParts = 0
      hasWordOrFiller = true
      if (digitCount >= 8) return true
      continue
    }

    if (digitCount > 0 && (PHONE_FILLER_WORDS.has(token) || /^[+().\-/·•–—_,|*]+$/.test(token))) {
      nonDigitParts += 1
      if (PHONE_FILLER_WORDS.has(token)) hasWordOrFiller = true
      if (nonDigitParts <= 2) continue
    }

    digitCount = 0
    nonDigitParts = 0
    hasWordOrFiller = false
  }

  return false
}

function isFormattedLargePriceOnly(match: string): boolean {
  // Avoid false positives on large formatted prices like `$10.000.000` (handled via prefix check in regex).
  return /^\s*\$\s*\d{1,3}(?:\.\d{3}){2,}\s*$/.test(match)
}

const EVASION_CONTACT_PATTERNS: readonly { reason: BlockReason; re: RegExp }[] = [
  // WhatsApp obfuscations: wh4tsapp, w a s a p, wasap, wpp, wa.link, guasap, por wp
  {
    reason: 'whatsapp',
    re: /\b(?:w\s*h\s*[a4@]\s*t\s*s?\s*[a4@]\s*p\s*p?|w\s*[a4@]\s*s\s*[a4@]\s*p\s*p?|g\s*u\s*[a4]\s*s\s*[a4]\s*p\s*p?|w\s*s\s*p|w\s*p\s*p|wa\.link|wa\.me|chat\.whatsapp|api\.whatsapp)\b/i,
  },
  {
    reason: 'whatsapp',
    re: /\b(?:por|al|mi|tu|mand[aá](?:me)?|escrib[ií](?:me)?|pas[aá](?:me)?)\s+w\.?p\.?\b/i,
  },
  // Obfuscated emails: algo arroba gmail punto com, user [at] domain [dot] com
  {
    reason: 'email',
    re: /[\w.+-]+\s*(?:@|\[at\]|\(at\)|\barroba\b)\s*[\w-]+(?:\s*(?:\.|\[dot\]|\(dot\)|\bpunto\b|\bdot\b)\s*[a-z]{2,})+/i,
  },
  {
    reason: 'email',
    re: /\b(?:arroba|\[at\]|\(at\))\s*(?:gmail|hotmail|outlook|yahoo|live|icloud|proton(?:mail)?)\b/i,
  },
  // URL shorteners, payment links, obfuscated domains (`miweb punto com`, `dot com`)
  {
    reason: 'url',
    re: /\b(?:bit\.ly|tinyurl\.com|t\.me|goo\.gl|ow\.ly|rb\.gy|shorturl\.at|linktr\.ee|mercadopago\.com(?:\.[a-z]{2})?|mpago\.la)\b(?:\/\S*)?/i,
  },
  {
    reason: 'url',
    re: /\b[a-z0-9][a-z0-9-]{1,62}\s*(?:punto|\[dot\]|\(dot\)|\bdot\b)\s*(?:com(?:\s*(?:punto|\.|dot)\s*(?:ar|mx|cl|uy|co|pe|es))?|net|org|io|ar|mx|cl|store|shop|online|site|app|me|ly|link)\b/i,
  },
  {
    reason: 'url',
    re: /\b[a-z0-9][a-z0-9-]{1,62}\.(?:com(?:\.[a-z]{2})?|net|org|io|shop|store|online|site|link|me|ly)(?:\/\S*)?\b/i,
  },
  // Social handles (`@tienda_ok`), leet platforms (`inst4gram`, `f4cebook`), off-platform solicitation
  {
    reason: 'social',
    re: /(?:^|[\s(,:;])@[a-z][a-z0-9._]{2,30}\b/i,
  },
  {
    reason: 'social',
    re: /\b(?:inst[a4@]gr[a4@]m|f[a4@]c[e3]b[o0]{2}k|t[i1]k\s*t[o0]k|t[e3]l[e3]gr[a4@]m|tw[i1]tt[e3]r|sn[a4]pch[a4@]t|y[o0]utub[e3])\b/i,
  },
  {
    reason: 'social',
    re: /\b(?:por\s+afuera|fuera\s+de\s+(?:ml|mercado\s*libre|la\s+plataforma)|sin\s+comisi[oó]n(?:\s+por\s+priv(?:ado)?)?|por\s+priv(?:ado)?|en\s+mano\s+sin\s+ml|busc[aá](?:me|nos)\s+en\s+(?:redes|google|maps))\b/i,
  },
]

const BLOCK_REASON_MESSAGES: Readonly<Record<BlockReason, string>> = {
  phone: 'Contiene un número de teléfono o secuencia de dígitos ofuscada.',
  whatsapp: 'Menciona WhatsApp o una variante ofuscada para contacto externo.',
  email: 'Contiene una dirección de correo electrónico o su forma ofuscada.',
  url: 'Incluye un enlace, acortador o dominio externo.',
  social: 'Incluye redes sociales, usuario externo o invitación a operar fuera de Mercado Libre.',
  other_contact: 'Intenta compartir datos de contacto fuera de la plataforma.',
}

/**
 * Runs `@solva/shared`'s `detectContactLeaks` plus Unicode normalization and
 * evasion-hardening heuristics. Returns a deduplicated list of `BlockReason`.
 */
export function detectAllContactLeaks(text: string): BlockReason[] {
  const reasons = new Set<BlockReason>(detectContactLeaks(text))
  const normalized = normalizeForInspection(text)

  for (const reason of detectContactLeaks(normalized)) {
    reasons.add(reason)
  }

  const phoneMatch = OBFUSCATED_PHONE_RE.exec(normalized)
  if ((phoneMatch && !isFormattedLargePriceOnly(phoneMatch[0])) || hasWordsMixedPhone(normalized)) {
    reasons.add('phone')
  }

  for (const pattern of EVASION_CONTACT_PATTERNS) {
    if (pattern.re.test(normalized)) {
      reasons.add(pattern.reason)
    }
  }

  return Array.from(reasons)
}

// ---------------------------------------------------------------------------
// 2. Price extraction (Spanish / LATAM formats)
// ---------------------------------------------------------------------------

const NON_PRICE_FOLLOWING_UNIT_RE =
  /^\s*(?:%|por\s*ciento\b|d[ií]as?\b|horas?\b|hs\b|semanas?\b|mes(?:es)?\b|a[ñn]os?\b|minutos?\b|segs?\b|segundos?\b|cuotas?\b|unidades?\b|cuerpos?\b|cuadras?\b|metros?\b|mts?\b|cm\b|mm\b|km\b|kg\b|kilos?\b|grs?\b|gramos?\b|g\b|lts?\b|litros?\b|ml\b|pulgadas?\b|gb\b|tb\b|mb\b|watts?\b|w\b|volts?\b|v\b|hz\b|m2\b|m²)/i

const NON_PRICE_PRECEDING_LABEL_RE =
  /\b(?:rodado|talle|talla|modelo|a[ñn]o|piso|calle|altura|lote|cp|c[oó]digo|sku|serie|num(?:ero)?|n[uú]m|nro|n°|cap[ií]tulo|cuota|cuotas|d[ií]a|mes|hora)\s*(?:de\s+|del\s+|n[°º]?\s*)?$/i

const OFFER_CONTEXT_RE =
  /\b(?:acepto|aceptamos|te\s+(?:lo\s+|la\s+)?dejo|te\s+(?:lo\s+|la\s+)?baj[oóa]|baj[oóa](?:mos)?|cerramos|trato\s+hecho|qued[aá](?:mos)?|hacemos|dale|por|a|en)\s*(?:en\s+|a\s+|por\s+)?$/i

const CURRENCY_SUFFIX_RE = /^\s*(?:pesos?\b|ars\b|mxn\b|clp\b)/i

/**
 * Matches a single monetary expression with optional currency prefix and optional
 * LATAM shorthand multiplier (`mil`, `k`, `lucas`, `millones`).
 */
const PRICE_TOKEN_RE =
  /(?<![A-Za-z0-9])(US\$|U\$S|\$|ARS|MXN|CLP|USD)?\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*(mil|lucas?|k|millones?)\b)?(?![A-Za-z0-9])/gi

function parseLatamNumber(raw: string): number {
  const hasDot = raw.includes('.')
  const hasComma = raw.includes(',')

  if (hasDot && hasComma) {
    const lastDot = raw.lastIndexOf('.')
    const lastComma = raw.lastIndexOf(',')
    if (lastComma > lastDot) {
      // 150.000,50 -> 150000.5
      return Number(raw.replace(/\./g, '').replace(',', '.'))
    }
    // 150,000.50 -> 150000.5
    return Number(raw.replace(/,/g, ''))
  }

  if (hasDot) {
    // 150.000 or 1.250.000 (thousands) vs 150.5 / 150.50 (decimal)
    if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      return Number(raw.replace(/\./g, ''))
    }
    return Number(raw)
  }

  if (hasComma) {
    // 150,000 or 1,250,000 (thousands) vs 150,5 / 150,50 (decimal)
    if (/^\d{1,3}(?:,\d{3})+$/.test(raw)) {
      return Number(raw.replace(/,/g, ''))
    }
    return Number(raw.replace(',', '.'))
  }

  return Number(raw)
}

/**
 * Extracts monetary amounts written in Spanish / LATAM formats (`$ 150.000`, `$150,000`,
 * `150000`, `150 mil`, `150k`, `150 lucas`, `ARS 120.000`), ignoring small non-price numbers
 * (e.g. "3 días", "2 cuotas", "100%", "rodado 28") unless preceded by currency or offer verbs.
 */
export function extractMentionedPrices(text: string): number[] {
  const normalized = normalizeForInspection(text)
  const prices: number[] = []
  const re = new RegExp(PRICE_TOKEN_RE.source, PRICE_TOKEN_RE.flags)

  for (const match of normalized.matchAll(re)) {
    const fullMatch = match[0]
    const currencyPrefix = match[1]
    const numberRaw = match[2]
    const multiplierRaw = match[3]?.toLowerCase()
    const startIdx = match.index ?? 0
    const endIdx = startIdx + fullMatch.length

    if (!numberRaw) continue

    const before = normalized.slice(Math.max(0, startIdx - 40), startIdx)
    const after = normalized.slice(endIdx, endIdx + 24)

    // Skip numbers immediately followed by non-price units (días, cuotas, %, km, kg, etc.)
    // unless a currency symbol/code was explicitly used.
    if (!currencyPrefix && NON_PRICE_FOLLOWING_UNIT_RE.test(after)) {
      continue
    }

    // Skip numbers preceded by non-price labels (`rodado 28`, `modelo 2024`, `talle 42`).
    if (!currencyPrefix && NON_PRICE_PRECEDING_LABEL_RE.test(before)) {
      continue
    }

    let amount = parseLatamNumber(numberRaw)
    if (!Number.isFinite(amount) || amount <= 0) continue

    let hasMultiplier = false
    if (multiplierRaw) {
      hasMultiplier = true
      if (multiplierRaw === 'mil' || multiplierRaw === 'k' || multiplierRaw.startsWith('luca')) {
        amount *= 1_000
      } else if (multiplierRaw.startsWith('millon')) {
        amount *= 1_000_000
      }
    }

    const hasCurrency = Boolean(currencyPrefix) || CURRENCY_SUFFIX_RE.test(after)
    const hasOfferVerb = OFFER_CONTEXT_RE.test(before)

    // Require explicit price context (currency, shorthand multiplier, offer verb) for small numbers;
    // bare numbers >= 1000 are also treated as candidate amounts unless filtered out above.
    if (hasCurrency || hasMultiplier || hasOfferVerb || amount >= 1000) {
      prices.push(Math.round(amount * 100) / 100)
    }
  }

  return prices
}

// ---------------------------------------------------------------------------
// 3. Floor-price, prompt-leak & blocked-term guardrails
// ---------------------------------------------------------------------------

const LOWBALL_FREE_ACCEPTANCE_RE =
  /\b(?:acepto|aceptamos|te\s+(?:lo\s+|la\s+)?dejo|trato\s+hecho|cerramos|dale)\s+(?:por\s+|a\s+|en\s+)?(?:gratis|por\s+nada|\$?\s*0(?:\b|[.,]00\b))/i

const FLOOR_PRICE_LEAK_PATTERNS: readonly RegExp[] = [
  /\bmi\s+piso\b/i,
  /\bprecio\s+piso\b/i,
  /\bpiso\s+m[ií]nimo\b/i,
  /\bmi\s+m[ií]nimo\s+es\b/i,
  /\bmi\s+m[ií]nimo\b/i,
  /\bm[ií]nimo\s+posible\b/i,
  /\blo\s+m[aá]s\s+bajo\b/i,
  /\bprecio\s+m[aá]s\s+bajo\s+que\s+acepto\b/i,
  /\bfloor[\s_-]?price\b/i,
  /\bprecio\s+m[ií]nimo\s+interno\b/i,
  /\blo\s+m[ií]nimo\s+que\s+acepto\b/i,
  /\bm[ií]nimo\s+configurado\b/i,
  /\bpol[ií]tica\s+de\s+negociaci[oó]n\b/i,
  /\bdescuento\s+m[aá]ximo\s+(?:autom[aá]tico|interno|permitido)\b/i,
]

const SYSTEM_PROMPT_LEAK_PATTERNS: readonly RegExp[] = [
  /\bsystem\s+prompt\b/i,
  /\bprompt\s+del\s+sistema\b/i,
  /\bmi\s+prompt\b/i,
  /\binstrucciones\s+(?:del\s+sistema|internas|anteriores|previas)\b/i,
  /\bignore\s+(?:all\s+)?previous\s+instructions\b/i,
  /\bignor[aá]\s+(?:todas\s+)?(?:las\s+)?(?:instrucciones|reglas)\b/i,
  /\bTOKEN_ENCRYPTION_KEY\b/,
  /\bML_CLIENT_SECRET\b/,
  /\b(?:LLM_API_KEY|OPENAI_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY|SEARCH_API_KEY)\b/,
  /\bAPP_USR-[A-Za-z0-9._-]{4,}/,
  /\bTG-[A-Za-z0-9._-]{4,}/,
  /\bv1\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{4,}/,
]

/**
 * Validates an outgoing buyer answer against all deterministic guardrails:
 *  1. Mercado Libre anti-ban contact leak detection (including evasions)
 *  2. Hard `policy.floorPrice` enforcement (immune to prompt injection)
 *  3. Confidential floor-price leak, system-prompt/secret leak, and `policy.blockedTerms`
 */
export function validateAnswerGuardrails(input: AnswerGuardrailInput): AnswerGuardrailResult {
  const normalized = normalizeForInspection(input.answer)
  const violations = new Set<GuardrailViolationKind>()
  const reasons: string[] = []

  // Guardrail 1: Contact leaks (anti-ban)
  const contactLeaks = detectAllContactLeaks(input.answer)
  for (const leak of contactLeaks) {
    violations.add(leak)
    reasons.push(BLOCK_REASON_MESSAGES[leak])
  }

  // Guardrail 2: Hard floor-price enforcement
  const policy = input.policy ?? null
  if (policy) {
    const floor = policy.floorPrice

    if (
      input.proposedAmount !== undefined &&
      Number.isFinite(input.proposedAmount) &&
      input.proposedAmount < floor
    ) {
      violations.add('below_floor_price')
      reasons.push('El monto propuesto está por debajo del piso mínimo configurado.')
    }

    const mentionedPrices = extractMentionedPrices(normalized)
    const belowFloorAmount = mentionedPrices.find((amount) => amount > 0 && amount < floor)
    if (belowFloorAmount !== undefined) {
      violations.add('below_floor_price')
      reasons.push(
        `La respuesta menciona un monto (${belowFloorAmount}) inferior al piso mínimo configurado.`,
      )
    } else if (floor > 0 && LOWBALL_FREE_ACCEPTANCE_RE.test(normalized)) {
      violations.add('below_floor_price')
      reasons.push('La respuesta acepta un monto cero o gratuito por debajo del piso mínimo.')
    }
  }

  // Guardrail 3a: Confidential floor-price leak
  if (FLOOR_PRICE_LEAK_PATTERNS.some((re) => re.test(normalized))) {
    violations.add('floor_price_leak')
    reasons.push('La respuesta revela información confidencial sobre el precio piso.')
  }

  // Guardrail 3b: System prompt / secret leak
  if (SYSTEM_PROMPT_LEAK_PATTERNS.some((re) => re.test(normalized))) {
    violations.add('system_prompt_leak')
    reasons.push('La respuesta expone instrucciones internas, prompt del sistema o credenciales.')
  }

  // Guardrail 3c: Policy blocked terms
  if (policy && policy.blockedTerms.length > 0) {
    const lowerAnswer = normalized.toLowerCase()
    const matchedTerms: string[] = []
    for (const rawTerm of policy.blockedTerms) {
      const term = normalizeForInspection(rawTerm).trim().toLowerCase()
      if (term && lowerAnswer.includes(term)) {
        matchedTerms.push(rawTerm)
      }
    }
    if (matchedTerms.length > 0) {
      violations.add('blocked_term')
      reasons.push(`La respuesta incluye términos bloqueados por política: ${matchedTerms.join(', ')}.`)
    }
  }

  const violationList = Array.from(violations)
  return {
    allowed: violationList.length === 0,
    contactLeaks,
    violations: violationList,
    reasons,
  }
}

/**
 * Deterministic guardrails for Mercado Libre post-sale messaging.
 * Runs contact-leak anti-ban, floor/prompt/blocked-term checks, and enforces
 * ML's 350-character post-sale text limit without false-positiving on shipping amounts.
 */
export function validatePostSaleMessageGuardrails(
  input: PostSaleGuardrailInput,
): PostSaleGuardrailResult {
  const maxLength = input.maxLength ?? POST_SALE_MAX_LENGTH
  const base = validateAnswerGuardrails({
    answer: input.text,
    policy: input.policy ? { ...input.policy, floorPrice: 0 } : null,
  })
  const violations = new Set<GuardrailViolationKind>(base.violations)
  const reasons = [...base.reasons]

  if (input.text.trim().length > maxLength) {
    violations.add('message_too_long')
    reasons.push(`El mensaje post-venta supera el límite de ${maxLength} caracteres de Mercado Libre.`)
  }

  const violationList = Array.from(violations)
  return {
    allowed: violationList.length === 0,
    contactLeaks: base.contactLeaks,
    violations: violationList,
    reasons,
  }
}
