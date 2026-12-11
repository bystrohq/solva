/**
 * Genera los PNG del manifest desde el logo oficial (`icon.svg`).
 *
 * El logo vive en `apps/deska-panel/icon.svg` y es la única fuente: si cambia,
 * corré `pnpm --filter @vendetodo/web icons` y commiteá los PNG.
 *
 * - `any`: el logo tal cual, cuadrado (Android lo recorta con su forma).
 * - `maskable`: el logo achicado sobre fondo de acento, porque Android recorta
 *   hasta el 20% de cada lado y el borde de la V se comería.
 * - `apple-touch-icon`: 180 px opaco, iOS no respeta transparencias.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const publicDir = join(root, 'public')
const source = join(root, '..', 'deska-panel', 'icon.svg')
const accent = '#ffd43b'

const svg = readFileSync(source)

async function render(size) {
  return sharp(svg, { density: Math.max(72, Math.round((size / 64) * 96)) })
    .resize(size, size, { fit: 'contain', background: accent })
    .png()
    .toBuffer()
}

async function write(name, size, { maskable = false, opaque = false } = {}) {
  const file = join(publicDir, name)
  if (maskable) {
    // 78% del lienzo: deja aire suficiente para el recorte circular de Android.
    const inner = Math.round(size * 0.78)
    const offset = Math.round((size - inner) / 2)
    const mark = await render(inner)
    await sharp({
      create: { width: size, height: size, channels: 4, background: accent },
    })
      .composite([{ input: mark, top: offset, left: offset }])
      .png()
      .toFile(file)
  } else {
    const buffer = await render(size)
    if (opaque) {
      await sharp(buffer).flatten({ background: accent }).png().toFile(file)
    } else {
      await sharp(buffer).png().toFile(file)
    }
  }
  console.log(`[web] ${name}`)
}

await write('icon-192.png', 192)
await write('icon-512.png', 512)
await write('icon-maskable-192.png', 192, { maskable: true })
await write('icon-maskable-512.png', 512, { maskable: true })
await write('apple-touch-icon.png', 180, { opaque: true })
