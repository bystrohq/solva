/**
 * Dynamic Mercado Libre item attribute builder.
 *
 * Maps local RoomItem metadata + category attribute schemas from
 * `GET /categories/{id}/attributes` into valid ML `POST /items` attributes.
 *
 * Key ML constraints enforced here:
 * - `ITEM_CONDITION` uses ML value IDs (`2230581` Usado / `2230284` Nuevo).
 * - `GTIN` must NEVER receive `"No aplica"` (ML rejects non-numeric check digits with 400);
 *   when required without a valid numeric barcode (`^\d{8,14}$`), omit `GTIN` and emit
 *   `EMPTY_GTIN_REASON` (`17055160` — "El producto no tiene código registrado").
 * - `read_only` and `hidden` attributes are skipped.
 */
import type { RoomItem } from '@vendetodo/shared'
import type { MlCategoryAttribute } from './client.js'

export interface MlItemAttributePayload {
  id: string
  value_id?: string
  value_name?: string
}

const VALID_GTIN_RE = /^\d{8,14}$/
const NEUTRAL_LIST_OPTIONS = [
  'no aplica',
  'otro',
  'otra',
  'sin especificar',
  'n/a',
] as const

const DEFAULT_USED_CONDITION = { value_id: '2230581', value_name: 'Usado' } as const
const DEFAULT_NEW_CONDITION = { value_id: '2230284', value_name: 'Nuevo' } as const
const DEFAULT_EMPTY_GTIN_REASON = {
  value_id: '17055160',
  value_name: 'El producto no tiene código registrado',
} as const
const DEFAULT_BOOLEAN_NO_ID = '242084'

export function buildItemAttributes(
  item: Pick<RoomItem, 'name' | 'description' | 'brand' | 'model' | 'condition'>,
  categoryAttributes: MlCategoryAttribute[],
  inputAttributes?: Array<{ id: string; value_name?: string; value_id?: string }>,
): MlItemAttributePayload[] {
  const merged = new Map<string, MlItemAttributePayload>()

  for (const attr of inputAttributes ?? []) {
    const id = attr.id.trim()
    const valueId = attr.value_id?.trim()
    const valueName = attr.value_name?.trim()
    if (!id || (!valueId && !valueName)) continue

    // Never allow non-numeric GTIN values (e.g. "No aplica") to pass through.
    if (id === 'GTIN') {
      if (!valueName || !VALID_GTIN_RE.test(valueName)) {
        continue
      }
      merged.set('GTIN', { id: 'GTIN', value_name: valueName })
      continue
    }

    merged.set(id, {
      id,
      ...(valueId ? { value_id: valueId } : {}),
      ...(valueName ? { value_name: valueName } : {}),
    })
  }

  const normalizedItemText = normalizeText(
    [item.name, item.description ?? '', item.brand ?? '', item.model ?? ''].join(' '),
  )

  for (const catAttr of categoryAttributes) {
    if (catAttr.tags?.read_only === true || catAttr.tags?.hidden === true) {
      continue
    }

    const isRequired =
      catAttr.tags?.required === true || catAttr.tags?.catalog_required === true
    if (!isRequired || merged.has(catAttr.id)) continue

    if (catAttr.id === 'ITEM_CONDITION') {
      merged.set('ITEM_CONDITION', buildItemConditionAttribute(item.condition, catAttr))
      continue
    }

    if (catAttr.id === 'GTIN') {
      if (!merged.has('EMPTY_GTIN_REASON')) {
        merged.set('EMPTY_GTIN_REASON', buildEmptyGtinReasonAttribute(categoryAttributes))
      }
      continue
    }

    if (catAttr.id === 'EMPTY_GTIN_REASON') {
      if (!merged.has('GTIN')) {
        merged.set('EMPTY_GTIN_REASON', buildEmptyGtinReasonAttribute(categoryAttributes))
      }
      continue
    }

    if (catAttr.id === 'BRAND') {
      merged.set('BRAND', {
        id: 'BRAND',
        value_name: truncateValue(item.brand?.trim() || 'Genérica', catAttr.value_max_length),
      })
      continue
    }

    if (catAttr.id === 'MODEL') {
      const rawModel = item.model?.trim() || item.name
      merged.set('MODEL', {
        id: 'MODEL',
        value_name: truncateValue(rawModel, catAttr.value_max_length ?? 60),
      })
      continue
    }

    const built = buildTypedAttributeValue(catAttr, normalizedItemText)
    if (built) {
      merged.set(catAttr.id, built)
    }
  }

  if (!merged.has('ITEM_CONDITION')) {
    const condAttr = categoryAttributes.find((a) => a.id === 'ITEM_CONDITION')
    merged.set('ITEM_CONDITION', buildItemConditionAttribute(item.condition, condAttr))
  }

  if (!merged.has('BRAND') && item.brand?.trim()) {
    const brandAttr = categoryAttributes.find((a) => a.id === 'BRAND')
    if (!(brandAttr?.tags?.read_only === true || brandAttr?.tags?.hidden === true)) {
      merged.set('BRAND', {
        id: 'BRAND',
        value_name: truncateValue(item.brand.trim(), brandAttr?.value_max_length),
      })
    }
  }

  if (!merged.has('MODEL') && item.model?.trim()) {
    const modelAttr = categoryAttributes.find((a) => a.id === 'MODEL')
    if (!(modelAttr?.tags?.read_only === true || modelAttr?.tags?.hidden === true)) {
      merged.set('MODEL', {
        id: 'MODEL',
        value_name: truncateValue(item.model.trim(), modelAttr?.value_max_length ?? 60),
      })
    }
  }

  return Array.from(merged.values())
}

