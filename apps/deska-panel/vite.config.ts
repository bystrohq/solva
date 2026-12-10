import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

/**
 * `base: './'` NO es opcional: Deska carga el panel desde una carpeta
 * (`Load a folder` → apps/deska-panel/dist), no desde un servidor. Con `/`
 * absoluto todos los assets dan 404 dentro del panel.
 *
 * El alias a `dist` del paquete shared evita el problema de resolver
 * specifiers `.js` de TypeScript en fuente. Los scripts de build/dev compilan
 * shared antes de arrancar.
 */
export default defineConfig({
  base: './',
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
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
  },
})
