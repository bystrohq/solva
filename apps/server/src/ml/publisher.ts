/**
 * Mercado Libre item publisher, linker and delister.
 *
 * Handles:
 * - Used-item category resolution (dynamic resolver + static fallback for MLA/MLM/MLC).
 * - Local crop optimization with `sharp` (JPEG, <= 1200px, <= 1 MB) + cached ML picture IDs.
 * - Strict public URL validation so localhost/private crop URLs are never sent as `{ source }`.
 * - Dynamic category attributes (`buildItemAttributes`) with `ITEM_CONDITION` & `EMPTY_GTIN_REASON`.
 * - Live fee quote integration (`listing_prices` + `shipping_preferences`) and evaluation persistence.
 * - Publish idempotency (reactivate existing `mlItemId`, recover via `seller_custom_field`/SKU).
 * - `POST /items` + best-effort `POST /items/{id}/description` + `mlPermalink` persistence.
 * - Linking existing ML publications (`linkMlItem`) and idempotent pausing/closing (`delistItem`).
 */
import sharp from 'sharp'
import {
  MlItemIdSchema,
  PUBLISHABLE_STATUSES,
  computeNetBreakdown,
  currencyForSite,
  roundPrice,
} from '@solva/shared'
import type {
  CountrySite,
  EvaluationResult,
  ItemSize,
  ItemStatus,
  RoomItem,
} from '@solva/shared'
import type {
  DelistItemRequest,
  LinkMlRequest,
  MlCategoryResolverFn,
  MlFeeQuote,
  MlFeeQuoteProvider,
  PublishItemRequest,
} from '../contracts.js'
import { publish } from '../lib/bus.js'
import type { ServerStore } from '../store.js'
import { buildItemAttributes } from './attributes.js'
import { resolveUsedCategoryId } from './categories.js'
import type { MlApiClient, MlItemResponse } from './client.js'
import { MlHttpError, isMlHttpError } from './errors.js'
import type { MlOAuth } from './oauth.js'

export const MAX_ML_PICTURE_BYTES = 1_000_000
export const MAX_ML_PICTURE_DIMENSION = 1200

export type ResolveLocalImage = (imageUrl: string) => Promise<Buffer | null> | Buffer | null

export interface MlPublisherDeps {
  store: ServerStore
  oauth: MlOAuth
  client: MlApiClient
  defaultSiteId: CountrySite
  resolveLocalImage?: ResolveLocalImage
  resolveCategoryId?: MlCategoryResolverFn
  getRealFeeQuote?: MlFeeQuoteProvider
  /** Demo-only: public-host upload used when ML blocks the pictures endpoint. */
  uploadPublicImage?: (buffer: Buffer) => Promise<string | null>
}

export { resolveUsedCategoryId } from './categories.js'

export function sanitizeMlTitle(raw: string, maxLength = 60): string {
  const effectiveMax = Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : 60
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
  return finalTitle.length <= effectiveMax
    ? finalTitle
    : finalTitle.slice(0, effectiveMax).trimEnd()
}

export function isPublicHttpUrl(
  rawUrl: string,
  options: { allowCropPath?: boolean } = {},
): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return false
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false
  }

  // Our own `/api/crops/` path is only acceptable when the caller explicitly trusts the
  // configured public base URL (e.g. an HTTPS tunnel used during a demo).
  const pathnameLower = parsed.pathname.toLowerCase()
  if (!options.allowCropPath && pathnameLower.includes('/api/crops/')) {
    return false
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!rawHost) return false

  if (
    rawHost === 'localhost' ||
    rawHost.endsWith('.localhost') ||
    rawHost.endsWith('.local') ||
    rawHost === '0.0.0.0' ||
    rawHost === '::1' ||
    rawHost === '::' ||
    rawHost === '0:0:0:0:0:0:0:1' ||
    rawHost.startsWith('fe80:') ||
    rawHost.startsWith('fc') ||
    rawHost.startsWith('fd') ||
    rawHost.startsWith('::ffff:')
  ) {
    return false
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(rawHost)
  if (ipv4Match) {
    const a = Number(ipv4Match[1])
    const b = Number(ipv4Match[2])
    const c = Number(ipv4Match[3])
    const d = Number(ipv4Match[4])
    if (a > 255 || b > 255 || c > 255 || d > 255) return false
    if (a === 0 || a === 10 || a === 127) return false
    if (a === 192 && b === 168) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 169 && b === 254) return false
  }

  return true
}

