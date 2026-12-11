import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { StoreProvider } from './lib/store'
import AccountPage from './views/AccountPage'

const root = document.getElementById('root')
if (!root) throw new Error('falta #root en index.html')

const isAccountRoute =
  window.location.pathname.replace(/\/+$/, '') === '/cuenta' ||
  new URLSearchParams(window.location.search).get('cuenta') === '1'

createRoot(root).render(
  <StrictMode>
    {isAccountRoute ? (
      <AccountPage />
    ) : (
      <StoreProvider>
        <App />
      </StoreProvider>
    )}
  </StrictMode>,
)

/*
 * El service worker se registra sólo en producción: en `pnpm dev` una caché
 * vieja esconde los cambios y hace perder tiempo. En el sitio publicado da
 * arranque sin red y actualización en segundo plano.
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      /* sin SW igual funciona, sólo pierde el modo offline */
    })
  })
}
