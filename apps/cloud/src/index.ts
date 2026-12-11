import 'dotenv/config'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { createCloudApp } from './create-app.js'
import { env } from './env.js'

// El import de `hono` es requisito del detector de entrypoints de Vercel.
const app: Hono = createCloudApp()

// Vercel (framework `hono`) importa este archivo y usa el default export.
export default app

// En Vercel no se abre un puerto: las rutas corren como Functions.
if (process.env.VERCEL !== '1') {
  serve(
    {
      fetch: app.fetch,
      port: env.PORT,
      hostname: env.HOST,
    },
    (info) => {
      console.log(`[solva-cloud] escuchando en http://${info.address}:${info.port}`)
    },
  )
}
