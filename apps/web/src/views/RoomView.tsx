import { ImagePlus, MousePointerClick, Plus } from 'lucide-react'
import { useState } from 'react'
import AgentPipelineBar from '../components/AgentPipelineBar'
import CompareCard from '../components/CompareCard'
import Dropzone from '../components/Dropzone'
import ItemEditor, { ItemHeader } from '../components/ItemEditor'
import PhotoStage from '../components/PhotoStage'
import RoomItemRail from '../components/RoomItemRail'
import { Button, EmptyState } from '../components/ui'
import { useStore } from '../lib/store'
import { activeItem } from '../lib/model'

export default function RoomView() {
  const { state, commands } = useStore()
  const [browsing, setBrowsing] = useState(false)
  const item = activeItem(state)
  const { items } = state.snapshot

  if (!state.photo && !browsing) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        {state.pipeline ? (
          <div className="px-3">
            <AgentPipelineBar />
          </div>
        ) : null}
        <div className="min-h-0 flex-1">
          <Dropzone onBrowse={() => setBrowsing(true)} />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto [scrollbar-gutter:stable] min-[640px]:overflow-hidden">
      {state.pipeline ? (
        <div className="shrink-0 px-3">
          <AgentPipelineBar />
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 gap-4 px-3 pb-3 min-[640px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[640px]:grid-rows-[minmax(0,1fr)] min-[880px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        {state.photo ? (
          <PhotoStage photo={state.photo} />
        ) : (
          <section className="flex min-w-0 flex-col gap-3 min-[640px]:min-h-0">
            <div className="flex min-h-[200px] flex-1 items-center justify-center rounded-[22px] bg-paper-2">
              <EmptyState
                icon={ImagePlus}
                title="Todavía no hay foto"
                body="Con una foto ves cada objeto marcado."
                action={
                  <Button variant="primary" onClick={() => setBrowsing(false)}>
                    Agregar foto
                  </Button>
                }
              />
            </div>
            <RoomItemRail />
          </section>
        )}

        <aside
          aria-label="Objeto seleccionado"
          className="flex min-w-0 flex-col min-[640px]:-my-1 min-[640px]:-ml-1 min-[640px]:-mr-3 min-[640px]:min-h-0 min-[640px]:scroll-area [&>*]:shrink-0"
        >
          {item ? (
            <div key={item.id} className="rise flex flex-col gap-3">
              <ItemHeader item={item} />
              <CompareCard item={item} />
              <ItemEditor item={item} />
            </div>
          ) : state.pipeline?.active || state.busy.includes('scan') ? (
            // Mientras la IA trabaja, la foto ya se ve y acá aparecen esqueletos:
            // la persona entiende qué está pasando sin perder de vista su imagen.
            <div className="flex flex-col gap-3" aria-live="polite" aria-busy="true">
              <div className="rounded-[22px] bg-card p-4 shadow-panel">
                <div className="flex items-center gap-3">
                  <div className="skeleton size-11 rounded-xl" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="skeleton h-4 w-3/4" />
                    <div className="skeleton h-3 w-1/3" />
                  </div>
                </div>
                <div className="skeleton mt-4 h-9 w-full rounded-xl" />
                <div className="mt-3 flex gap-2">
                  <div className="skeleton h-4 w-24" />
                  <div className="skeleton h-4 w-16" />
                </div>
              </div>
              <div className="rounded-[22px] bg-card p-4 shadow-panel">
                <div className="skeleton h-3 w-40" />
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="skeleton h-16 rounded-xl" />
                  <div className="skeleton h-16 rounded-xl" />
                </div>
                <div className="skeleton mt-3 h-10 w-full rounded-xl" />
              </div>
              <p className="px-1 text-[13px] text-muted">
                {state.pipeline?.steps.vision === 'done'
                  ? 'Buscando precios de referencia…'
                  : 'Identificando los objetos de tu foto…'}
              </p>
            </div>
          ) : (
            <div className="rounded-[22px] bg-card shadow-panel">
              {items.length > 0 ? (
                <EmptyState
                  icon={MousePointerClick}
                  title="Elegí un objeto"
                  body="Tocá una caja en la foto para ver cuánto te deja."
                />
              ) : (
                <EmptyState
                  icon={Plus}
                  title="No hay objetos"
                  body="Agregá uno y acomodá su caja sobre la foto."
                  action={
                    <Button variant="primary" onClick={commands.addItem}>
                      <Plus className="size-4" /> Agregar
                    </Button>
                  }
                />
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
