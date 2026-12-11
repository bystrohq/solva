/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL pública de la landing (canonical y OG). Default en `vite.config.ts`. */
  readonly VITE_SITE_URL: string
  /** URL de la app web + PWA. Default en `vite.config.ts`. */
  readonly VITE_APP_URL: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
