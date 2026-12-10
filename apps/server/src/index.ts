/**
 * Entrypoint del servidor. Carga `.env` de la raíz del monorepo y escucha en
 * 127.0.0.1 (nunca 0.0.0.0: esto es una herramienta local, no un servicio).
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { config as loadEnv } from 'dotenv'
import { CONTRACT_VERSION } from '@vendetodo/shared'

// `.env` vive en la raíz del repo; este archivo está en apps/server/src/.
loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') })

const { createApp } = await import('./app.js')
const { env } = await import('./env.js')

const app = createApp()

const server = serve(
  { fetch: app.fetch, port: env.PORT, hostname: '127.0.0.1' },
  (info) => {
    console.log(
      `[vendetodo] API en http://127.0.0.1:${info.port} · contrato v${CONTRACT_VERSION} · ${env.NODE_ENV}`,
    )
    console.log(`[vendetodo] SSE en http://127.0.0.1:${info.port}/api/events`)
  },
)

const shutdown = (signal: string) => {
  console.log(`[vendetodo] ${signal}: cerrando…`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
