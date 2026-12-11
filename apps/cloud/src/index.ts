import 'dotenv/config'
import { serve } from '@hono/node-server'
import { createCloudApp } from './create-app.js'
import { env } from './env.js'

const app = createCloudApp()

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
