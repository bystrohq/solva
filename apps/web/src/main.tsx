import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { StoreProvider } from './lib/store'
import AccountPage from './views/AccountPage'
import SettingsPage from './views/SettingsPage'

const root = document.getElementById('root')
if (!root) throw new Error('falta #root en index.html')

/**
 * Rutas sueltas fuera del shell. El servidor reescribe todo a `index.html`
 * (ver `vercel.json`), así que llegar directo a `/cuenta` o `/ajustes` es
 * válido tanto en producción como en `pnpm dev`.
 */
function currentRoute(): 'app' | 'account' | 'settings' {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/cuenta') return 'account'
  if (new URLSearchParams(window.location.search).get('cuenta') === '1') return 'account'
  if (path === '/ajustes' || path === '/settings') return 'settings'
  return 'app'
}

const route = currentRoute()

createRoot(root).render(
  <StrictMode>
    {route === 'account' ? (
      <AccountPage />
    ) : (
      <StoreProvider>
        {route === 'settings' ? <SettingsPage /> : <App />}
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
