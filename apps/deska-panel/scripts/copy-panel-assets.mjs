// Copia los archivos que Deska necesita al lado del index.html compilado.
// `dist/` es la carpeta que se carga con Panel Library → Community →
// Build a panel → Load a folder. El folder del proyecto NO se carga: tiene
// node_modules y Deska lo rechaza por tamaño (>= 5000 archivos).

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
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
const problems = []

if (manifest.schema !== 1) problems.push('schema debe ser 1')
if (manifest.sdk !== 8) problems.push('sdk debe ser 8 (usamos agent.summary)')
if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes('agent')) {
  problems.push('permissions debe incluir "agent"')
}
if ('network' in manifest) {
  problems.push('network es ilegal junto a agent: Deska rechaza el paquete')
}
if ('notifications' in manifest || (manifest.permissions ?? []).includes('notifications')) {
  problems.push('la permission se llama "notify", no "notifications"')
}
const actions = manifest.agent?.actions
if (!Array.isArray(actions) || actions.length === 0) {
  problems.push('agent.actions vacío')
}
if (problems.length > 0) {
  console.error('[panel] panel.json inválido:\n - ' + problems.join('\n - '))
  process.exit(1)
}

mkdirSync(dist, { recursive: true })
copyFileSync(manifestPath, join(dist, 'panel.json'))
if (existsSync(iconPath)) copyFileSync(iconPath, join(dist, 'icon.svg'))

const entry = join(dist, 'index.html')
if (!existsSync(entry)) {
  console.error('[panel] falta dist/index.html: el build de Vite falló.')
  process.exit(1)
}

const kb = (p) => Math.round(statSync(p).size / 1024)
console.log(
  `[panel] dist listo para Deska: panel.json (${kb(join(dist, 'panel.json'))} KB), ` +
    `index.html (${kb(entry)} KB), ${actions.length} agent.actions, id "${manifest.id}"`,
)
