/**
 * Solva — PII shield for model and agent boundaries.
 *
 * Buyer messages are untrusted text that may contain names, phones, emails,
 * addresses, documents or money amounts. The LLM never needs those raw values:
 * it needs stable references it can reason about and (when the model must write
 * a reply) placeholders it can copy verbatim.
 *
 * Design choice: the token map is **request-scoped and in memory**. It is never
 * persisted, so there is no stale mapping to lose when a browser cache, Deska
 * storage or the local SQLite file is cleared. A draft is rehydrated before it
 * is stored or sent, so tokens never leave the process. The original data stays
 * in the app's own database, where it already lived.
 *
 * Fail-closed rule: if contact leaks survive the shield, callers must not send
 * the text to a third-party model. `ShieldResult.safe` is false in that case.
 */
import { detectAllContactLeaks, redactContactLeaks } from './anti-ban.js'
import type { BlockReason } from './schemas.js'

export type PiiKind =
  | 'person'
  | 'phone'
  | 'email'
  | 'url'
  | 'social'
  | 'document'
  | 'address'
  | 'money'

export interface PiiEntity {
  /** Opaque marker copied by the model, e.g. `[[P_7F3A9C2D]]`. */
  token: string
  kind: PiiKind
  /** Original value. Never sent to a third-party model. */
  value: string
}

export interface ShieldOptions {
  /** Mask currency amounts and bare 5..7 digit prices. Default false. */
  maskMoney?: boolean
  /** Known names (buyer nickname, `asker`, seller name) to mask even without a cue. */
  knownNames?: string[]
  /** Hard cap. Above it the result is marked unsafe instead of silently truncating. */
  maxEntities?: number
}

export interface ShieldResult {
  /** Text with opaque tokens. Safe to send to a model. */
  text: string
  entities: PiiEntity[]
  /** Contact leaks still present after shielding (empty is the only safe state). */
  residualLeaks: BlockReason[]
  safe: boolean
}

export interface RehydrateOptions {
  /** Kinds that may be restored. Contacts should never be restored into a reply. */
  allowKinds?: readonly PiiKind[]
}

export interface RehydrateResult {
  text: string
  /** Tokens the model invented or that are no longer in the map. */
  unknownTokens: string[]
}

const KIND_CODE: Readonly<Record<PiiKind, string>> = {
  person: 'P',
  phone: 'T',
  email: 'E',
  url: 'U',
  social: 'S',
  document: 'D',
  address: 'A',
  money: 'M',
}

const CODE_KIND: Readonly<Record<string, PiiKind>> = {
  P: 'person',
  T: 'phone',
  E: 'email',
  U: 'url',
  S: 'social',
  D: 'document',
  A: 'address',
  M: 'money',
}

const TOKEN_RE = /\[\[([PTEUDSAM])_([A-Z0-9]{8})\]\]/g
const TOKEN_LIKE_RE = /\[\[[^\]]{1,60}\]\]/g
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Kinds that are safe to put back into a buyer-facing draft. */
export const REHYDRATABLE_KINDS: readonly PiiKind[] = ['person', 'money']

const KIND_PRIORITY: Readonly<Record<PiiKind, number>> = {
  email: 100,
  url: 95,
  social: 90,
  document: 85,
  phone: 80,
  address: 70,
  money: 60,
  person: 50,
}

interface PiiSpan {
  start: number
  end: number
  kind: PiiKind
  value: string
}

const EMAIL_RE =
  /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/giu

const OBFUSCATED_EMAIL_RE =
  /\b[\w.+-]+\s*(?:\[at\]|\(at\)|\barroba\b)\s*[\w-]+(?:\s*(?:\[dot\]|\(dot\)|\.|\bpunto\b|\bdot\b)\s*[a-z]{2,})+/giu

