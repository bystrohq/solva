/**
 * Mercado Libre item publisher, linker and delister.
 *
 * Handles:
 * - Used-item category fallback resolution (MLA/MLM/MLC).
 * - Local crop optimization with `sharp` (JPEG, <= 1200px, quality 82) + cached ML picture IDs.
 * - Required category attributes discovery and defaulting (`BRAND`, `MODEL`, `ITEM_CONDITION`).
 * - `POST /items` + best-effort `POST /items/{id}/description`.
 * - Linking existing ML publications (`linkMlItem`) and pausing/closing (`delistItem`).
 */
import sharp from 'sharp'
import {
  MlItemIdSchema,
  PUBLISHABLE_STATUSES,
  currencyForSite,
} from '@solva/shared'
import type { CountrySite, ItemStatus, RoomItem } from '@solva/shared'
import type {
  DelistItemRequest,
  LinkMlRequest,
  PublishItemRequest,
} from '../contracts.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import type { MlApiClient, MlCategoryAttribute } from './client.js'
import { MlHttpError, isMlHttpError } from './errors.js'
import type { MlOAuth } from './oauth.js'

export type ResolveLocalImage = (imageUrl: string) => Promise<Buffer | null> | Buffer | null

export interface MlPublisherDeps {
  store: ServerStore
  oauth: MlOAuth
  client: MlApiClient
  defaultSiteId: CountrySite
  resolveLocalImage?: ResolveLocalImage
}

interface CategoryRule {
  keywords: readonly string[]
  ids: Record<CountrySite, string>
}

const USED_CATEGORY_RULES: readonly CategoryRule[] = [
  {
    keywords: ['monitor', 'pantalla', 'display'],
    ids: { MLA: 'MLA14407', MLM: 'MLM14407', MLC: 'MLC14407' },
  },
  {
    keywords: ['console', 'consola', 'playstation', 'ps4', 'ps5', 'xbox', 'nintendo', 'switch'],
    ids: { MLA: 'MLA438566', MLM: 'MLM438566', MLC: 'MLC438566' },
  },
  {
    keywords: ['chair', 'silla', 'sillon', 'sofa', 'butaca', 'poltrona'],
    ids: { MLA: 'MLA436380', MLM: 'MLM436380', MLC: 'MLC436380' },
  },
  {
    keywords: ['bike', 'bicicleta', 'bici', 'mountain bike', 'rodado'],
    ids: { MLA: 'MLA6143', MLM: 'MLM6143', MLC: 'MLC6143' },
  },
  {
    keywords: ['headphones', 'auricular', 'auriculares', 'audifono', 'audifonos', 'airpods', 'headset'],
    ids: { MLA: 'MLA3697', MLM: 'MLM3697', MLC: 'MLC3697' },
  },
  {
    keywords: ['coffee maker', 'cafetera', 'espresso', 'nespresso', 'dolce gusto'],
    ids: { MLA: 'MLA4340', MLM: 'MLM4340', MLC: 'MLC4340' },
  },
]

const FALLBACK_CATEGORY_IDS: Record<CountrySite, string> = {
  MLA: 'MLA3530',
  MLM: 'MLM3530',
  MLC: 'MLC3530',
}

export function resolveUsedCategoryId(
  item: Pick<RoomItem, 'name' | 'description'>,
  siteId: CountrySite,
): string {
  const haystack = normalizeText(`${item.name} ${item.description ?? ''}`)
  for (const rule of USED_CATEGORY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.ids[siteId]
    }
  }
  return FALLBACK_CATEGORY_IDS[siteId]
}

