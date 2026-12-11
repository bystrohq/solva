/**
 * Sincronización on-demand desde Mercado Libre.
 *
 * El MVP no corre un worker 24/7: cuando la persona abre su cuenta o toca
 * "Sincronizar", traemos sus publicaciones y preguntas sin responder. Es
 * suficiente para la demo y respeta el rate limit de ML (una pasada acotada).
 */
import type { AuthContext } from '../auth.js'
import { CloudHttpError } from '../lib/errors.js'
import type { CloudStorePort } from '../store.js'
import type { MlApiClient, MlItemSummary } from './client.js'
import type { MlOAuthPort } from './oauth.js'

export interface SyncResult {
  items: number
  questions: number
  syncedAt: string
}

export interface SyncDeps {
  store: CloudStorePort & {
    ensureRoom(ctx: AuthContext): Promise<{ id: string; name: string; updatedAt: string }>
    upsertSyncedItem: (
      ctx: AuthContext,
      input: {
        roomId: string
        mlItemId: string
        name: string
        description?: string
        condition: 'new' | 'used'
        quantity: number
        price?: number
        status: 'published' | 'paused' | 'delisted' | 'sold' | 'error'
        permalink?: string
        imageUrl?: string
      },
    ) => Promise<{ item: { id: string }; created: boolean }>
    upsertSyncedQuestion: (
      ctx: AuthContext,
      input: {
        itemId: string
        mlQuestionId: string
        text: string
        asker?: string
        status: 'pending' | 'answered' | 'expired'
        answer?: string
        receivedAt: string
        answeredAt?: string
      },
    ) => Promise<{ created: boolean }>
    markSynced(tenantId: string, syncedAt: string): Promise<void>
    emitEvent(tenantId: string, type: string, payload: unknown): Promise<void>
  }
  oauth: MlOAuthPort
  client: MlApiClient
  now?: () => number
}

export async function syncTenant(ctx: AuthContext, deps: SyncDeps): Promise<SyncResult> {
  const connection = await deps.store.getConnection(ctx.tenant.id)
  if (!connection?.ml_user_id) {
    throw new CloudHttpError(
      409,
      'ml_not_connected',
      'Conectá Mercado Libre antes de sincronizar.',
    )
  }

  const accessToken = await deps.oauth.getValidAccessToken(ctx.tenant.id)
  const room = await deps.store.ensureRoom(ctx)
  const search = await deps.client.searchUserItems(accessToken, connection.ml_user_id, 50)
  const mlItems = await deps.client.getItems(accessToken, search.ids)

  const localByMlId = new Map<string, string>()
  let itemCount = 0

  for (const mlItem of mlItems) {
    const mapped = mapMlItem(mlItem)
    if (!mapped) continue
    const saved = await deps.store.upsertSyncedItem(ctx, {
      roomId: room.id,
      ...mapped,
    })
    localByMlId.set(mapped.mlItemId, saved.item.id)
    itemCount += 1
  }

  let questionCount = 0
  for (const mlItem of mlItems) {
    const localItemId = localByMlId.get(mlItem.id)
    if (!localItemId) continue

    try {
      const questions = await deps.client.searchUnansweredQuestions(accessToken, mlItem.id)
      for (const question of questions) {
        const saved = await deps.store.upsertSyncedQuestion(ctx, {
          itemId: localItemId,
          mlQuestionId: String(question.id),
          text: question.text.slice(0, 2000),
          ...(question.from?.nickname
            ? { asker: question.from.nickname.slice(0, 80) }
            : question.from?.id !== undefined
              ? { asker: `Comprador #${question.from.id}`.slice(0, 80) }
              : {}),
          status: 'pending',
          receivedAt: question.date_created
            ? new Date(question.date_created).toISOString()
            : new Date(deps.now?.() ?? Date.now()).toISOString(),
        })
        if (saved.created) questionCount += 1
      }
    } catch {
      // Una publicación rota no debe frenar el resto del sync.
    }
  }

  const syncedAt = new Date(deps.now?.() ?? Date.now()).toISOString()
  await deps.store.markSynced(ctx.tenant.id, syncedAt)
  await deps.store.emitEvent(ctx.tenant.id, 'ml:status', {
    status: await deps.oauth.getStatus(ctx.tenant.id),
  })

  return { items: itemCount, questions: questionCount, syncedAt }
}

export function mapMlItem(item: MlItemSummary): {
  mlItemId: string
  name: string
  condition: 'new' | 'used'
  quantity: number
  price?: number
  status: 'published' | 'paused' | 'delisted'
  permalink?: string
  imageUrl?: string
} | null {
  if (!item) return null
  const title = item.title.trim()
  if (!title) return null

  return {
    mlItemId: item.id,
    name: title.slice(0, 160),
    condition: item.condition === 'new' ? 'new' : 'used',
    quantity: Math.max(1, item.available_quantity ?? 1),
    ...(typeof item.price === 'number' ? { price: item.price } : {}),
    status: mapMlStatus(item.status),
    ...(item.permalink ? { permalink: item.permalink } : {}),
    ...(item.thumbnail
      ? { imageUrl: item.thumbnail.replace(/^http:\/\//, 'https://') }
      : {}),
  }
}

function mapMlStatus(status?: string): 'published' | 'paused' | 'delisted' {
  if (status === 'paused') return 'paused'
  if (status === 'closed' || status === 'inactive') return 'delisted'
  return 'published'
}