const URL_RE =
  /\b(?:https?:\/\/|www\.)[^\s<>"']+/giu

const SHORT_URL_RE =
  /\b(?:wa\.me|t\.me|bit\.ly|tinyurl\.com|goo\.gl|ow\.ly|rb\.gy|linktr\.ee|mercadopago\.com(?:\.[a-z]{2})?|mpago\.la)(?:\/[^\s<>"']*)?/giu

const SOCIAL_RE = /(?:^|[\s(,:;])(@[a-z][a-z0-9._]{2,30}\b)/dgiu

const CUIT_RE = /\b(?:20|23|24|27|30|33|34)-?\d{8}-?\d\b/g

const CBU_RE = /(?<!\d)\d{22}(?!\d)/g

const DNI_CUE_RE =
  /\b(?:dni|documento|doc\.?)\s*(?:n[°º]?|n[uú]mero)?\s*(?:es|:|=)?\s*(\d{1,2}\.?\d{3}\.?\d{3})\b/dgiu

const ALIAS_RE =
  /\b(?:mi\s+)?alias(?:\s+(?:de\s+)?(?:mercadopago|mp))?\s*(?:es|:|=)?\s*([a-z0-9][a-z0-9._-]{2,40})/dgiu

const PHONE_CANDIDATE_RE =
  /(?<![\dA-Za-z])(?:\+?\d(?:[\s().\-/·•–—_,|*]{0,3}\d){7,})(?![\dA-Za-z])/g

const STRICT_PRICE_RE =
  /^\d{1,3}(?:\.\d{3}){2,}(?:,\d{1,2})?$|^\d{1,3}(?:,\d{3}){2,}(?:\.\d{1,2})?$/

const NON_PRICE_UNIT_RE =
  /^\s*(?:cm|mm|kg|kilos?|gr|g|m|mts|metros?|a[nñ]os?|mes(?:es)?|semanas?|d[ií]as?|horas?|cuotas?|cuerpos?|unidades?|litros?|lts|watts?|w|pulgadas?)\b/i

const STREET_RE =
  /\b(?:calle|avenida|av\.?|pasaje|ruta)\s+[^\n,.;!?]{2,60}\d{1,5}[^\n,.;!?]{0,20}/giu

const ADDRESS_CUE_RE =
  /\b(?:vivo\s+en|resido\s+en|mi\s+direcci[oó]n\s+es|direcci[oó]n\s*:|domicilio\s*:)\s+[^\n,;!?]{2,80}/giu

const MONEY_PREFIX_RE =
  /(?<![A-Za-z0-9])(?:US\$|U\$S|U\$D|USD|ARS|MXN|CLP|\$)\s*\d{1,3}(?:[.,]\d{3}){0,3}(?:[.,]\d{1,2})?/giu

const MONEY_SUFFIX_RE =
  /\b\d{1,3}(?:\.\d{3}){1,}(?:,\d{1,2})?\s*(?:pesos?|ars|mxn|clp|usd|d[oó]lares?)\b/giu

const MONEY_MULTIPLIER_RE = /\b\d{1,4}(?:[.,]\d{1,2})?\s*(?:mil|lucas?|k)\b/giu

const BARE_PRICE_RE = /(?<![\d.,])\d{5,7}(?![\d.,])/g

const PERSON_CUE_RE =
  /\b(?:mi\s+nombre(?:\s+completo)?\s*(?:es|:)|nombre\s+completo\s*:|me\s+llamo|soy|habla|te\s+escribe|les\s+habla|quien\s+habla|a\s+nombre\s+de|titular\s*:)\s+([\p{L}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){0,4})/dgiu

const NAME_STOPWORDS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'y',
  'e',
  'o',
  'u',
  'que',
  'por',
  'para',
  'con',
  'sin',
  'en',
  'un',
  'una',
  'mi',
  'tu',
  'su',
  'al',
  'a',
  'quiero',
  'quisiera',
  'necesito',
  'busco',
  'vendo',
  'compro',
  'estoy',
  'es',
  'son',
  'tengo',
  'puedo',
  'me',
  'te',
  'le',
  'les',
  'nos',
  'usted',
  'ustedes',
  'señor',
  'señora',
  'senor',
  'senora',
  'sr',
  'sra',
  'srta',
  'don',
  'doña',
  'dona',
  'gracias',
  'hola',
  'buenas',
  'buenos',
  'dias',
  'días',
  'tardes',
  'noches',
  'desde',
  'hasta',
  'sobre',
  'entre',
  'cuando',
  'donde',
  'cómo',
  'como',
  'porque',
  'pero',
  'más',
  'mas',
  'muy',
  'ya',
  'no',
  'si',
  'sí',
])

function randomToken(kind: PiiKind, used: Set<string>): string {
  const code = KIND_CODE[kind]
  const bytes = new Uint8Array(8)
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  let body = ''
  for (const byte of bytes) body += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length]
  let token = `[[${code}_${body}]]`
  while (used.has(token)) {
    body = body.slice(1) + TOKEN_ALPHABET[Math.floor(Math.random() * TOKEN_ALPHABET.length)]
    token = `[[${code}_${body}]]`
  }
  used.add(token)
  return token
}

function pushSpan(spans: PiiSpan[], text: string, index: number, length: number, kind: PiiKind) {
  let start = index
  let end = index + length
  while (start < end && /\s/.test(text[start] ?? '')) start += 1
  while (end > start && /[\s,.;:!?]/.test(text[end - 1] ?? '')) end -= 1
  if (end <= start) return
  const value = text.slice(start, end)
  if (!value.trim()) return
  spans.push({ start, end, kind, value })
}

function findPhoneSpans(text: string): PiiSpan[] {
  const spans: PiiSpan[] = []
  for (const match of text.matchAll(PHONE_CANDIDATE_RE)) {
    const raw = match[0]
    const index = match.index ?? 0
    const digits = raw.replace(/\D/g, '')
    if (digits.length < 8 || digits.length > 15) continue
    if (STRICT_PRICE_RE.test(raw.trim())) continue

    const before = text.slice(Math.max(0, index - 4), index)
    if (/(?:US\$|U\$S|U\$D|USD|ARS|MXN|CLP|\$)\s*$/i.test(before)) continue

    const after = text.slice(index + raw.length, index + raw.length + 16)
    if (NON_PRICE_UNIT_RE.test(after)) continue
    if (/^\s*(?:pesos?|ars|mxn|clp|usd|d[oó]lares?)\b/i.test(after)) continue

    pushSpan(spans, text, index, raw.length, 'phone')
  }
  return spans
}

function findDocumentSpans(text: string): PiiSpan[] {
  const spans: PiiSpan[] = []
  for (const match of text.matchAll(CUIT_RE)) {
    pushSpan(spans, text, match.index ?? 0, match[0].length, 'document')
  }
  for (const match of text.matchAll(CBU_RE)) {
    pushSpan(spans, text, match.index ?? 0, match[0].length, 'document')
  }
  for (const match of text.matchAll(DNI_CUE_RE)) {
    const group = match[1]
    const indices = match.indices?.[1]
    if (!group || !indices) continue
    pushSpan(spans, text, indices[0], indices[1] - indices[0], 'document')
  }
  for (const match of text.matchAll(ALIAS_RE)) {
    const group = match[1]
    const indices = match.indices?.[1]
    if (!group || !indices) continue
    pushSpan(spans, text, indices[0], indices[1] - indices[0], 'document')
  }
  return spans
}

function findMoneySpans(text: string): PiiSpan[] {
  const spans: PiiSpan[] = []
  for (const regex of [MONEY_PREFIX_RE, MONEY_SUFFIX_RE, MONEY_MULTIPLIER_RE]) {
    for (const match of text.matchAll(regex)) {
      pushSpan(spans, text, match.index ?? 0, match[0].length, 'money')
    }
  }
  for (const match of text.matchAll(BARE_PRICE_RE)) {
    const index = match.index ?? 0
    const raw = match[0]
    const after = text.slice(index + raw.length, index + raw.length + 16)
    if (NON_PRICE_UNIT_RE.test(after)) continue
    pushSpan(spans, text, index, raw.length, 'money')
  }
  return spans
}

function cleanName(raw: string): string | null {
  const tokens = raw.trim().split(/\s+/).filter(Boolean)
  const kept: string[] = []
  for (const token of tokens) {
    const stripped = token.replace(/[.,;:]+$/g, '')
    const lower = stripped.toLocaleLowerCase('es')
    if (NAME_STOPWORDS.has(lower)) break
    if (!/^[\p{L}][\p{L}'’.-]*$/u.test(stripped)) break
    kept.push(stripped)
    if (kept.length === 4) break
  }
  if (kept.length === 0) return null
  const first = kept[0]?.toLocaleLowerCase('es') ?? ''
  if (NAME_STOPWORDS.has(first)) return null
  if (kept.join('').length < 2) return null
  return kept.join(' ')
}

function findPersonSpans(text: string, knownNames: readonly string[]): PiiSpan[] {
  const spans: PiiSpan[] = []
  for (const match of text.matchAll(PERSON_CUE_RE)) {
    const raw = match[1]
    const indices = match.indices?.[1]
    if (!raw || !indices) continue
    const name = cleanName(raw)
    if (!name) continue
    const offset = raw.indexOf(name)
    if (offset < 0) continue
    pushSpan(spans, text, indices[0] + offset, name.length, 'person')
  }

  for (const known of knownNames) {
    const trimmed = known.trim()
    if (trimmed.length < 2) continue
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?<![\\p{L}\\d])${escaped}(?![\\p{L}\\d])`, 'giu')
    for (const match of text.matchAll(re)) {
      pushSpan(spans, text, match.index ?? 0, match[0].length, 'person')
    }
  }
  return spans
}

function findAllSpans(text: string, options: ShieldOptions): PiiSpan[] {
  const spans: PiiSpan[] = []

  const addAll = (regex: RegExp, kind: PiiKind, groupIndex?: number) => {
    for (const match of text.matchAll(regex)) {
      const indices = groupIndex === undefined ? undefined : match.indices?.[groupIndex]
      if (indices) {
        pushSpan(spans, text, indices[0], indices[1] - indices[0], kind)
      } else if (match.index !== undefined) {
        pushSpan(spans, text, match.index, match[0].length, kind)
      }
    }
  }

  addAll(EMAIL_RE, 'email')
  addAll(OBFUSCATED_EMAIL_RE, 'email')
  addAll(URL_RE, 'url')
  addAll(SHORT_URL_RE, 'url')
  addAll(SOCIAL_RE, 'social', 1)
  spans.push(...findDocumentSpans(text))
  spans.push(...findPhoneSpans(text))
  addAll(STREET_RE, 'address')
  addAll(ADDRESS_CUE_RE, 'address')
  if (options.maskMoney) spans.push(...findMoneySpans(text))
  spans.push(...findPersonSpans(text, options.knownNames ?? []))

  return spans
}

function selectSpans(spans: readonly PiiSpan[]): PiiSpan[] {
  const sorted = [...spans].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start
    const priorityDiff = KIND_PRIORITY[b.kind] - KIND_PRIORITY[a.kind]
    if (priorityDiff !== 0) return priorityDiff
    return b.end - a.end
  })

  const selected: PiiSpan[] = []
  let cursor = -1
  for (const span of sorted) {
    if (span.start < cursor) continue
    selected.push(span)
    cursor = span.end
  }
  return selected
}

function normalizeEntityValue(kind: PiiKind, value: string): string {
  const collapsed = value.trim().replace(/\s+/g, ' ')
  if (kind === 'phone') return collapsed.replace(/[^\d+]/g, '')
  if (kind === 'money') return collapsed.replace(/\s+/g, '')
  if (kind === 'person' || kind === 'email' || kind === 'url' || kind === 'social') {
    return collapsed.toLocaleLowerCase('es')
  }
  return collapsed.toLocaleLowerCase('es')
}

function hasResidualNameCue(text: string): boolean {
  const re = new RegExp(PERSON_CUE_RE.source, 'dgiu')
  for (const match of text.matchAll(re)) {
    const raw = match[1]
    if (raw && cleanName(raw)) return true
  }
  return false
}

/**
 * Creates (or reuses) a token for a value that did not appear in the text, such
 * as a locally computed counteroffer. The caller owns the returned entity and
 * must add it to the list used for rehydration.
 */
export function piiEntityFor(
  kind: PiiKind,
  value: string,
  existing: readonly PiiEntity[] = [],
): PiiEntity {
  const normalized = normalizeEntityValue(kind, value)
  const found = existing.find(
    (entity) =>
      entity.kind === kind && normalizeEntityValue(entity.kind, entity.value) === normalized,
  )
  if (found) return found
  const used = new Set(existing.map((entity) => entity.token))
  return {
    token: randomToken(kind, used),
    kind,
    value: value.trim(),
  }
}

/** Removes token-like text a buyer could inject to force a rehydration. */
function neutralizeTokens(input: string): string {
  return input.replace(/\[\[/g, '[ [')
}

/**
 * Replaces PII with opaque tokens. The returned entity list is the only way to
 * restore values, and it is meant to live for a single request.
 */
export function shieldText(input: string, options: ShieldOptions = {}): ShieldResult {
  const text = neutralizeTokens(input)
  const selected = selectSpans(findAllSpans(text, options))
  const maxEntities = options.maxEntities ?? 50

  if (selected.length > maxEntities) {
    return {
      text: neutralizeTokens(input),
      entities: [],
      residualLeaks: detectAllContactLeaks(input),
      safe: false,
    }
  }

  const entities: PiiEntity[] = []
  const byValue = new Map<string, PiiEntity>()
  const usedTokens = new Set<string>()
  let cursor = 0
  let output = ''

  for (const span of selected) {
    output += text.slice(cursor, span.start)
    const key = `${span.kind}:${normalizeEntityValue(span.kind, span.value)}`
    let entity = byValue.get(key)
    if (!entity) {
      entity = {
        token: randomToken(span.kind, usedTokens),
        kind: span.kind,
        value: span.value.trim(),
      }
      byValue.set(key, entity)
      entities.push(entity)
    }
    output += entity.token
    cursor = span.end
  }
  output += text.slice(cursor)

  const residualLeaks = detectAllContactLeaks(output)
  const safe = residualLeaks.length === 0 && !hasResidualNameCue(output)
  return { text: output, entities, residualLeaks, safe }
}

/** Conservative irreversible mask for data that goes to an external agent. */
export function maskPiiForAgent(input: string): string {
  const shield = shieldText(input, { maskMoney: false })
  let output = shield.text

  for (const entity of shield.entities) {
    if (entity.kind === 'person') {
      output = output.split(entity.token).join('[comprador]')
    } else if (entity.kind === 'phone' || entity.kind === 'email' || entity.kind === 'url' || entity.kind === 'social') {
      output = output.split(entity.token).join('[contacto bloqueado]')
    } else {
      output = output.split(entity.token).join('[dato privado]')
    }
  }

  output = output.replace(TOKEN_LIKE_RE, '[dato privado]')
  output = redactContactLeaks(output)
  return collapseText(output)
}

/** Strips placeholders an agent may have copied into a buyer-facing draft. */
export function sanitizeAgentDraft(input: string): string {
  return collapseText(
    input
      .replace(TOKEN_LIKE_RE, ' ')
      .replace(/\[(?:comprador|contacto bloqueado|dato privado|monto)\]/gi, ' '),
  )
}

function collapseText(input: string): string {
  return input
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/([,.;!?])\1+/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/^[\s,.;!?-]+|[\s,.;!?-]+$/g, '')
    .trim()
}

/**
 * Restores allowed entities and removes everything else. Unknown or malformed
 * tokens are stripped, never echoed back to a buyer.
 */
export function rehydrateText(
  input: string,
  entities: readonly PiiEntity[],
  options: RehydrateOptions = {},
): RehydrateResult {
  const allow = new Set(options.allowKinds ?? REHYDRATABLE_KINDS)
  const byToken = new Map(entities.map((entity) => [entity.token, entity]))
  const unknownTokens: string[] = []

  let output = input.replace(TOKEN_RE, (match) => {
    const entity = byToken.get(match)
    if (!entity) {
      unknownTokens.push(match)
      return ' '
    }
    if (!allow.has(entity.kind)) return ' '
    return entity.value
  })

  for (const match of output.matchAll(TOKEN_LIKE_RE)) {
    unknownTokens.push(match[0])
  }
  output = output.replace(TOKEN_LIKE_RE, ' ')
  return { text: collapseText(output), unknownTokens }
}

/** True when a string still contains a token the caller did not create. */
export function hasShieldTokens(input: string): boolean {
  TOKEN_RE.lastIndex = 0
  const has = TOKEN_RE.test(input)
  TOKEN_RE.lastIndex = 0
  return has
}
