import { ImageUp, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { PhotoState } from '../lib/model'
import { useStore } from '../lib/store'
import PhotoBoxes from './PhotoBoxes'
import RoomItemRail from './RoomItemRail'
import { Button, IconButton } from './ui'

/** Foto del cuarto con las cajas editables y el riel de recortes. */
export default function PhotoStage({ photo }: { photo: PhotoState }) {
  const { state, commands } = useStore()
  const inputRef = useRef<HTMLInputElement>(null)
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
    <section className="flex min-w-0 flex-col gap-2 min-[760px]:min-h-0">
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="display text-[18px] leading-none">Tu cuarto</h2>
        <span className="num text-[11px] text-muted">
          {items.length} {items.length === 1 ? 'objeto' : 'objetos'}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="quiet" size="sm" onClick={() => inputRef.current?.click()}>
            <ImageUp className="size-3.5" /> Cambiar foto
          </Button>
          <Button
            variant={confirmRescan ? 'primary' : 'quiet'}
            size="sm"
            onClick={rescan}
            disabled={scanning}
            title="Vuelve a buscar objetos en la foto. Reemplaza la lista actual."
          >
            <RefreshCw className="size-3.5" />
            {confirmRescan ? '¿Reemplazar la lista?' : 'Volver a detectar'}
          </Button>
          <IconButton label="Quitar foto" onClick={commands.clearPhoto} className="size-7!">
            <Trash2 className="size-3.5" />
          </IconButton>
        </div>
      </header>

      {/* En dos columnas la foto se ajusta al hueco sin perder la proporción de las cajas. */}
      <div
        className="flex items-center justify-center min-[760px]:min-h-0 min-[760px]:flex-1 min-[760px]:[container-type:size]"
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
          className="relative isolate w-full max-w-[calc(56vh*var(--ratio))] min-[760px]:w-[min(100cqw,calc(100cqh*var(--ratio)))] min-[760px]:max-w-none"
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
            className="absolute inset-0 size-full select-none rounded-[12px] shadow-panel"
          />
          <PhotoBoxes activeId={activeItemId} />
          {photo.source === 'demo' ? (
            <span className="pointer-events-none absolute bottom-1.5 left-1.5 z-[120] rounded-[6px] bg-ink/80 px-1.5 py-0.5 text-[9.5px] font-semibold text-paper">
              Ilustración de ejemplo
            </span>
          ) : null}
          {scanning ? (
            <div className="scanning absolute inset-0 z-[130] grid place-items-center rounded-[12px] bg-ink/25">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-[11px] font-semibold text-paper">
                <Loader2 className="size-3.5 animate-spin" /> Buscando objetos…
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
