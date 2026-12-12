/** Helpers de imagen que corren en el navegador. */

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024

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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('La imagen no se pudo abrir.'))
    image.src = src
  })
}

export async function imageSize(src: string): Promise<{ width: number; height: number }> {
  const image = await loadImage(src)
  return { width: image.naturalWidth || 1200, height: image.naturalHeight || 900 }
}

/** Saca el prefijo `data:image/jpeg;base64,` para el endpoint de escaneo. */
export function dataUrlToBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(',')
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
}

/** Bytes reales que ocupa el base64 (antes de decodificar). */
export function dataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma < 0) return dataUrl.length
  const base64 = dataUrl.slice(comma + 1)
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.floor((base64.length * 3) / 4) - padding
}

const CLOUD_IMAGE_MAX_BYTES = 2_600_000
const CLOUD_IMAGE_MAX_DIMENSION = 1600

/**
 * Achica la foto antes de mandarla al API cloud (límite de body de Vercel ~4.5 MB
 * y el endpoint acepta hasta 3 MB decodificados). Mantiene la foto original para
 * mostrar; sólo se comprime la copia que viaja.
 */
export async function compressImageDataUrl(
  src: string,
  options: { maxBytes?: number; maxDimension?: number } = {},
): Promise<string> {
  const maxBytes = options.maxBytes ?? CLOUD_IMAGE_MAX_BYTES
  const maxDimension = options.maxDimension ?? CLOUD_IMAGE_MAX_DIMENSION
  if (!src.startsWith('data:image/')) return src

  const image = await loadImage(src)
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height
  if (!width || !height) return src
  if (dataUrlByteLength(src) <= maxBytes && Math.max(width, height) <= maxDimension) return src

  const scale = Math.min(1, maxDimension / Math.max(width, height))
  let targetWidth = Math.max(1, Math.round(width * scale))
  let targetHeight = Math.max(1, Math.round(height * scale))

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight
    const context = canvas.getContext('2d')
    if (!context) return src
    context.drawImage(image, 0, 0, targetWidth, targetHeight)

    for (const quality of [0.85, 0.75, 0.65, 0.55]) {
      const compressed = canvas.toDataURL('image/jpeg', quality)
      if (dataUrlByteLength(compressed) <= maxBytes) return compressed
    }

    targetWidth = Math.max(1, Math.round(targetWidth * 0.75))
    targetHeight = Math.max(1, Math.round(targetHeight * 0.75))
  }

  return src
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/')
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
  const image = await loadImage(photo.src)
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
