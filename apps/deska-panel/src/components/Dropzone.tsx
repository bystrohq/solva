import { AlertCircle, ArrowRight, Check, ImagePlus, Loader2, Plug } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { DEMO_PHOTO_URL } from '../lib/constants'
import { isImageFile, MAX_IMAGE_BYTES } from '../lib/media'
import { useStore } from '../lib/store'
import RoomMarketPicker from './RoomMarketPicker'
import { Button, cx } from './ui'

const STEPS = [
  { title: 'Sacá una foto', body: 'Del living, del garage, de lo que quieras vaciar.' },
  { title: 'Mirá objetos y precios', body: 'Marcamos cada cosa y estimamos cuánto vale usada.' },
  { title: 'Elegí dónde vender', body: 'Mercado Libre o mano a mano, con lo que te queda a la vista.' },
]

function fileProblem(file: File): string | null {
  if (!isImageFile(file)) {
    return `“${file.name}” no es una imagen. Probá con una foto JPG, PNG o WEBP.`
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const megabytes = (file.size / (1024 * 1024)).toFixed(1).replace('.', ',')
    return `La foto pesa ${megabytes} MB y el máximo son 8 MB. Mandala en menor tamaño.`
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

  const submit = (file: File | undefined) => {
    if (!file || scanning) return
    const problem = fileProblem(file)
    setError(problem)
    if (!problem) void commands.uploadPhoto(file)
  }

  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-y-auto p-3"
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
      <article className="rise mx-auto flex w-full max-w-[1040px] shrink-0 grow flex-col overflow-hidden rounded-[16px] border border-line bg-card shadow-panel">
        <div className="grid flex-1 min-[760px]:grid-cols-[1fr_1.02fr]">
          <div className="flex flex-col justify-center px-6 py-5">
            <p className="label">Tu cuarto, puesto en venta</p>
            <h2 className="display mt-2 text-[36px] leading-[1.02]">
              Una foto,
              <br />y todo tiene{' '}
              <span className="bg-[linear-gradient(transparent_62%,color-mix(in_srgb,var(--vt-accent)_65%,transparent)_62%)] px-0.5">
                precio
              </span>
              .
            </h2>
            <p className="mt-2.5 max-w-[36ch] text-[12.5px] leading-relaxed text-muted">
              Subí cómo está hoy. Te decimos qué se puede vender y cuánta plata te queda de
              verdad.
            </p>
            <ol className="mt-4 border-t border-line">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3 border-b border-line py-2.5">
                  <span className="display num w-4 shrink-0 text-[22px] leading-none text-faint">
                    {index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-semibold leading-tight">
                      {step.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                      {step.body}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-col gap-2 border-t border-line bg-paper/70 p-3 min-[760px]:border-l min-[760px]:border-t-0">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={scanning}
              className={cx(
                'group flex min-h-[220px] flex-1 flex-col items-center justify-center gap-2.5 rounded-[12px] border-2 border-dashed p-5 text-center transition-colors',
                over
                  ? 'border-ink bg-accent-soft'
                  : 'dashed-frame border-line-strong hover:border-ink hover:bg-accent-soft/40',
                scanning && 'scanning',
              )}
            >
              <span
                className={cx(
                  'grid size-14 place-items-center rounded-full bg-accent text-accent-ink shadow-panel transition-transform',
                  over ? 'scale-110' : 'group-hover:scale-105',
                )}
              >
                {scanning ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : (
                  <ImagePlus className="size-6" strokeWidth={2} />
                )}
              </span>
              <span className="display text-[22px] leading-tight">
                {scanning ? 'Mirando tu foto…' : over ? 'Soltala acá' : 'Arrastrá tu foto acá'}
              </span>
              <span className="rounded-[9px] bg-ink px-3.5 py-2 text-[12px] font-semibold text-paper">
                Elegir foto
              </span>
              <span className="text-[10.5px] text-muted">Una imagen de hasta 8 MB</span>
            </button>

            {error ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-[9px] border border-bad/30 bg-bad-soft px-2.5 py-2 text-[11px] leading-snug text-bad"
              >
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            ) : null}

            <button
              type="button"
              onClick={() => void commands.loadDemoPhoto()}
              disabled={scanning}
              className="flex items-center gap-3 rounded-[12px] border border-line bg-card p-2 text-left transition-colors hover:border-ink"
            >
              <img
                src={DEMO_PHOTO_URL}
                alt=""
                className="h-11 w-[58px] shrink-0 rounded-[7px] border border-line object-cover"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-semibold leading-tight">
                  Usar foto de ejemplo
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-muted">
                  Es una ilustración, para probar sin subir nada.
                </span>
              </span>
              <ArrowRight className="mr-1 size-4 shrink-0 text-muted" />
            </button>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5">
          <RoomMarketPicker />
          {ml.connected ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-good">
              <Check className="size-3.5" strokeWidth={3} />
              Mercado Libre conectado
            </span>
          ) : (
            <Button variant="secondary" onClick={() => void commands.connectMl()}>
              <Plug className="size-3.5" /> Conectar Mercado Libre
            </Button>
          )}
        </footer>
      </article>

      {onBrowse && itemCount > 0 ? (
        <div className="mt-2 text-center">
          <button
            type="button"
            onClick={onBrowse}
            className="text-[11px] font-semibold text-muted underline decoration-dotted underline-offset-2 hover:text-ink"
          >
            Ver la lista de {itemCount} {itemCount === 1 ? 'objeto' : 'objetos'} sin foto
          </button>
        </div>
      ) : null}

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
