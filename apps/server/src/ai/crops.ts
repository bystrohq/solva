/**
 * Real image decoding, magic-byte validation, Sharp object cropping, and safe crop reading.
 *
 * Security invariants:
 * - Never trust client-declared MIME types: inspect real magic bytes.
 * - Reject payloads exceeding MAX_IMAGE_BYTES (8 MB) with HTTP 413.
 * - Strictly confine all file reads/writes inside the configured crops directory.
 */
import { mkdir, readFile } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import sharp from 'sharp'
import { isBoundingBoxInsideFrame } from '@vendetodo/shared'
import type { BoundingBox } from '@vendetodo/shared'
import { AiHttpError } from './errors.js'

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp'

const SAFE_CROP_FILENAME_RE = /^[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/
const BASE64_DATA_URL_PREFIX_RE = /^data:image\/[A-Za-z0-9.+-]+;base64,/i
const BASE64_PAYLOAD_RE = /^[A-Za-z0-9+/]*={0,2}$/

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

/**
 * Detects real image type solely from leading magic bytes.
 * JPEG: FF D8 FF | PNG: 89 50 4E 47 | WebP: RIFF....WEBP
 */
export function detectImageMimeFromMagicBytes(buffer: Buffer): SupportedImageMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png'
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

/**
 * Decodes base64 image data (with optional data URL prefix), enforces MAX_IMAGE_BYTES,
 * and validates real magic bytes regardless of declared MIME type.
 */
export function decodeAndValidateImage(
  imageBase64: string,
  declaredMimeType?: string,
): { buffer: Buffer; mimeType: SupportedImageMime } {
  if (typeof imageBase64 !== 'string') {
    throw new AiHttpError(400, 'invalid_image', 'La imagen enviada no es válida.')
  }

  let raw = imageBase64.trim()
  if (!raw) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen está vacía.')
  }

  if (raw.startsWith('data:')) {
    if (!BASE64_DATA_URL_PREFIX_RE.test(raw)) {
      throw new AiHttpError(
        400,
        'invalid_image',
        'El encabezado data URL de la imagen no corresponde a un formato soportado.',
      )
    }
    raw = raw.replace(BASE64_DATA_URL_PREFIX_RE, '')
  }

  const cleaned = raw.replace(/\s+/g, '')
  if (!cleaned) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen base64 está vacía.')
  }

  // Fast pre-check before allocating a huge buffer in memory.
  const paddingBytes = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4) - paddingBytes
  if (estimatedBytes > MAX_IMAGE_BYTES) {
    throw new AiHttpError(
      413,
      'image_too_large',
      'La imagen supera el tamaño máximo permitido de 8 MB.',
      { maxBytes: MAX_IMAGE_BYTES, actualBytes: estimatedBytes },
    )
  }

  if (cleaned.length % 4 !== 0 || !BASE64_PAYLOAD_RE.test(cleaned)) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen no tiene codificación base64 válida.')
  }

  const buffer = Buffer.from(cleaned, 'base64')
  if (buffer.byteLength === 0) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen decodificada está vacía.')
  }

  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new AiHttpError(
      413,
      'image_too_large',
      'La imagen supera el tamaño máximo permitido de 8 MB.',
      { maxBytes: MAX_IMAGE_BYTES, actualBytes: buffer.byteLength },
    )
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer)
  if (!detectedMime) {
    throw new AiHttpError(
      400,
      'invalid_image',
      'Los bytes de la imagen no corresponden a un archivo JPEG, PNG o WebP válido.',
      declaredMimeType ? { declaredMimeType } : undefined,
    )
  }

  return { buffer, mimeType: detectedMime }
}

/**
 * Clamps normalized bounding box coordinates so x,y ∈ [0, 0.95], w,h >= 0.02,
 * and x + w <= 1, y + h <= 1 (`isBoundingBoxInsideFrame`).
 */
export function clampBoundingBox(bbox: BoundingBox): BoundingBox {
  const rawX = Number.isFinite(bbox.x) ? bbox.x : 0
  const rawY = Number.isFinite(bbox.y) ? bbox.y : 0
  const rawW = Number.isFinite(bbox.w) ? bbox.w : 0.25
  const rawH = Number.isFinite(bbox.h) ? bbox.h : 0.25

  const x = Math.round(Math.min(0.95, Math.max(0, rawX)) * 10_000) / 10_000
  const y = Math.round(Math.min(0.95, Math.max(0, rawY)) * 10_000) / 10_000

  const maxW = Math.max(0.02, Math.floor((1 - x) * 10_000) / 10_000)
  const maxH = Math.max(0.02, Math.floor((1 - y) * 10_000) / 10_000)

  const w = Math.floor(Math.min(maxW, Math.max(0.02, rawW)) * 10_000) / 10_000
  const h = Math.floor(Math.min(maxH, Math.max(0.02, rawH)) * 10_000) / 10_000

  const clamped: BoundingBox = {
    x,
    y,
    w,
    h,
    ...(bbox.label ? { label: bbox.label.slice(0, 80) } : {}),
    ...(bbox.confidence !== undefined && Number.isFinite(bbox.confidence)
      ? { confidence: Math.min(1, Math.max(0, Math.round(bbox.confidence * 1000) / 1000)) }
      : {}),
  }

  if (!isBoundingBoxInsideFrame(clamped)) {
    clamped.w = Math.max(0.02, Math.floor((1 - clamped.x) * 10_000) / 10_000)
    clamped.h = Math.max(0.02, Math.floor((1 - clamped.y) * 10_000) / 10_000)
  }

  return clamped
}

