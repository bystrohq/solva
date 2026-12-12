import { AlertCircle, ArrowRight, Check, Loader2, Sparkles, Store, X } from 'lucide-react'
import type { PipelineStepId, PipelineStepState } from '../lib/model'
import { recommendedMlItems, useStore } from '../lib/store'
import { Button, IconButton, cx } from './ui'

const STEPS: ReadonlyArray<{ id: PipelineStepId; label: string }> = [
  { id: 'vision', label: 'Visión y recortes' },
  { id: 'comps', label: 'Comparables web' },
  { id: 'channels', label: 'Neto ML vs Mano a mano' },
  { id: 'ready', label: 'Listo para publicar' },
]

/** Barra compacta de progreso del pipeline agéntico post-escaneo. */
export default function AgentPipelineBar() {
  const { state, commands } = useStore()
  const pipeline = state.pipeline
  if (!pipeline) return null

  const recommended = recommendedMlItems(state)
  const publishingBatch = state.busy.includes('publish:batch')

  const progressText =
    pipeline.steps.vision === 'active'
      ? 'Identificando objetos en la foto…'
      : pipeline.total > 0
        ? pipeline.active
          ? `Tasando ${pipeline.completed} de ${pipeline.total}`
          : pipeline.completed > 0
            ? `${pipeline.completed} de ${pipeline.total} tasados`
            : 'Sin tasación automática'
        : 'Procesando escaneo…'

  return (
    <section
      aria-label="Progreso del agente"
      aria-live="polite"
      className="rise shrink-0 rounded-[20px] bg-card px-3.5 py-2.5 shadow-panel"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cx(
              'grid size-7 shrink-0 place-items-center rounded-full',
              pipeline.active ? 'bg-accent-soft text-ink' : 'bg-good-soft text-good',
            )}
          >
            {pipeline.active ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
          </span>
          <span className="num truncate text-[13px] font-semibold text-ink">{progressText}</span>
        </div>

        <ol className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {STEPS.map((step) => {
            const stepState = pipeline.steps[step.id]
            return (
              <li
                key={step.id}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium leading-none transition-colors duration-150',
                  stepTone(stepState),
                )}
              >
                <StepIcon state={stepState} />
                <span>{step.label}</span>
              </li>
            )
          })}
        </ol>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {!pipeline.active ? (
            recommended.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={publishingBatch}
                onClick={() => void commands.publishRecommended()}
              >
                {publishingBatch ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Store className="size-3.5" />
                )}
                {publishingBatch
                  ? 'Publicando…'
                  : `Publicar recomendados (${recommended.length})`}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => commands.setTab('sales')}>
                Ir a Ventas
                <ArrowRight className="size-3.5" />
              </Button>
            )
          ) : null}
          <IconButton
            label="Cerrar barra de progreso"
            className="size-8!"
            onClick={commands.dismissPipeline}
          >
            <X className="size-4" />
          </IconButton>
        </div>
      </div>
    </section>
  )
}

function stepTone(state: PipelineStepState): string {
  if (state === 'done') return 'bg-good-soft text-good'
  if (state === 'active') return 'bg-accent-soft text-ink'
  if (state === 'error') return 'bg-bad-soft text-bad'
  return 'bg-paper-2 text-faint'
}

function StepIcon({ state }: { state: PipelineStepState }) {
  if (state === 'done') return <Check className="size-3.5 shrink-0" strokeWidth={2.6} />
  if (state === 'active') return <Loader2 className="size-3.5 shrink-0 animate-spin" />
  if (state === 'error') return <AlertCircle className="size-3.5 shrink-0" />
  return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-faint" />
}
