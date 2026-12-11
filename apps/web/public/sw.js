/*
 * Service Worker de Solva (PWA).
 *
 * Reglas:
 *  - el shell y los assets estáticos se cachean y se sirven al instante;
 *  - `/api/*` y `/health` NUNCA se cachean: son datos vivos del servidor local
 *    (SSE incluido) y una respuesta vieja mentiría sobre precios y preguntas;
 *  - todo lo cross-origin se deja pasar sin tocar.
 *
 * El scope es `/`: la app vive en la raíz de `https://app-solva.vercel.app`.
 * Al cambiar el shell subí `VERSION` para que el `activate` borre la caché
 * anterior.
 */

const VERSION = 'solva-web-v5'
const SHELL = `${VERSION}-shell`
const RUNTIME = `${VERSION}-runtime`

const PRECACHE = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './demo-room.svg',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL)
      // `addAll` falla entero si un archivo falta: los agregamos de a uno.
      await Promise.all(
        PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((key) => key !== SHELL && key !== RUNTIME).map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

/** Nunca cachear datos del backend ni el stream de eventos. */
function isLiveData(url) {
  return (
    url.pathname.endsWith('/health') ||
    url.pathname.includes('/api/') ||
    url.pathname.endsWith('/api')
  )
}

function isSameOrigin(url) {
  return url.origin === self.location.origin
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }
  if (!isSameOrigin(url) || isLiveData(url)) return

  // Navegación: red primero (para tener el shell nuevo), caché si no hay red.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request)
          const cache = await caches.open(SHELL)
          cache.put('./index.html', fresh.clone()).catch(() => {})
          return fresh
        } catch {
          const cache = await caches.open(SHELL)
          return (
            (await cache.match('./index.html')) ??
            (await cache.match('./')) ??
            (await cache.match('./offline.html')) ??
            new Response('Sin conexión.', { status: 503, headers: { 'content-type': 'text/plain' } })
          )
        }
      })(),
    )
    return
  }

  // Assets: sirvo lo cacheado y actualizo en segundo plano.
  event.respondWith(
    (async () => {
      const cache = await caches.open(RUNTIME)
      const cached = await cache.match(request)
      if (cached) {
        fetch(request)
          .then((response) => {
            if (response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {})
            }
          })
          .catch(() => {})
        return cached
      }
      try {
        const response = await fetch(request)
        if (response.ok && response.type === 'basic') {
          cache.put(request, response.clone()).catch(() => {})
        }
        return response
      } catch {
        return new Response('Sin conexión.', {
          status: 503,
          headers: { 'content-type': 'text/plain' },
        })
      }
    })(),
  )
})
