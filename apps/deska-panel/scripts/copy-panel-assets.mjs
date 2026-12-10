// Copia los archivos que Deska necesita al lado del index.html compilado.
// `dist/` es la carpeta que se carga con Marketplace → Yours → My panels →
// Create a panel → Load a folder. El folder del proyecto NO se carga: tiene
// node_modules y Deska lo rechaza por tamaño (>= 5000 archivos).

import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const dist = join(root, 'dist')

const manifestPath = join(root, 'panel.json')
const iconPath = join(root, 'icon.svg')

if (!existsSync(dist)) {
  console.error('[panel] falta dist/. Corré `vite build` primero.')
  process.exit(1)
}

if (!existsSync(manifestPath)) {
  console.error('[panel] falta panel.json en la raíz del app.')
  process.exit(1)
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : []
const problems = []

if (manifest.schema !== 1) problems.push('schema debe ser 1')
if (manifest.sdk !== 8) problems.push('sdk debe ser 8 (usamos agent.summary)')
if (!permissions.includes('agent')) problems.push('permissions debe incluir "agent"')
if (!permissions.includes('notify')) problems.push('permissions debe incluir "notify"')
for (const field of ['network', 'embeds', 'signedInEmbeds', 'account']) {
  if (field in manifest) problems.push(`"${field}" es ilegal junto a agent: Deska rechaza el paquete`)
}
for (const permission of ['open-url', 'account']) {
  if (permissions.includes(permission)) {
    problems.push(`la permission "${permission}" es ilegal junto a agent`)
  }
}
if ('notifications' in manifest || permissions.includes('notifications')) {
  problems.push('la permission se llama "notify", no "notifications"')
}
const actions = manifest.agent?.actions
if (!Array.isArray(actions) || actions.length === 0) {
  problems.push('agent.actions vacío')
}
if (!existsSync(iconPath)) problems.push('falta icon.svg')
if (!existsSync(join(dist, 'index.html'))) {
  problems.push('falta dist/index.html: el build de Vite falló')
}
if (!existsSync(join(dist, 'demo-room.svg'))) {
  problems.push('falta dist/demo-room.svg (public/): "foto de ejemplo" quedaría rota')
}
if (problems.length > 0) {
  console.error('[panel] no puedo armar el paquete:\n - ' + problems.join('\n - '))
  process.exit(1)
}

copyFileSync(manifestPath, join(dist, 'panel.json'))
copyFileSync(iconPath, join(dist, 'icon.svg'))

const kb = (p) => Math.round(statSync(p).size / 1024)
console.log(
  `[panel] dist listo para Deska: panel.json (${kb(join(dist, 'panel.json'))} KB), ` +
    `index.html (${kb(join(dist, 'index.html'))} KB), ${actions.length} agent.actions, id "${manifest.id}"`,
)