function buildItemConditionAttribute(
  condition: RoomItem['condition'],
  catAttr?: MlCategoryAttribute,
): MlItemAttributePayload {
  const target = condition === 'new' ? DEFAULT_NEW_CONDITION : DEFAULT_USED_CONDITION
  if (catAttr?.values && catAttr.values.length > 0) {
    const byId = catAttr.values.find((v) => v.id === target.value_id)
    if (byId) {
      return { id: 'ITEM_CONDITION', value_id: byId.id, value_name: byId.name }
    }
    const targetNorm = normalizeText(target.value_name)
    const byName = catAttr.values.find((v) => normalizeText(v.name) === targetNorm)
    if (byName) {
      return { id: 'ITEM_CONDITION', value_id: byName.id, value_name: byName.name }
    }
  }
  return {
    id: 'ITEM_CONDITION',
    value_id: target.value_id,
    value_name: target.value_name,
  }
}

function buildEmptyGtinReasonAttribute(
  categoryAttributes: MlCategoryAttribute[],
): MlItemAttributePayload {
  const emptyGtinAttr = categoryAttributes.find((a) => a.id === 'EMPTY_GTIN_REASON')
  if (emptyGtinAttr?.values && emptyGtinAttr.values.length > 0) {
    const byId = emptyGtinAttr.values.find((v) => v.id === DEFAULT_EMPTY_GTIN_REASON.value_id)
    if (byId) {
      return { id: 'EMPTY_GTIN_REASON', value_id: byId.id, value_name: byId.name }
    }
    const byText = emptyGtinAttr.values.find((v) => {
      const norm = normalizeText(v.name)
      return norm.includes('no tiene codigo') || norm.includes('sin codigo')
    })
    if (byText) {
      return { id: 'EMPTY_GTIN_REASON', value_id: byText.id, value_name: byText.name }
    }
    const first = emptyGtinAttr.values[0]!
    return { id: 'EMPTY_GTIN_REASON', value_id: first.id, value_name: first.name }
  }
  return {
    id: 'EMPTY_GTIN_REASON',
    value_id: DEFAULT_EMPTY_GTIN_REASON.value_id,
    value_name: DEFAULT_EMPTY_GTIN_REASON.value_name,
  }
}

