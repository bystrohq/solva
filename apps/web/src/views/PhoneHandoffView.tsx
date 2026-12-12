import { Camera, Check, ImageUp, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { resolvePhoneUploadUrl } from '../lib/handoff'

async function compressToJpegBase64(file: File): Promise<{ imageBase64: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file)
  const maxSide = 1600
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new Error('No pudimos procesar la foto.')
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
  const comma = dataUrl.indexOf(',')
  return {
    imageBase64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
    mimeType: 'image/jpeg',
  }
}

export default function PhoneHandoffView({
  token,
  handoffApiParam,
}: {
  token: string
  handoffApiParam: string | null
}) {
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setStatus('sending')
    setError(null)
    try {
      const payload = await compressToJpegBase64(file)
      const response = await fetch(resolvePhoneUploadUrl(token, handoffApiParam), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
        throw new Error(body?.error?.message ?? 'No pudimos enviar la foto.')
      }
      setStatus('sent')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos enviar la foto.')
      setStatus('error')
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-paper px-6 py-10 text-center text-ink">
      <div className="w-full max-w-[360px] space-y-6 rounded-3xl bg-card p-6 shadow-panel">
        <div className="mx-auto grid size-14 place-items-center rounded-full bg-accent text-accent-ink">
          {status === 'sent' ? (
            <Check className="size-7" strokeWidth={2.5} />
          ) : status === 'sending' ? (
            <Loader2 className="size-7 animate-spin" />
          ) : (
            <Camera className="size-7" />
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-[20px] font-semibold tracking-tight">
            {status === 'sent'
              ? '¡Foto enviada!'
              : status === 'sending'
                ? 'Enviando foto…'
                : 'Sacá la foto desde tu celu'}
          </h1>
          <p className="text-[14px] leading-snug text-muted">
            {status === 'sent'
              ? 'Ya podés volver a tu compu.'
              : 'La foto va a aparecer directo en tu escritorio.'}
          </p>
        </div>

        {error ? (
          <p className="rounded-xl bg-bad-soft px-3 py-2 text-[13px] font-medium text-bad">{error}</p>
        ) : null}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            disabled={status === 'sending'}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-[15px] font-semibold text-accent-ink transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.98] disabled:opacity-60"
          >
            <Camera className="size-5" />
            {status === 'sent' ? 'Sacar otra foto' : 'Abrir cámara'}
          </button>
          <button
            type="button"
            disabled={status === 'sending'}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-paper-2 px-5 text-[14px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))] active:scale-[0.98] disabled:opacity-60"
          >
            <ImageUp className="size-4" />
            Elegir de la galería
          </button>
        </div>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          void handleFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          void handleFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </div>
  )
}
