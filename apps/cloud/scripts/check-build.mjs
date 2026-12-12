import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const distDir = resolve(scriptDir, '..', 'dist')

const requiredFiles = ['index.js', 'create-app.js']
const missing = requiredFiles.filter((file) => !existsSync(join(distDir, file)))

if (missing.length > 0) {
  console.error(
    `[check-build] Missing required build artifacts in ${distDir}: ${missing.join(', ')}`,
  )
  process.exit(1)
}

const leakedEnvFiles = []

function scanDir(currentDir) {
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = join(currentDir, entry.name)
    if (entry.isDirectory()) {
      scanDir(fullPath)
      continue
    }
    if (entry.name === '.env' || entry.name.startsWith('.env.')) {
      leakedEnvFiles.push(fullPath)
    }
  }
}

scanDir(distDir)

if (leakedEnvFiles.length > 0) {
  console.error(
    `[check-build] Refusing build with .env files inside dist/: ${leakedEnvFiles.join(', ')}`,
  )
  process.exit(1)
}

console.log('[check-build] dist/index.js and dist/create-app.js verified; no .env files in dist/.')
