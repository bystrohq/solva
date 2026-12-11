import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

/**
 * La app se publica en la raíz de `https://vendetodoo.vercel.app`, así que el
 * base es `/`. Con `./` el service worker y el manifest quedan con scope
 * relativo y la instalación PWA se rompe en el dominio propio.
 *
 * El alias a `dist` del paquete shared evita el problema de resolver
 * specifiers `.js` de TypeScript en fuente. Los scripts de build/dev compilan
 * shared antes de arrancar.
 */
export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@vendetodo/shared': fileURLToPath(
        new URL('../../packages/shared/dist/index.js', import.meta.url),
      ),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5180,
    strictPort: true,
    host: '127.0.0.1',
  },
})
