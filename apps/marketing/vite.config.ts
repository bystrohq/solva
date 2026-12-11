import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

/**
 * Las URLs públicas salen de variables de entorno (Vercel → Settings →
 * Environment Variables). Los defaults viven sólo acá: si el proyecto cambia
 * de nombre, se cambia la variable y no el código.
 */
const DEFAULT_SITE_URL = 'https://vendetodo-marketing.vercel.app'
const DEFAULT_APP_URL = 'https://vendetodoo.vercel.app'

const shared = (file: string) =>
  fileURLToPath(new URL(`../../packages/shared/src/${file}`, import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const siteUrl = (env.VITE_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '')
  const appUrl = (env.VITE_APP_URL || DEFAULT_APP_URL).replace(/\/+$/, '')

  return {
    // Vercel sirve la landing en la raíz del dominio.
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'vendetodo-site-meta',
        transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl),
      },
    ],
    define: {
      'import.meta.env.VITE_SITE_URL': JSON.stringify(siteUrl),
      'import.meta.env.VITE_APP_URL': JSON.stringify(appUrl),
    },
    resolve: {
      // Sólo módulos puros del contrato: la misma fórmula de neto y el mismo
      // filtro anti-ban que usan el panel y el servidor, sin el barrel entero.
      alias: {
        '@vendetodo/shared/fees': shared('fees.ts'),
        '@vendetodo/shared/contact': shared('deska-actions.ts'),
        '@vendetodo/shared/demo': shared('demo.ts'),
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      sourcemap: false,
    },
    server: {
      host: '127.0.0.1',
    },
  }
})
