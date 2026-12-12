/** Destinos públicos. Las URLs propias salen del entorno de build (Vercel). */
export const APP_URL = import.meta.env.VITE_APP_URL
export const APP_HOST = new URL(APP_URL).host
export const DESKA_DOWNLOAD_URL = 'https://deska.dev/download'
export const REPO_URL = 'https://github.com/bystrohq/solva'
export const DESKA_GUIDE_URL = `${REPO_URL}/blob/main/docs/INSTALL_DESKA.md`
// Directorio de paneles de Deska. Cuando la ficha de Solva esté publicada, esta
// constante pasa a su URL propia; el instructivo vive en DESKA_GUIDE_URL.
export const DESKA_PANEL_URL = 'https://deska.dev/panels'
