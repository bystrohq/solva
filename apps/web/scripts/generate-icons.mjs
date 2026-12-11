/**
 * Genera los PNG del manifest desde el logo oficial (`public/icon.svg`).
 *
 * - `any`: el ícono Accent tal cual (Android lo recorta con su forma).
 * - `maskable`: fondo de acento a sangre (sin esquinas redondeadas) y la marca
 *   al ~64% centrada, adentro de la zona segura del 80% que recorta Android.
 * - `apple-touch-icon`: 180 px opaco, iOS no respeta transparencias.
 *
 * Si cambia el logo, corré `pnpm --filter @vendetodo/web icons` y commiteá los
 * PNG. La fuente es el SVG de esta app: el panel de Deska mantiene el suyo.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const publicDir = join(root, 'public')
const source = join(publicDir, 'icon.svg')
const accent = '#ffd43b'
const ink = '#13120e'

const svg = readFileSync(source)

/** Marca suelta (sin caja) sobre un lienzo cuadrado, para el maskable. */
const MASK_SCALE = 0.64 / (39 / 64) // la marca ocupa 39/64 del viewBox original

const maskableSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" fill="${accent}"/>
  <g transform="translate(32 32) scale(${MASK_SCALE.toFixed(4)}) translate(-32 -32)">
    <path d="M12.5 32 V20 C12.5 15.858 15.858 12.5 20 12.5 H32 V20.5 A11.5 11.5 0 0 0 20.5 32 Z" fill="${ink}"/>
    <path d="M51.5 32 V44 C51.5 48.142 48.142 51.5 44 51.5 H32 V43.5 A11.5 11.5 0 0 0 43.5 32 Z" fill="${ink}"/>
    <circle cx="32" cy="32" r="7.2" fill="${ink}"/>
  </g>
</svg>`

async function render(input, size) {
  return sharp(input, { density: Math.max(72, Math.round((size / 64) * 96)) })
    .resize(size, size, { fit: 'contain', background: accent })
    .png()
    .toBuffer()
}

async function write(name, size, { maskable = false, opaque = false } = {}) {
  const file = join(publicDir, name)
  if (maskable) {
    // Sharp no acepta SVG desde memoria de forma confiable: va por archivo.
    const dir = mkdtempSync(join(tmpdir(), 'vt-icons-'))
    const sourceFile = join(dir, 'maskable.svg')
    writeFileSync(sourceFile, maskableSvg)
    const buffer = await render(sourceFile, size)
    await sharp(buffer).png().toFile(file)
  } else {
    const buffer = await render(svg, size)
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
