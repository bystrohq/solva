#!/usr/bin/env node
/**
 * Valida `apps/deska-panel/panel.json` contra las reglas REALES de Deska
 * (https://deska.dev/docs/panel-manifest y /docs/panel-mcp).
 *
 * Deska rechaza el paquete entero por un solo campo inválido, así que esto
 * corre antes de "Load a folder". Si `packages/shared/dist` existe, además
 * compara las acciones con `DESKA_ACTIONS` para detectar drift.
 *
 * Uso: pnpm check:panel
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = join(root, 'apps/deska-panel/panel.json')

const problems = []
const warnings = []
const fail = (message) => problems.push(message)
const warn = (message) => warnings.push(message)

const TOP_LEVEL = new Set([
  'schema',
  'id',
  'name',
  'version',
  'description',
  'author',
  'icon',
  'color',
  'category',
  'permissions',
  'network',
  'embeds',
  'signedInEmbeds',
  'goesWith',
  'account',
  'agent',
  'sdk',
  'contributes',
])

const PERMISSIONS = new Set([
  'notify',
  'open-url',
  'clipboard-write',
  'account',
  'agent',
  'rooms',
  'sync',
])

const STATUS_ACTION = new Set(['read', 'write'])

let manifest
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
} catch (error) {
  console.error(`[check:panel] no pude leer/es parsear ${manifestPath}\n${error.message}`)
  process.exit(1)
}

// --- Campos ---------------------------------------------------------------
for (const key of Object.keys(manifest)) {
  if (!TOP_LEVEL.has(key)) fail(`campo desconocido "${key}" (Deska rechaza el paquete)`)
}

if (manifest.schema !== 1) fail('"schema" debe ser 1')

const sdk = manifest.sdk ?? 1
if (!Number.isInteger(sdk) || sdk < 1 || sdk > 8) fail('"sdk" debe ser un entero entre 1 y 8')

if (typeof manifest.id !== 'string') fail('"id" es obligatorio')
else {
  const id = manifest.id
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(id)) {
    fail('"id": 3 a 40 caracteres, minúsculas, números y guiones, empieza y termina alfanumérico')
  }
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(id)) fail(`"id" reservado por Windows: ${id}`)
  if (id === 'constructor') fail('"id" no puede ser "constructor"')
  if (id.startsWith('dev-') || id.startsWith('deska-')) fail('"id" no puede empezar con dev- o deska-')
  if (['deska', 'dex', 'ask-dex', 'terminal', 'browser', 'editor', 'sdk', 'api', 'admin', 'extras', 'library', 'community', 'settings', 'official'].includes(id)) {
    fail(`"id" reservado por Deska: ${id}`)
  }
}

if (typeof manifest.name !== 'string' || !manifest.name || manifest.name.length > 40) {
  fail('"name" obligatorio, máximo 40 caracteres')
}
if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(manifest.version)) {
  fail('"version" debe ser semver (ej. 0.1.0)')
}
if (typeof manifest.description !== 'string' || !manifest.description || manifest.description.length > 140) {
  fail('"description" obligatorio, una línea, máximo 140 caracteres')
}
if (typeof manifest.author !== 'string' || !manifest.author || manifest.author.length > 40) {
  fail('"author" obligatorio, máximo 40 caracteres')
}
if (manifest.color !== undefined && !/^#[0-9a-f]{6}$/i.test(manifest.color)) {
  fail('"color" debe ser #rrggbb')
}
if (manifest.category !== undefined && !['productivity', 'media', 'dev', 'ambient', 'other'].includes(manifest.category)) {
  fail('"category" inválida')
}
if (manifest.icon !== undefined && !/\.(svg|png|webp)$/.test(manifest.icon)) {
  fail('"icon" debe ser .svg, .png o .webp')
}

// --- Permisos -------------------------------------------------------------
const permissions = manifest.permissions ?? []
if (!Array.isArray(permissions)) fail('"permissions" debe ser un array')
for (const permission of permissions) {
  if (!PERMISSIONS.has(permission)) {
    fail(`permission desconocida "${permission}". Válidas: ${[...PERMISSIONS].join(', ')}`)
  }
}
if (permissions.includes('notifications')) {
  fail('la permission se llama "notify", no "notifications"')
}

// --- Red ------------------------------------------------------------------
if (manifest.network !== undefined) {
  if (!Array.isArray(manifest.network)) fail('"network" debe ser un array de hosts')
  else {
    if (manifest.network.length > 20) fail('"network": máximo 20 hosts')
    for (const host of manifest.network) {
      if (typeof host !== 'string' || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) {
        fail(`host inválido en network: "${host}" (sin scheme, puerto, path ni IP)`)
      }
    }
  }
}

// La regla que rompe la spec original: agent y network son excluyentes.
if (permissions.includes('agent')) {
  if (manifest.network !== undefined) {
    fail('un paquete con "agent" NO puede declarar "network" (Deska lo rechaza, y la regla es permanente para ese id)')
  }
  if (manifest.embeds !== undefined) fail('un paquete con "agent" no puede declarar "embeds"')
  if (manifest.signedInEmbeds !== undefined) fail('un paquete con "agent" no puede declarar "signedInEmbeds"')
  if (manifest.account !== undefined) fail('un paquete con "agent" no puede declarar "account"')
  if (permissions.includes('open-url')) fail('un paquete con "agent" no puede pedir "open-url"')
  if (manifest.agent === undefined) fail('permission "agent" requiere el objeto "agent"')
}

// --- contributes ----------------------------------------------------------
const contributes = manifest.contributes
if (!contributes || typeof contributes !== 'object') {
  fail('"contributes" es obligatorio')
} else {
  const panel = contributes.panel
  if (!panel || typeof panel !== 'object') fail('"contributes.panel" es obligatorio')
  else {
    if (typeof panel.entry !== 'string' || !panel.entry.endsWith('.html')) {
      fail('"contributes.panel.entry" debe apuntar a un .html')
    }
    if (panel.scope !== undefined && !['workspace', 'global'].includes(panel.scope)) {
      fail('"contributes.panel.scope" debe ser workspace o global')
    }
    if (panel.size !== undefined) {
      for (const side of ['width', 'height']) {
        const value = panel.size[side]
        if (!Number.isInteger(value) || value < 120 || value > 4000) {
          fail(`"contributes.panel.size.${side}" debe ser entero 120..4000`)
        }
      }
    }
  }
  for (const key of Object.keys(contributes)) {
    if (!['panel', 'extras', 'files'].includes(key)) warn(`contributes.${key} desconocido (Deska lo ignora con warning)`)
  }
}

// --- agent.actions --------------------------------------------------------
const ACTION_NAME = /^[a-z][a-z0-9_]{0,39}$/
const PROP_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
const ENUM_VALUE = /^[A-Za-z0-9 ._-]{1,64}$/

function checkSchema(node, path, level) {
  if (!node || typeof node !== 'object') {
    fail(`${path}: schema inválido`)
    return
  }
  const allowedTypes = ['object', 'string', 'number', 'integer', 'boolean', 'array']
  if (!allowedTypes.includes(node.type)) fail(`${path}.type inválido: "${node.type}"`)
  if (level > 4) fail(`${path}: profundidad > 4 (Deska no lo acepta)`)
  if (node.format !== undefined && node.type !== 'string') {
    fail(`${path}: "format" sólo vale en strings`)
  }
  if (node.type === 'string') {
    if (!Number.isInteger(node.maxLength) || node.maxLength < 1 || node.maxLength > 4000) {
      fail(`${path}: todo string necesita maxLength 1..4000`)
    }
    if (node.format !== undefined) {
      if (!['deska-image', 'deska-file'].includes(node.format)) {
        fail(`${path}.format inválido: "${node.format}" (deska-image o deska-file)`)
      }
      if (node.enum !== undefined) fail(`${path}: "format" no se combina con "enum"`)
    }
    if (node.enum !== undefined) {
      if (!Array.isArray(node.enum) || node.enum.length < 1 || node.enum.length > 50) {
        fail(`${path}.enum: 1..50 valores`)
      } else {
        for (const value of node.enum) {
          if (typeof value !== 'string' || !ENUM_VALUE.test(value)) fail(`${path}.enum: valor inválido "${value}"`)
          else if (value.length > node.maxLength) fail(`${path}.enum: "${value}" excede maxLength`)
        }
      }
    }
  }

  if (node.type === 'array') {
    if (!Number.isInteger(node.maxItems) || node.maxItems < 1 || node.maxItems > 100) {
      fail(`${path}: todo array necesita maxItems 1..100`)
    }
    if (!node.items) fail(`${path}: array sin items`)
    else checkSchema(node.items, `${path}.items`, level + 1)
  }

  if (node.type === 'object') {
    if (node.properties) {
      const entries = Object.entries(node.properties)
      if (entries.length > 32) fail(`${path}: máximo 32 propiedades`)
      for (const [name, child] of entries) {
        if (!PROP_NAME.test(name)) fail(`${path}.properties["${name}"]: nombre inválido`)
        checkSchema(child, `${path}.properties.${name}`, level + 1)
      }
    }
    if (node.required !== undefined) {
      if (!Array.isArray(node.required)) fail(`${path}.required debe ser array`)
      else {
        for (const name of node.required) {
          if (!node.properties || !(name in node.properties)) {
            fail(`${path}.required: "${name}" no existe en properties`)
          }
        }
      }
    }
    if (node.additionalProperties !== undefined && node.additionalProperties !== false) {
      fail(`${path}.additionalProperties debe omitirse o ser false`)
    }
  }

  const extra = Object.keys(node).filter(
    (key) =>
      !['type', 'description', 'maxLength', 'maxItems', 'minimum', 'maximum', 'enum', 'format', 'items', 'properties', 'required', 'additionalProperties'].includes(key),
  )
  if (extra.length > 0) fail(`${path}: keywords no soportadas por Deska: ${extra.join(', ')}`)
}

const agent = manifest.agent
if (agent !== undefined) {
  if (!permissions.includes('agent')) fail('el objeto "agent" requiere la permission "agent"')
  if (!Number.isInteger(sdk) || sdk < 8) fail('"agent.summary" requiere sdk >= 8')
  if (agent.summary !== undefined) {
    if (typeof agent.summary !== 'string' || agent.summary.length < 1 || agent.summary.length > 200) {
      fail('"agent.summary" debe ser 1..200 caracteres')
    }
    if (/[\r\n\u200b\u2028\u2029]/.test(agent.summary)) fail('"agent.summary" no puede tener saltos ni caracteres invisibles')
  }
  if (!Array.isArray(agent.actions) || agent.actions.length < 1 || agent.actions.length > 16) {
    fail('"agent.actions" debe tener 1..16 acciones')
  } else {
    const names = new Set()
    for (const [index, action] of agent.actions.entries()) {
      const path = `agent.actions[${index}]`
      if (!action || typeof action !== 'object') {
        fail(`${path}: inválida`)
        continue
      }
      if (typeof action.name !== 'string' || !ACTION_NAME.test(action.name)) {
        fail(`${path}.name inválido (^[a-z][a-z0-9_]{0,39}$)`)
      } else if (names.has(action.name)) {
        fail(`${path}.name repetido: ${action.name}`)
      } else {
        names.add(action.name)
      }
      if (typeof action.description !== 'string' || action.description.length < 1 || action.description.length > 300) {
        fail(`${path}.description debe ser 1..300 caracteres`)
      } else if (/[\r\n]/.test(action.description)) {
        fail(`${path}.description no puede tener saltos de línea`)
      }
      if (!STATUS_ACTION.has(action.kind)) fail(`${path}.kind debe ser read o write`)
      if (!action.input) fail(`${path}.input es obligatorio`)
      else checkSchema(action.input, `${path}.input`, 1)

      if (action.kind === 'read') {
        if (!action.output) fail(`${path}: una acción read necesita output`)
        else checkSchema(action.output, `${path}.output`, 1)
      } else if (action.output !== undefined) {
        fail(`${path}: una acción write no puede declarar output (sólo devuelve {ok, revision?, error?})`)
      }
      const extra = Object.keys(action).filter(
        (key) => !['name', 'description', 'kind', 'input', 'output'].includes(key),
      )
      if (extra.length > 0) fail(`${path}: campos no permitidos: ${extra.join(', ')}`)
    }
  }
}

// --- Drift contra packages/shared ----------------------------------------
const sharedEntry = join(root, 'packages/shared/dist/deska-actions.js')
if (existsSync(sharedEntry)) {
  try {
    const shared = await import(pathToFileURL(sharedEntry).href)
    const expected = shared.DESKA_ACTIONS
    const actual = agent?.actions ?? []
    if (Array.isArray(expected)) {
      const expectedNames = expected.map((action) => action.name)
      const actualNames = actual.map((action) => action.name)
      if (expectedNames.join(',') !== actualNames.join(',')) {
        fail(`deska-actions.ts y panel.json no coinciden. shared: [${expectedNames}] · panel.json: [${actualNames}]`)
      }
      for (const action of expected) {
        const local = actual.find((candidate) => candidate.name === action.name)
        if (local && local.description !== action.description) {
          fail(`la descripción de "${action.name}" difiere entre deska-actions.ts y panel.json`)
        }
      }
    }
  } catch (error) {
    warn(`no pude comparar con packages/shared/dist (${error.message})`)
  }
} else {
  warn('packages/shared/dist no existe: salteo la comparación de drift (corré pnpm build)')
}

// --- Salida ---------------------------------------------------------------
const actionCount = Array.isArray(agent?.actions) ? agent.actions.length : 0
for (const message of warnings) console.warn(`[check:panel] warn  ${message}`)

if (problems.length > 0) {
  console.error(`\n[check:panel] ${problems.length} problema(s) en panel.json:\n`)
  for (const message of problems) console.error(`  ✗ ${message}`)
  console.error('')
  process.exit(1)
}

console.log(
  `[check:panel] OK — id "${manifest.id}" · sdk ${sdk} · ${actionCount} acciones · ` +
    `permissions [${permissions.join(', ')}]`,
)