function buildTypedAttributeValue(
  catAttr: MlCategoryAttribute,
  normalizedItemText: string,
): MlItemAttributePayload {
  const valueType = catAttr.value_type?.toLowerCase()

  if (valueType === 'boolean') {
    const noMatch = catAttr.values?.find(
      (v) => normalizeText(v.name) === 'no' || v.id === DEFAULT_BOOLEAN_NO_ID,
    )
    return {
      id: catAttr.id,
      value_id: noMatch?.id ?? DEFAULT_BOOLEAN_NO_ID,
      value_name: noMatch?.name ?? 'No',
    }
  }

  if (valueType === 'number') {
    return {
      id: catAttr.id,
      value_name: '1',
    }
  }

  if (valueType === 'number_unit') {
    const extracted = extractNumberWithUnit(catAttr, normalizedItemText)
    if (extracted) {
      return { id: catAttr.id, value_name: extracted }
    }
    const fallbackUnit =
      catAttr.default_unit?.trim() || catAttr.allowed_units?.[0]?.name?.trim() || 'cm'
    return {
      id: catAttr.id,
      value_name: `1 ${fallbackUnit}`,
    }
  }

  const isListLike =
    valueType === 'list' ||
    ((!valueType || valueType === 'string') && (catAttr.values?.length ?? 0) > 0)
  if (isListLike && catAttr.values && catAttr.values.length > 0) {
    const matched = matchListValue(catAttr.values, normalizedItemText)
    return {
      id: catAttr.id,
      value_id: matched.id,
      value_name: matched.name,
    }
  }

  return {
    id: catAttr.id,
    value_name: truncateValue('No aplica', catAttr.value_max_length),
  }
}

function matchListValue(
  values: NonNullable<MlCategoryAttribute['values']>,
  normalizedItemText: string,
): NonNullable<MlCategoryAttribute['values']>[number] {
  // 1. Prefer longest value whose normalized name appears as a token in item text.
  let bestMatch: NonNullable<MlCategoryAttribute['values']>[number] | undefined
  let bestLength = 0

  for (const candidate of values) {
    const norm = normalizeText(candidate.name).trim()
    if (!norm) continue
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(norm)}(?:$|[^a-z0-9])`)
    if (pattern.test(normalizedItemText) && norm.length > bestLength) {
      bestMatch = candidate
      bestLength = norm.length
    }
  }
  if (bestMatch) return bestMatch

  // 2. Fall back to a neutral option in priority order.
  for (const neutral of NEUTRAL_LIST_OPTIONS) {
    const found = values.find((v) => normalizeText(v.name).trim() === neutral)
    if (found) return found
  }

  // 3. Final fallback: first allowed value.
  return values[0]!
}

function extractNumberWithUnit(
  catAttr: MlCategoryAttribute,
  normalizedItemText: string,
): string | undefined {
  const unitNames: string[] = []
  const seen = new Set<string>()

  const pushUnit = (raw?: string) => {
    const trimmed = raw?.trim()
    if (!trimmed) return
    const key = normalizeText(trimmed)
    if (!key || seen.has(key)) return
    seen.add(key)
    unitNames.push(trimmed)
  }

  for (const unit of catAttr.allowed_units ?? []) {
    pushUnit(unit.name)
  }
  pushUnit(catAttr.default_unit)

  // Match longer units first (e.g. "cm" before "m", "kg" before "g").
  unitNames.sort((a, b) => b.length - a.length)

  for (const unitName of unitNames) {
    const normUnit = normalizeText(unitName)
    const needsRightWordBoundary = /[a-z0-9]$/.test(normUnit)
    const suffix = needsRightWordBoundary ? '(?:$|[^a-z0-9])' : ''
    const regex = new RegExp(
      `(?:^|[^0-9.,])(\\d+(?:[.,]\\d+)?)\\s*${escapeRegex(normUnit)}${suffix}`,
    )
    const match = regex.exec(normalizedItemText)
    if (match?.[1]) {
      const normalizedNumber = match[1].replace(',', '.')
      return `${normalizedNumber} ${unitName}`
    }
  }

  return undefined
}

function truncateValue(value: string, maxLength?: number): string {
  if (typeof maxLength === 'number' && Number.isFinite(maxLength) && maxLength > 0) {
    return value.slice(0, Math.floor(maxLength)).trimEnd() || value.slice(0, Math.floor(maxLength))
  }
  return value
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}