function sanitizeFileStem(fileStem: string): string {
  const cleaned = fileStem
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return cleaned || `crop-${Date.now()}`
}

function resolveInsideDir(cropsDir: string, filename: string): string {
  const baseDir = resolve(cropsDir)
  const targetPath = resolve(baseDir, filename)
  const rel = relative(baseDir, targetPath)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel !== filename) {
    throw new AiHttpError(400, 'invalid_filename', 'Nombre de archivo de recorte inválido.')
  }
  return targetPath
}

export interface CropOptions {
  cropsDir: string
  publicBaseUrl: string
  fileStem: string
}

export interface CropResult {
  filename: string
  filePath: string
  imageUrl: string
  clampedBbox: BoundingBox
}

/**
 * Extracts a REAL crop of the detected object from the original room photo using Sharp,
 * resizes within 1200x1200 JPEG (quality 85), and writes it to `cropsDir`.
 */
export async function cropObjectFromRoom(
  imageBuffer: Buffer,
  bbox: BoundingBox,
  options: CropOptions,
): Promise<CropResult> {
  let metadata: sharp.Metadata
  try {
    metadata = await sharp(imageBuffer).metadata()
  } catch {
    throw new AiHttpError(400, 'invalid_image', 'No se pudo procesar la imagen con Sharp.')
  }

  const imgWidth = metadata.width
  const imgHeight = metadata.height
  if (!imgWidth || !imgHeight || imgWidth < 1 || imgHeight < 1) {
    throw new AiHttpError(400, 'invalid_image', 'La imagen no tiene dimensiones válidas.')
  }

  const clampedBbox = clampBoundingBox(bbox)

  const left = Math.min(imgWidth - 1, Math.max(0, Math.floor(clampedBbox.x * imgWidth)))
  const top = Math.min(imgHeight - 1, Math.max(0, Math.floor(clampedBbox.y * imgHeight)))
  const maxWidth = imgWidth - left
  const maxHeight = imgHeight - top
  const width = Math.min(maxWidth, Math.max(1, Math.round(clampedBbox.w * imgWidth)))
  const height = Math.min(maxHeight, Math.max(1, Math.round(clampedBbox.h * imgHeight)))

  const baseDir = resolve(options.cropsDir)
  await mkdir(baseDir, { recursive: true })

  const filename = `${sanitizeFileStem(options.fileStem)}.jpg`
  const filePath = resolveInsideDir(baseDir, filename)

  try {
    await sharp(imageBuffer)
      .extract({ left, top, width, height })
      .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toFile(filePath)
  } catch {
    throw new AiHttpError(422, 'crop_failed', 'No se pudo recortar el objeto de la foto.')
  }

  const baseUrl = options.publicBaseUrl.replace(/\/+$/, '')
  return {
    filename,
    filePath,
    imageUrl: `${baseUrl}/api/crops/${filename}`,
    clampedBbox,
  }
}

/**
 * Saves a normalized copy of the original uploaded room photo to `cropsDir` for panel preview.
 */
export async function saveRoomSourceImage(
  imageBuffer: Buffer,
  options: CropOptions,
): Promise<{ filename: string; filePath: string; imageUrl: string }> {
  const baseDir = resolve(options.cropsDir)
  await mkdir(baseDir, { recursive: true })

  const filename = `${sanitizeFileStem(options.fileStem)}.jpg`
  const filePath = resolveInsideDir(baseDir, filename)

  try {
    await sharp(imageBuffer)
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toFile(filePath)
  } catch {
    throw new AiHttpError(400, 'invalid_image', 'No se pudo procesar la foto original de la sala.')
  }

  const baseUrl = options.publicBaseUrl.replace(/\/+$/, '')
  return {
    filename,
    filePath,
    imageUrl: `${baseUrl}/api/crops/${filename}`,
  }
}

/**
 * Safely reads a previously saved crop image from `cropsDir`.
 * Rejects path traversal, subdirectories, null bytes, and unsupported extensions.
 */
export async function readCropFile(
  cropsDir: string,
  filename: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (
    typeof filename !== 'string' ||
    filename.includes('\0') ||
    filename.includes('..') ||
    !SAFE_CROP_FILENAME_RE.test(filename)
  ) {
    return null
  }

  const baseDir = resolve(cropsDir)
  const targetPath = resolve(baseDir, filename)
  const rel = relative(baseDir, targetPath)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel !== filename) {
    return null
  }

  const ext = extname(filename).toLowerCase()
  const contentType = CONTENT_TYPES[ext]
  if (!contentType) return null

  try {
    const buffer = await readFile(targetPath)
    return { buffer, contentType }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
      return null
    }
    throw err
  }
}
