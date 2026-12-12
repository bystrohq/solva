import { AlertCircle, Camera, Check, ImagePlus, Loader2, UserRound } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { isCameraSupported } from '../lib/camera'
import { isImageFile, MAX_IMAGE_BYTES } from '../lib/media'
import { useStore } from '../lib/store'
import RoomMarketPicker from './RoomMarketPicker'
import { Button, cx } from './ui'

function fileProblem(file: File): string | null {
  if (!isImageFile(file)) {
    return `“${file.name}” no es una imagen. Probá con JPG, PNG o WEBP.`
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const megabytes = (file.size / (1024 * 1024)).toFixed(1).replace('.', ',')
    return `La foto pesa ${megabytes} MB y el máximo es 8 MB.`
  }
  return null
}

/** Portada del cuarto cuando todavía no hay foto. */
export default function Dropzone({ onBrowse }: { onBrowse?: () => void }) {
  const { state, commands } = useStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const scanning = state.busy.includes('scan')
  const { ml } = state.snapshot
  const itemCount = state.snapshot.items.length
  const [canUseCamera] = useState(isCameraSupported)

  const submit = (file: File | undefined) => {
    if (!file || scanning) return
    const problem = fileProblem(file)
    setError(problem)
    if (!problem) void commands.uploadPhoto(file)
  }

  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  const pick = () => {
    if (!scanning) inputRef.current?.click()
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-3"
      onDragOver={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        setOver(false)
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setOver(false)
        submit(event.dataTransfer.files[0])
      }}
    >
      {/* Toda el área abre el selector con el mouse; con teclado se usa el botón. */}
      <div
        onClick={pick}
        className={cx(
          'group flex min-h-[180px] flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center transition-colors duration-200',
          over ? 'bg-accent-soft' : 'bg-card hover:bg-[color-mix(in_srgb,var(--solva-card)_96%,var(--solva-ink))]',
          scanning && 'scanning',
        )}
      >
        <span
          className={cx(
            'grid size-11 place-items-center rounded-full bg-accent text-accent-ink transition-transform duration-200',
            over ? 'scale-110' : 'group-hover:scale-105',
          )}
        >
          {scanning ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <ImagePlus className="size-5" strokeWidth={2} />
          )}
        </span>
        <div aria-live="polite">
          <p className="text-[16px] font-semibold">
            {scanning
              ? 'Mirando tu foto…'
              : over
                ? 'Soltala acá'
                : canUseCamera
                  ? 'Mostranos tu cuarto'
                  : 'Arrastrá una foto de tu cuarto'}
          </p>
          <p className="mt-0.5 text-[13px] text-muted">
            {scanning
              ? 'Un momento'
              : canUseCamera
                ? 'Abrí la cámara o arrastrá una foto acá'
                : 'Te decimos qué vender y cuánto te queda'}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {canUseCamera ? (
            <Button
              variant="primary"
              disabled={scanning}
              title="Detecta los objetos en vivo mientras apuntás"
              onClick={(event) => {
                event.stopPropagation()
                commands.openCamera()
              }}
            >
              <Camera className="size-4" /> Abrir cámara
            </Button>
          ) : null}
          <Button
            variant={canUseCamera ? 'secondary' : 'primary'}
            disabled={scanning}
            title="JPG, PNG o WEBP, hasta 8 MB"
            onClick={(event) => {
              event.stopPropagation()
              pick()
            }}
          >
            Elegir foto
          </Button>
          <Button
            variant="ghost"
            disabled={scanning}
            onClick={(event) => {
              event.stopPropagation()
              void commands.loadDemoPhoto()
            }}
          >
            Ejemplo
          </Button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="pop flex shrink-0 items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-[14px] leading-snug text-bad"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <RoomMarketPicker />
        {onBrowse && itemCount > 0 ? (
          <button
            type="button"
            onClick={onBrowse}
            className="text-[13px] font-medium text-muted transition-colors hover:text-ink"
          >
            Ver {itemCount} {itemCount === 1 ? 'objeto' : 'objetos'} sin foto
          </button>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          {state.mode === 'live' && ml.connected ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-good">
              <Check className="size-4" strokeWidth={3} />
              Mercado Libre conectado
            </span>
          ) : null}
          <a
            href="/cuenta"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-paper-2 px-3.5 text-[13px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))] active:scale-[0.97]"
          >
            <UserRound className="size-4 text-muted" />
            Mi cuenta ML
          </a>
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          submit(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </div>
  )
}
