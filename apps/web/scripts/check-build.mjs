/**
 * Verifica que `dist/` pueda publicarse como PWA en Vercel
 * (`https://app-vendetodo.vercel.app`).
 *
 * Un build verde no alcanza: si falta el manifest, un ícono, el service worker
 * o `callback.html` (OAuth de Mercado Libre, issue #16), el sitio sube roto y
 * nadie se entera hasta la demo.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist')

const REQUIRED = [
  'index.html',
  'offline.html',
  'manifest.webmanifest',
  'sw.js',
  'callback.html',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-192.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
  'demo-room.svg',
]

const problems = []

if (!existsSync(dist)) problems.push('falta dist/: el build de Vite no corrió')

for (const file of REQUIRED) {
  if (!existsSync(join(dist, file))) problems.push(`falta dist/${file}`)
}

const html = existsSync(join(dist, 'index.html'))
  ? readFileSync(join(dist, 'index.html'), 'utf8')
  : ''
if (html && !html.includes('manifest.webmanifest')) {
  problems.push('dist/index.html no enlaza el manifest')
}

if (existsSync(join(dist, 'manifest.webmanifest'))) {
  let manifest = null
  try {
    manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'))
  } catch {
    problems.push('manifest.webmanifest no es JSON válido')
  }
  if (manifest) {
    for (const field of ['name', 'short_name', 'start_url', 'scope', 'display', 'icons']) {
      if (!manifest[field]) problems.push(`manifest sin "${field}"`)
    }
    if (manifest.display !== 'standalone') problems.push('manifest.display debe ser standalone')
    const sizes = (manifest.icons ?? []).map((icon) => icon.sizes)
    for (const size of ['192x192', '512x512']) {
      if (!sizes.includes(size)) problems.push(`manifest sin ícono ${size}`)
    }
    if (!(manifest.icons ?? []).some((icon) => String(icon.purpose).includes('maskable'))) {
      problems.push('manifest sin ícono maskable')
    }
    for (const icon of manifest.icons ?? []) {
      const path = join(dist, String(icon.src).replace(/^\.\//, ''))
      if (!existsSync(path)) problems.push(`manifest apunta a un ícono inexistente: ${icon.src}`)
    }
  }
}

if (existsSync(join(dist, 'sw.js'))) {
  const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
  if (/\/api\/|\/health/.test(sw) === false) {
    problems.push('sw.js no menciona /api/ ni /health: revisá que no cachee datos vivos')
  }
}

if (problems.length > 0) {
  console.error('[web] el build no está listo para Vercel:\n - ' + problems.join('\n - '))
  process.exit(1)
}

const kb = (file) => Math.round(statSync(join(dist, file)).size / 1024)
console.log(
  `[web] dist listo para Vercel: index.html (${kb('index.html')} KB), ` +
    `manifest, sw.js y ${REQUIRED.length - 5} assets de PWA presentes`,
)
