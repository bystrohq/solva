import { Camera, ImageUp, Loader2, Maximize2, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { PhotoState } from '../lib/model'
import { useStore } from '../lib/store'
import PhotoBoxes from './PhotoBoxes'
import { usePhotoViewer } from './PhotoViewer'
import RoomItemRail from './RoomItemRail'
import { cx } from './ui'

const TOOL =
  'grid h-9 min-w-9 place-items-center rounded-full px-2.5 text-white transition-[background-color,transform] duration-150 hover:bg-white/20 active:scale-90 disabled:opacity-40'

/** Foto del cuarto con las cajas editables y el riel de recortes. */
export default function PhotoStage({ photo }: { photo: PhotoState }) {
  const { state, commands } = useStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const openViewer = usePhotoViewer()
  const [confirmRescan, setConfirmRescan] = useState(false)
  const { items, activeItemId } = state.snapshot
  const scanning = state.busy.includes('scan')
  const ratio = photo.width / Math.max(1, photo.height)

  const hasWork =
    Object.values(state.decisions).some((decision) => decision !== 'pending') ||
    items.some((item) => item.status === 'published' || item.status === 'sold')

  useEffect(() => {
    if (!confirmRescan) return
    const timer = setTimeout(() => setConfirmRescan(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmRescan])

  const rescan = () => {
    if (hasWork && !confirmRescan) {
      setConfirmRescan(true)
      return
    }
    setConfirmRescan(false)
    void commands.rescan()
  }

  return (
    <section
      data-photo-column
      className="flex min-w-0 flex-col gap-3 min-[640px]:-m-1 min-[640px]:min-h-0 min-[640px]:scroll-area min-[640px]:[container-type:size]"
    >
      {/* En dos columnas la foto deja asomar la primera fila de objetos; el resto se ve bajando. */}
      <div
        className="flex shrink-0 justify-center"
        style={{ '--ratio': ratio } as CSSProperties}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          const file = event.dataTransfer.files[0]
          if (!file) return
          event.preventDefault()
          void commands.uploadPhoto(file)
        }}
      >
        <div
          className="relative isolate w-full max-w-[calc(56vh*var(--ratio))] min-[640px]:w-[min(100cqw,calc((100cqh-108px)*var(--ratio)))] min-[640px]:max-w-none"
          style={{ aspectRatio: `${photo.width} / ${photo.height}` }}
        >
          <img
            src={photo.src}
            alt={
              photo.source === 'demo'
                ? 'Ilustración de ejemplo de un living'
                : 'Tu foto del cuarto'
            }
            draggable={false}
            className="absolute inset-0 size-full select-none rounded-[18px] shadow-panel"
          />
          <PhotoBoxes activeId={activeItemId} />

          {state.pipeline?.active || scanning ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[18px]"
            >
              <div className="scanning absolute inset-0 opacity-70" />
              <div className="absolute inset-x-0 top-0 h-px bg-accent/60" />
            </div>
          ) : null}

          <div
            role="toolbar"
            aria-label="Foto del cuarto"
            className="absolute right-2 top-2 z-[125] flex items-center gap-0.5 rounded-full bg-black/45 p-0.5 backdrop-blur-md"
          >
            <button
              type="button"
              aria-label="Ampliar foto"
              title="Ampliar foto"
              onClick={() => openViewer(null)}
              className={TOOL}
            >
              <Maximize2 className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Sacar otra foto con la cámara"
              title="Sacar otra foto con la cámara"
              onClick={commands.openCamera}
              className={TOOL}
            >
              <Camera className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Cambiar foto"
              title="Cambiar foto"
              onClick={() => inputRef.current?.click()}
              className={TOOL}
            >
              <ImageUp className="size-4" />
            </button>
            <button
              type="button"
              aria-label={confirmRescan ? '¿Reemplazar la lista?' : 'Volver a detectar'}
              title="Vuelve a buscar objetos en la foto. Reemplaza la lista actual."
              onClick={rescan}
              disabled={scanning}
              className={cx(TOOL, 'gap-1.5 text-[13px] font-semibold', confirmRescan && 'bg-accent text-accent-ink hover:bg-accent')}
            >
              <RefreshCw className="size-4" />
              {confirmRescan ? '¿Reemplazar la lista?' : null}
            </button>
            <button
              type="button"
              aria-label="Quitar foto"
              title="Quitar foto"
              onClick={commands.clearPhoto}
              className={TOOL}
            >
              <Trash2 className="size-4" />
            </button>
          </div>

          {photo.source === 'demo' ? (
            <span className="pointer-events-none absolute bottom-2 left-2 z-[120] rounded-full bg-black/45 px-2.5 py-1 text-[13px] font-medium text-white backdrop-blur-md">
              Ilustración de ejemplo
            </span>
          ) : null}
          {scanning ? (
            <div className="scanning fade absolute inset-0 z-[130] grid place-items-center rounded-[18px] bg-black/25">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-2 text-[14px] font-semibold text-paper">
                <Loader2 className="size-4 animate-spin" /> Buscando objetos…
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <RoomItemRail />

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void commands.uploadPhoto(file)
          event.target.value = ''
        }}
      />
    </section>
  )
}
