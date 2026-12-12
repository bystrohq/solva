/**
 * Server entrypoint. Loads `.env` from the monorepo root, binds to `HOST`
 * (`127.0.0.1` by default, `0.0.0.0` in containers), initializes SQLite
 * persistence, and starts the 8-second Mercado Libre backup poller.
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { config as loadEnv } from 'dotenv'
import { CONTRACT_VERSION } from '@solva/shared'

// `.env` lives at the repo root; this file is in apps/server/src/.
loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') })

const { createAppRuntime } = await import('./app.js')
const { getDb } = await import('./db.js')
const { parseEnv, shouldSeedDemo } = await import('./env.js')
const { ServerStore } = await import('./store.js')

const config = parseEnv(process.env)
const store = new ServerStore(getDb(), { seedDemo: shouldSeedDemo(config) })
const runtime = createAppRuntime({ store, config })

runtime.mlService.startPolling()

const server = serve(
  { fetch: runtime.app.fetch, port: config.PORT, hostname: config.HOST },
  (info) => {
    console.log(
      `[solva] API en http://${config.HOST}:${info.port} · contrato v${CONTRACT_VERSION} · ${config.NODE_ENV}`,
    )
    console.log(`[solva] SSE en http://${config.HOST}:${info.port}/api/events`)
  },
)

const shutdown = (signal: string) => {
  console.log(`[solva] ${signal}: cerrando…`)
  runtime.stop()
  server.close(() => {
    store.close()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
