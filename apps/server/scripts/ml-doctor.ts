/**
 * Live Mercado Libre OAuth doctor (`pnpm --filter @vendetodo/server ml:doctor`).
 *
 * Reads the repo-root `.env`, verifies the stored connection, then forces a
 * real `grant_type=refresh_token` round-trip. Mercado Libre refresh tokens are
 * single-use, so this also proves the rotation is persisted. Never prints
 * tokens.
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as loadEnv } from 'dotenv'

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') })

const { getDb } = await import('../src/db.js')
const { parseEnv } = await import('../src/env.js')
const { createMlService } = await import('../src/ml/index.js')
const { ServerStore } = await import('../src/store.js')

const config = parseEnv(process.env)
const store = new ServerStore(getDb(), { seedDemo: false })
const ml = createMlService({ store, config })

const status = () =>
  store.getMlConnectionStatus({
    siteId: config.ML_SITE_ID,
    isConfigured: Boolean(config.ML_CLIENT_ID && config.ML_CLIENT_SECRET),
  })

const before = status()
console.log(
  `[ml:doctor] antes: connected=${before.connected} tokenHealth=${before.tokenHealth} site=${before.siteId}`,
)

if (!before.connected) {
  console.error(
    '[ml:doctor] No hay conexión activa. Abrí http://localhost:3456/api/ml/auth y autorizá la cuenta.',
  )
  process.exitCode = 1
} else {
  try {
    await ml.oauth.refreshAccessToken()
    const after = status()
    console.log(
      `[ml:doctor] refresh OK: connected=${after.connected} tokenHealth=${after.tokenHealth} expiresAt=${after.expiresAt ?? 'n/a'}`,
    )
    if (after.tokenHealth !== 'ok') {
      console.error('[ml:doctor] El token refrescado no quedó en estado "ok".')
      process.exitCode = 1
    }
  } catch (err) {
    console.error(
      `[ml:doctor] refresh falló: ${err instanceof Error ? err.message : 'error desconocido'}`,
    )
    process.exitCode = 1
  }
}

store.close()