export function sanitizeMlTitle(raw: string): string {
  const cleaned = raw
    // Remove currency + numeric price tokens (e.g. "$320.000", "ARS 50000", "USD 120")
    .replace(/\b(?:ars|usd|mxn|clp|u\$s|us\$)\s*\d[\d.,]*/gi, ' ')
    .replace(/\$\s*\d[\d.,]*/g, ' ')
    // Remove forbidden shipping/promo claims in ML titles
    .replace(/\benv[ií]os?\s+gratis\b/gi, ' ')
    .replace(/\benv[ií]o\s+sin\s+cargo\b/gi, ' ')
    .replace(/\bcuotas?\s+sin\s+inter[eé]s\b/gi, ' ')
    .replace(/\bprecio\s+especial\b/gi, ' ')
    .replace(/\b(?:oferta|promoci[oó]n|descuento|regalo)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const finalTitle = cleaned || raw.trim() || 'Artículo usado'
  return finalTitle.length <= 60 ? finalTitle : finalTitle.slice(0, 60).trimEnd()
}

export class MlPublisher {
  private readonly store: ServerStore
  private readonly oauth: MlOAuth
  private readonly client: MlApiClient
  private readonly defaultSiteId: CountrySite
  private readonly resolveLocalImage?: ResolveLocalImage

  constructor(deps: MlPublisherDeps) {
    this.store = deps.store
    this.oauth = deps.oauth
    this.client = deps.client
    this.defaultSiteId = deps.defaultSiteId
    if (deps.resolveLocalImage) {
      this.resolveLocalImage = deps.resolveLocalImage
    }
  }

  async publishItem(itemId: string, input: PublishItemRequest): Promise<RoomItem> {
    const item = this.store.findItem(itemId)
    if (!item) {
      throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }

    if (!PUBLISHABLE_STATUSES.includes(item.status)) {
      throw new MlHttpError(
        409,
        'invalid_status',
        `El ítem ${itemId} está en estado "${item.status}" y no puede publicarse.`,
        { details: { status: item.status, publishable: PUBLISHABLE_STATUSES } },
      )
    }

    const price = input.price ?? item.price
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      throw new MlHttpError(
        400,
        'invalid_price',
        'El precio de publicación debe ser un número mayor a 0.',
      )
    }

    const publishing = this.store.updateItem(itemId, { status: 'publishing', price })
    if (publishing) {
      publish('item:updated', { item: publishing })
    }

    try {
      const siteId = this.getActiveSiteId()
      const categoryId = input.categoryId?.trim() || resolveUsedCategoryId(item, siteId)

      const pictures = await this.preparePictures(item, input.pictures)
      const categoryAttributes = await this.client.getCategoryAttributes(categoryId)
      const attributes = buildItemAttributes(item, categoryAttributes, input.attributes)

      const payload: Record<string, unknown> = {
        title: sanitizeMlTitle(item.name),
        category_id: categoryId,
        price,
        currency_id: currencyForSite(siteId),
        available_quantity: item.quantity,
        buying_mode: 'buy_it_now',
        condition: item.condition === 'new' ? 'new' : 'used',
        listing_type_id: input.listingTypeId ?? 'gold_special',
        pictures,
        attributes,
      }

      const created = await this.client.createItem(payload)
      if (!created?.id) {
        throw new MlHttpError(
          502,
          'ml_publish_failed',
          'Mercado Libre no devolvió el ID de la publicación creada.',
        )
      }

      const description = (input.description ?? item.description)?.trim()
      if (description) {
        await this.client.setItemDescription(created.id, description).catch(() => {
          // Best-effort: publication is already live on ML.
        })
      }

      const published = this.store.updateItem(itemId, {
        status: 'published',
        mlItemId: created.id,
        price,
        ...(description ? { description } : {}),
      })
      if (!published) {
        throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
      }

      publish('item:updated', { item: published })
      return published
    } catch (err) {
      if (!(isMlHttpError(err) && err.status === 409)) {
        const failed = this.store.updateItem(itemId, { status: 'error' })
        if (failed) {
          publish('item:updated', { item: failed })
        }
      }

      if (isMlHttpError(err)) throw err
      throw new MlHttpError(
        502,
        'ml_publish_failed',
        err instanceof Error ? err.message : 'Error al publicar en Mercado Libre.',
        { cause: err },
      )
    }
  }

  async linkMlItem(itemId: string, input: LinkMlRequest): Promise<RoomItem> {
    const item = this.store.findItem(itemId)
    if (!item) {
      throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }

    const parsedId = MlItemIdSchema.safeParse(input.mlItemId)
    if (!parsedId.success) {
      throw new MlHttpError(
        400,
        'invalid_ml_item_id',
        'El ID de publicación de Mercado Libre debe tener formato MLA1234567890.',
      )
    }

    const mlItemId = parsedId.data
    let remotePrice: number | undefined

    if (this.oauth.isConnected()) {
      try {
        const remote = await this.client.getItem(mlItemId)
        if (typeof remote.price === 'number' && Number.isFinite(remote.price) && remote.price > 0) {
          remotePrice = remote.price
        }
      } catch {
        // Gracefully ignore network/auth failures in demo or offline linking.
      }
    }

    const updated = this.store.updateItem(itemId, {
      mlItemId,
      status: 'published',
      ...(item.price === undefined && remotePrice !== undefined ? { price: remotePrice } : {}),
    })
    if (!updated) {
      throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }

    publish('item:updated', { item: updated })
    return updated
  }

  async delistItem(itemId: string, input: DelistItemRequest): Promise<RoomItem> {
    const item = this.store.findItem(itemId)
    if (!item) {
      throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }

    const mlStatus: 'paused' | 'closed' = input.reason === 'pause' ? 'paused' : 'closed'
    const localStatus: ItemStatus =
      input.reason === 'pause' ? 'paused' : input.reason === 'sold' ? 'sold' : 'delisted'

    if (item.mlItemId && this.oauth.isConnected()) {
      await this.client.updateItem(item.mlItemId, { status: mlStatus })
    }

    const updated = this.store.updateItem(itemId, { status: localStatus })
    if (!updated) {
      throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
    }

    publish('item:updated', { item: updated })

    if (input.reason === 'sold') {
      const siteId = this.getActiveSiteId()
      const currency = currencyForSite(siteId)
      const latestEval = this.store.getLatestEvaluation(itemId)

      publish('item:sold', {
        itemId: updated.id,
        ...(updated.mlItemId ? { mlItemId: updated.mlItemId } : {}),
        price: updated.price ?? 0,
        currency,
        soldAt: updated.updatedAt,
        ...(latestEval
          ? {
              totalFees: latestEval.net.totalFees,
              netPerUnit: latestEval.net.netPerUnit,
            }
          : {}),
      })
    }

    return updated
  }

  private getActiveSiteId(): CountrySite {
    return this.store.getMlConnection()?.siteId ?? this.defaultSiteId
  }

  private async preparePictures(
    item: RoomItem,
    inputPictures?: string[],
  ): Promise<Array<{ id: string } | { source: string }>> {
    const result: Array<{ id: string } | { source: string }> = []

    const cachedIds = this.store.getItemMlPictureIds(item.id)
    if (cachedIds.length > 0) {
      for (const id of cachedIds) {
        result.push({ id })
      }
    } else if (item.imageUrl && this.resolveLocalImage) {
      const rawBuffer = await this.resolveLocalImage(item.imageUrl)
      if (rawBuffer && rawBuffer.length > 0) {
        const optimized = await optimizeImageForMl(rawBuffer)
        const uploaded = await this.client.uploadPicture(
          optimized,
          `${item.id}.jpg`,
          'image/jpeg',
        )
        this.store.setItemMlPictureIds(item.id, [uploaded.id])
        result.push({ id: uploaded.id })
      }
    }

    if (inputPictures && inputPictures.length > 0) {
      for (const pic of inputPictures) {
        const trimmed = pic.trim()
        if (/^https?:\/\//i.test(trimmed)) {
          result.push({ source: trimmed })
        }
      }
    } else if (result.length === 0 && item.imageUrl && /^https?:\/\//i.test(item.imageUrl)) {
      result.push({ source: item.imageUrl })
    }

    return result
  }
}