export async function optimizeImageForMl(
  input: Buffer,
  maxBytes = MAX_ML_PICTURE_BYTES,
): Promise<Buffer> {
  const passes: Array<{ maxDim: number; qualities: readonly number[] }> = [
    { maxDim: MAX_ML_PICTURE_DIMENSION, qualities: [82, 72, 62, 52, 42] },
    { maxDim: 1000, qualities: [65, 50, 40] },
    { maxDim: 800, qualities: [65, 50, 40] },
    { maxDim: 600, qualities: [65, 50, 40] },
  ]

  let lastBuffer: Buffer | undefined

  for (const { maxDim, qualities } of passes) {
    for (const quality of qualities) {
      const candidate = await sharp(input)
        .rotate()
        .resize({
          width: maxDim,
          height: maxDim,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer()

      lastBuffer = candidate
      if (candidate.byteLength <= maxBytes) {
        return candidate
      }
    }
  }

  // Last-resort shrink for extreme noise images or very tight custom maxBytes limits.
  let fallbackDim = 480
  while (lastBuffer && lastBuffer.byteLength > maxBytes && fallbackDim >= 120) {
    lastBuffer = await sharp(input)
      .rotate()
      .resize({
        width: fallbackDim,
        height: fallbackDim,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 35, mozjpeg: true })
      .toBuffer()
    if (lastBuffer.byteLength <= maxBytes) {
      return lastBuffer
    }
    fallbackDim = Math.floor(fallbackDim * 0.7)
  }

  return lastBuffer!
}

export class MlPublisher {
  private readonly store: ServerStore
  private readonly oauth: MlOAuth
  private readonly client: MlApiClient
  private readonly defaultSiteId: CountrySite
  private readonly resolveLocalImage?: ResolveLocalImage
  private readonly resolveCategoryId?: MlCategoryResolverFn
  private readonly getRealFeeQuote?: MlFeeQuoteProvider
  private readonly uploadPublicImage?: (buffer: Buffer) => Promise<string | null>

  constructor(deps: MlPublisherDeps) {
    this.store = deps.store
    this.oauth = deps.oauth
    this.client = deps.client
    this.defaultSiteId = deps.defaultSiteId
    if (deps.resolveLocalImage) {
      this.resolveLocalImage = deps.resolveLocalImage
    }
    if (deps.resolveCategoryId) {
      this.resolveCategoryId = deps.resolveCategoryId
    }
    if (deps.getRealFeeQuote) {
      this.getRealFeeQuote = deps.getRealFeeQuote
    }
    if (deps.uploadPublicImage) {
      this.uploadPublicImage = deps.uploadPublicImage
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

    const priorStatus = item.status
    const sku = item.id.slice(0, 60)

    const publishing = this.store.updateItem(itemId, { status: 'publishing', price })
    if (publishing) {
      publish('item:updated', { item: publishing })
    }

    try {
      // Idempotency Case A: item already has an mlItemId -> inspect & reactivate/update if not closed.
      if (item.mlItemId) {
        let remote: MlItemResponse | undefined
        try {
          remote = await this.client.getItem(item.mlItemId)
        } catch (getErr) {
          if (!(isMlHttpError(getErr) && getErr.status === 404)) {
            throw getErr
          }
        }

        if (remote && (remote.status === 'paused' || remote.status === 'active')) {
          const patch: Record<string, unknown> =
            remote.status === 'paused'
              ? { status: 'active', price, available_quantity: item.quantity }
              : { price, available_quantity: item.quantity }

          const updatedRemote = await this.client.updateItem(item.mlItemId, patch)
          const permalink =
            extractPermalink(updatedRemote.permalink) ??
            extractPermalink(remote.permalink) ??
            item.mlPermalink

          const reactivated = this.store.updateItem(itemId, {
            status: 'published',
            price,
            ...(permalink ? { mlPermalink: permalink } : {}),
          })
          if (!reactivated) {
            throw new MlHttpError(404, 'not_found', `No existe el ítem ${itemId}.`)
          }

          publish('item:updated', { item: reactivated })
          return reactivated
        }
      }

      // Idempotency Case B (pre-check): retrying from 'error' without mlItemId -> adopt existing SKU item if found.
      if (!item.mlItemId && priorStatus === 'error') {
        const recovered = await this.tryRecoverExistingBySku(sku, item, price)
        if (recovered) {
          return recovered
        }
      }

      const siteId = this.getActiveSiteId()
      const resolvedCategory = this.resolveCategoryId
        ? await this.resolveCategoryId(item, siteId, input.categoryId)
        : {
            categoryId: input.categoryId?.trim() || resolveUsedCategoryId(item, siteId),
            source: input.categoryId?.trim() ? ('explicit' as const) : ('static-rule' as const),
          }
      const categoryId = resolvedCategory.categoryId
      const maxTitleLength = resolvedCategory.detail?.settings?.max_title_length ?? 60

      let feeQuote: MlFeeQuote | undefined
      if (this.getRealFeeQuote) {
        try {
          feeQuote = await this.getRealFeeQuote({
            siteId,
            price,
            categoryId,
            item,
            condition: item.condition,
            ...(input.listingTypeId ? { listingTypeId: input.listingTypeId } : {}),
            ...(input.size ? { size: input.size } : {}),
            ...(input.freeShipping !== undefined ? { freeShipping: input.freeShipping } : {}),
          })
        } catch {
          // Non-fatal: fall back to requested or default listing type if live fee quote fails.
        }
      }

      if (feeQuote?.source === 'ml-live') {
        this.persistRealFeeEvaluation(itemId, siteId, price, feeQuote, input.size)
      }

      const pictures = await this.preparePictures(item, input.pictures)
      const categoryAttributes = await this.client.getCategoryAttributes(categoryId)
      const attributes = buildItemAttributes(item, categoryAttributes, input.attributes)

      const payload: Record<string, unknown> = {
        title: sanitizeMlTitle(item.name, maxTitleLength),
        // ML 2026 requires `family_name` for every new item (User Products model).
        family_name: sanitizeMlTitle(item.name, maxTitleLength),
        category_id: categoryId,
        price,
        currency_id: currencyForSite(siteId),
        available_quantity: item.quantity,
        buying_mode: 'buy_it_now',
        condition: item.condition === 'new' ? 'new' : 'used',
        listing_type_id: feeQuote?.listingTypeId ?? input.listingTypeId ?? 'gold_special',
        seller_custom_field: sku,
        pictures,
        attributes,
        ...(feeQuote
          ? {
              shipping: {
                mode: feeQuote.shippingMode,
                local_pick_up: feeQuote.localPickUp,
                free_shipping: feeQuote.freeShipping,
              },
            }
          : {}),
      }

      let created: MlItemResponse
      try {
        created = await this.client.createItem(payload)
      } catch (createErr) {
        // User Products sellers (tag `user_product_seller`) get `title` rejected: the
        // family name defines the title. Retry once without it instead of failing.
        if (isTitleRejectedError(createErr)) {
          const { title: _title, ...payloadWithoutTitle } = payload
          created = await this.client.createItem(payloadWithoutTitle)
        } else if (
          // Idempotency Case B (timeout / 5xx recovery): check if ML already created the item with our SKU.
          isMlHttpError(createErr) &&
          (createErr.code === 'ml_network_error' || createErr.code === 'ml_upstream_error')
        ) {
          const recovered = await this.tryRecoverExistingBySku(sku, item, price)
          if (recovered) {
            return recovered
          }
          throw createErr
        } else {
          throw createErr
        }
      }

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

      const permalink = extractPermalink(created.permalink)
      const published = this.store.updateItem(itemId, {
        status: 'published',
        mlItemId: created.id,
        price,
        ...(permalink
          ? { mlPermalink: permalink }
          : created.id !== item.mlItemId
            ? { mlPermalink: undefined }
            : {}),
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
    let remotePermalink: string | undefined

    if (this.oauth.isConnected()) {
      try {
        const remote = await this.client.getItem(mlItemId)
        if (typeof remote.price === 'number' && Number.isFinite(remote.price) && remote.price > 0) {
          remotePrice = remote.price
        }
        remotePermalink = extractPermalink(remote.permalink)
      } catch {
        // Gracefully ignore network/auth failures in demo or offline linking.
      }
    }

    const updated = this.store.updateItem(itemId, {
      mlItemId,
      status: 'published',
      ...(remotePermalink ? { mlPermalink: remotePermalink } : {}),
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
      try {
        await this.client.updateItem(item.mlItemId, { status: mlStatus })
      } catch (err) {
        if (isMlHttpError(err) && (err.status === 422 || err.status === 400)) {
          let alreadyInTargetState = false
          try {
            const remote = await this.client.getItem(item.mlItemId)
            if (remote.status === mlStatus || remote.status === 'closed') {
              alreadyInTargetState = true
            }
          } catch {
            // Unable to confirm remote status; rethrow the original update error.
          }
          if (!alreadyInTargetState) {
            throw err
          }
        } else {
          throw err
        }
      }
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

  private persistRealFeeEvaluation(
    itemId: string,
    siteId: CountrySite,
    price: number,
    feeQuote: MlFeeQuote,
    size?: ItemSize,
  ): void {
    const existingEval = this.store.getLatestEvaluation(itemId)
    const currency = currencyForSite(siteId)
    const realNet = computeNetBreakdown({
      site: siteId,
      channel: 'ml',
      price,
      ...(existingEval?.net.costBasis !== undefined
        ? { costBasis: existingEval.net.costBasis }
        : {}),
      ...(size ? { size } : {}),
      mlOverrides: feeQuote.overrides,
    })

    const nowIso = new Date().toISOString()
    const nextEval: EvaluationResult = existingEval
      ? {
          ...existingEval,
          currency,
          net: realNet,
          createdAt: nowIso,
        }
      : {
          itemId,
          currency,
          suggestedPrice: price,
          priceRange: {
            low: roundPrice(price * 0.9, currency),
            high: roundPrice(price * 1.1, currency),
          },
          comparableCount: 0,
          comps: [],
          net: realNet,
          confidence: 0.7,
          rationale:
            feeQuote.overrides.notes ??
            `Costos reales consultados en Mercado Libre (${feeQuote.listingTypeId}).`,
          source: 'manual',
          createdAt: nowIso,
        }

    this.store.saveEvaluation(nextEval)
  }

  private async tryRecoverExistingBySku(
    sku: string,
    item: RoomItem,
    price: number,
  ): Promise<RoomItem | null> {
    const conn = this.store.getMlConnection()
    if (!conn?.userId) return null

    let matchingIds: string[]
    try {
      matchingIds = await this.client.searchUserItemsBySku(conn.userId, sku)
    } catch {
      return null
    }

    for (const existingId of matchingIds) {
      try {
        const remote = await this.client.getItem(existingId)
        if (remote.status === 'active' || remote.status === 'paused') {
          let finalRemote = remote
          if (remote.status === 'paused') {
            finalRemote = await this.client.updateItem(existingId, {
              status: 'active',
              price,
              available_quantity: item.quantity,
            })
          }

          const permalink =
            extractPermalink(finalRemote.permalink) ??
            extractPermalink(remote.permalink) ??
            item.mlPermalink

          const adopted = this.store.updateItem(item.id, {
            status: 'published',
            mlItemId: existingId,
            price,
            ...(permalink ? { mlPermalink: permalink } : {}),
          })
          if (!adopted) {
            throw new MlHttpError(404, 'not_found', `No existe el ítem ${item.id}.`)
          }

          publish('item:updated', { item: adopted })
          return adopted
        }
      } catch {
        // Try next candidate if present.
      }
    }

    return null
  }

  private async preparePictures(
    item: RoomItem,
    inputPictures?: string[],
  ): Promise<Array<{ id: string } | { source: string }>> {
    const result: Array<{ id: string } | { source: string }> = []
    let uploadForbidden = false

    const cachedIds = this.store.getItemMlPictureIds(item.id)
    if (cachedIds.length > 0) {
      for (const id of cachedIds) {
        result.push({ id })
      }
    } else if (item.imageUrl && this.resolveLocalImage) {
      const rawBuffer = await this.resolveLocalImage(item.imageUrl)
      if (rawBuffer && rawBuffer.length > 0) {
        const optimized = await optimizeImageForMl(rawBuffer)
        try {
          const uploaded = await this.client.uploadPicture(
            optimized,
            `${item.id}.jpg`,
            'image/jpeg',
          )
          this.store.setItemMlPictureIds(item.id, [uploaded.id])
          result.push({ id: uploaded.id })
        } catch (uploadErr) {
          // Some apps have `pictures/items/upload` blocked by PolicyAgent while items
          // can still be published.
          if (!(isMlHttpError(uploadErr) && uploadErr.status === 403)) {
            throw uploadErr
          }
          if (isPublicHttpUrl(item.imageUrl, { allowCropPath: true })) {
            // The crop is already reachable from a public HTTPS base URL (e.g. a tunnel).
            uploadForbidden = true
          } else if (this.uploadPublicImage) {
            // Demo-only fallback (DEMO_IMAGE_HOST=catbox): publish the optimized crop via a
            // public host instead of failing the whole publication.
            const publicUrl = await this.uploadPublicImage(optimized)
            if (!publicUrl) throw uploadErr
            result.push({ source: publicUrl })
          } else {
            throw uploadErr
          }
        }
      }
    }

    if (inputPictures && inputPictures.length > 0) {
      for (const pic of inputPictures) {
        const trimmed = pic.trim()
        if (isPublicHttpUrl(trimmed)) {
          result.push({ source: trimmed })
        }
      }
    }

    if (result.length === 0) {
      if (item.imageUrl && isPublicHttpUrl(item.imageUrl, { allowCropPath: uploadForbidden })) {
        result.push({ source: item.imageUrl.trim() })
      } else if (item.imageUrl?.trim()) {
        // Never send localhost/private/crop URLs as `{ source }` to Mercado Libre.
        throw new MlHttpError(
          422,
          'ml_picture_unresolvable',
          'No se pudo leer la imagen local recortada para subirla a Mercado Libre.',
        )
      }
    }

    return result
  }
}

function extractPermalink(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined
}

/** Detects ML's `body.invalid_fields` rejection that lists `title` as the invalid field. */
function isTitleRejectedError(error: unknown): boolean {
  if (!isMlHttpError(error)) return false
  const details = (error.details ?? {}) as Record<string, unknown>
  const mlStatus = typeof details.mlStatus === 'number' ? details.mlStatus : error.status
  const haystack = JSON.stringify(details).toLowerCase()
  return mlStatus === 400 && haystack.includes('title')
}
