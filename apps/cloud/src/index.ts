import 'dotenv/config'
import { serve } from '@hono/node-server'
import { createCloudApp } from './app.js'
import { env } from './env.js'

const app = createCloudApp()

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
