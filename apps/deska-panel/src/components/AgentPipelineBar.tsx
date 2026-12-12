import { AlertCircle, ArrowRight, Check, Loader2, Sparkles, Store, X } from 'lucide-react'
import { useMemo } from 'react'
import type { PipelineStepId, PipelineStepState } from '../lib/model'
import { recommendedMlItems, useStore } from '../lib/store'
import { Button, Dot, IconButton, cx } from './ui'

const STEPS: { id: PipelineStepId; label: string }[] = [
  { id: 'vision', label: 'Visión y recortes' },
  { id: 'comps', label: 'Comparables web' },
  { id: 'channels', label: 'Neto ML vs Mano a mano' },
  { id: 'ready', label: 'Listo para publicar' },
]

const STEP_TONE: Record<PipelineStepState, string> = {
  done: 'bg-good-soft text-good',
  active: 'bg-accent-soft text-ink',
  pending: 'bg-paper-2 text-muted',
  error: 'bg-bad-soft text-bad',
}

/** Barra de progreso del pipeline automático de agentes tras escanear una foto. */
export default function AgentPipelineBar() {
  const { state, commands } = useStore()
  const pipeline = state.pipeline
  const recommended = useMemo(() => recommendedMlItems(state), [state])
  const publishingBatch = state.busy.includes('publish:batch')

  if (!pipeline) return null

  const summary =
    pipeline.steps.vision === 'active'
      ? 'Analizando la foto…'
      : pipeline.steps.vision === 'error'
        ? 'No pudimos analizar la foto'
        : pipeline.total > 0
          ? pipeline.active
            ? `${pipeline.completed} de ${pipeline.total} tasados`
            : pipeline.completed > 0
              ? `${pipeline.completed} de ${pipeline.total} listos`
              : 'Sin comparables automáticos'
          : 'Escaneo completo'

  return (
    <section
      aria-label="Progreso del pipeline de agentes"
      aria-live="polite"
      className="rise rounded-[20px] bg-card px-3.5 py-2.5 shadow-panel"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-muted" strokeWidth={2.2} />
          <span className="truncate text-[14px] font-semibold">Equipo de agentes</span>
          <span className="num truncate text-[13px] text-muted">{summary}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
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

      <ol className="m-0 mt-2 flex list-none flex-wrap items-center gap-1.5 p-0">
        {STEPS.map((step) => {
          const stepState = pipeline.steps[step.id]
          return (
            <li
              key={step.id}
              aria-current={stepState === 'active' ? 'step' : undefined}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-medium leading-none transition-colors duration-150',
                STEP_TONE[stepState],
              )}
            >
              <StepIcon state={stepState} />
              <span>{step.label}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function StepIcon({ state }: { state: PipelineStepState }) {
  if (state === 'done') return <Check className="size-3.5 shrink-0" strokeWidth={2.6} />
  if (state === 'active') return <Loader2 className="size-3.5 shrink-0 animate-spin" strokeWidth={2.4} />
  if (state === 'error') return <AlertCircle className="size-3.5 shrink-0" strokeWidth={2.4} />
  return <Dot className="shrink-0 bg-faint" />
}