async function optimizeImageForMl(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .resize({
      width: 1200,
      height: 1200,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality: 82 })
    .toBuffer()
}

function buildItemAttributes(
  item: RoomItem,
  categoryAttributes: MlCategoryAttribute[],
  inputAttributes?: Array<{ id: string; value_name?: string; value_id?: string }>,
): Array<{ id: string; value_name: string }> {
  const merged = new Map<string, string>()

  for (const attr of inputAttributes ?? []) {
    if (attr.id.trim() && attr.value_name?.trim()) {
      merged.set(attr.id.trim(), attr.value_name.trim())
    }
  }

  const defaults: Record<string, string> = {
    BRAND: item.brand?.trim() || 'Genérica',
    MODEL: item.model?.trim() || item.name.slice(0, 40),
    ITEM_CONDITION: item.condition === 'new' ? 'Nuevo' : 'Usado',
  }

  for (const catAttr of categoryAttributes) {
    const isRequired =
      catAttr.tags?.required === true || catAttr.tags?.catalog_required === true
    if (!isRequired || merged.has(catAttr.id)) continue

    const knownDefault = defaults[catAttr.id]
    if (knownDefault) {
      merged.set(catAttr.id, knownDefault)
      continue
    }

    const firstAllowed = catAttr.values?.[0]?.name
    if (firstAllowed) {
      merged.set(catAttr.id, firstAllowed)
    } else {
      merged.set(catAttr.id, 'No aplica')
    }
  }

  // Always include ITEM_CONDITION and known brand/model when not already specified.
  if (!merged.has('ITEM_CONDITION')) {
    merged.set('ITEM_CONDITION', defaults.ITEM_CONDITION!)
  }
  if (!merged.has('BRAND') && item.brand?.trim()) {
    merged.set('BRAND', item.brand.trim())
  }
  if (!merged.has('MODEL') && item.model?.trim()) {
    merged.set('MODEL', item.model.trim())
  }

  return Array.from(merged.entries()).map(([id, value_name]) => ({ id, value_name }))
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}
