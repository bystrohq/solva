/** Helpers de imagen que corren en el navegador. */

import type { PhotoState } from './model'

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024

const AGENT_PHOTO_MAX_SIDE = 1600
const AGENT_PHOTO_QUALITY = 0.85

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('No pude leer la imagen.'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('No pude leer la imagen.'))
    reader.readAsDataURL(file)
  })
}

export function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () =>
      resolve({ width: image.naturalWidth || 1200, height: image.naturalHeight || 900 })
    image.onerror = () => reject(new Error('La imagen no se pudo abrir.'))
    image.src = src
  })
}

/** Saca el prefijo `data:image/jpeg;base64,` para el endpoint de escaneo. */
export function dataUrlToBase64(dataUrl: string): string {
  const index = dataUrl.indexOf(',')
  return index >= 0 ? dataUrl.slice(index + 1) : dataUrl
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/')
}

/** Data URL (`data:image/jpeg;base64,…`) → Blob, sin pasar por red. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  const header = comma >= 0 ? dataUrl.slice(0, comma) : ''
  const body = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? 'application/octet-stream'
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Blob([bytes], { type: mime })
}

/**
 * Convierte el Blob que entrega Deska (`format: "deska-image"`) en el mismo
 * `PhotoState` que produce la subida: JPEG ≤ 1600 px en data URL, para que la
 * foto se persista en `deska.storage` y no quede un `blob:` muerto al recargar.
 * Devuelve null fuera del navegador o si la imagen no se puede leer.
 */
export async function photoFromBlob(
  blob: Blob,
  name = 'foto-deska.jpg',
): Promise<PhotoState | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null
  if (!blob.type.startsWith('image/')) return null
  const url = URL.createObjectURL(blob)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('No pude abrir la foto del agente.'))
      element.src = url
    })
    const naturalWidth = image.naturalWidth || image.width
    const naturalHeight = image.naturalHeight || image.height
    if (!naturalWidth || !naturalHeight) return null
    const scale = Math.min(1, AGENT_PHOTO_MAX_SIDE / Math.max(naturalWidth, naturalHeight))
    const width = Math.max(1, Math.round(naturalWidth * scale))
    const height = Math.max(1, Math.round(naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    // JPEG no tiene alfa: sin fondo blanco un PNG transparente queda negro.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const src = canvas.toDataURL('image/jpeg', AGENT_PHOTO_QUALITY)
    if (!src.startsWith('data:image/jpeg')) return null
    return { src, name, width, height, source: 'upload', addedAt: new Date().toISOString() }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Recorta el bbox de la foto y descarga un JPG. Es el "recorte real" que va al
 * kit de Facebook/WhatsApp: sale de la foto subida, no de una imagen generada.
 */
export async function downloadCrop(
  photo: { src: string; width: number; height: number },
  bbox: { x: number; y: number; w: number; h: number },
  filename: string,
): Promise<boolean> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('No pude abrir la foto.'))
    element.src = photo.src
  })
  const sx = Math.round(bbox.x * image.naturalWidth)
  const sy = Math.round(bbox.y * image.naturalHeight)
  const sw = Math.max(1, Math.round(bbox.w * image.naturalWidth))
  const sh = Math.max(1, Math.round(bbox.h * image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = sw
  canvas.height = sh
  const context = canvas.getContext('2d')
  if (!context) return false
  context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) return false
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2_000)
  return true
}
