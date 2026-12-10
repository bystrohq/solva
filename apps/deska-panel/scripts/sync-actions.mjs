// Regenera el bloque `agent` de panel.json desde `packages/shared`.
//
//   pnpm sync:actions    reescribe panel.json
//   pnpm check:actions   sólo compara; sale con 1 si hay drift

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = join(root, 'panel.json')
const sharedEntry = join(root, '../../packages/shared/dist/deska-actions.js')
const check = process.argv.includes('--check')

if (!existsSync(sharedEntry)) {
  console.error('[actions] falta packages/shared/dist. Corré `pnpm --filter @vendetodo/shared build`.')
  process.exit(1)
}

const { DESKA_ACTIONS, DESKA_AGENT_SUMMARY } = await import(pathToFileURL(sharedEntry).href)
// El round-trip por JSON descarta lo que no puede vivir en panel.json.
const agent = JSON.parse(JSON.stringify({ summary: DESKA_AGENT_SUMMARY, actions: DESKA_ACTIONS }))
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

if (check) {
  if (isDeepStrictEqual(manifest.agent, agent)) {
    console.log(`[actions] OK: panel.json espeja las ${agent.actions.length} acciones de shared`)
    process.exit(0)
  }
  const names = (block) => (block?.actions ?? []).map((action) => action.name)
  const local = names(manifest.agent)
  const shared = names(agent)
  const changed = agent.actions
    .filter((action) => {
      const mine = manifest.agent?.actions?.find((candidate) => candidate.name === action.name)
      return mine && !isDeepStrictEqual(mine, action)
    })
    .map((action) => action.name)
  console.error('[actions] panel.json difiere de packages/shared/src/deska-actions.ts')
  console.error(` - faltan en panel.json: ${shared.filter((n) => !local.includes(n)).join(', ') || 'ninguna'}`)
  console.error(` - sobran en panel.json: ${local.filter((n) => !shared.includes(n)).join(', ') || 'ninguna'}`)
  console.error(` - con contenido distinto: ${changed.join(', ') || 'ninguna'}`)
  console.error('Corré `pnpm --filter @vendetodo/panel sync:actions`.')
  process.exit(1)
}

writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, agent }, null, 2)}\n`)
console.log(`[actions] panel.json regenerado con ${agent.actions.length} acciones`)
