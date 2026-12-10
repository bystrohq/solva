import { currencyForSite, type RoomItem } from '@vendetodo/shared'
import { ImagePlus, MessageSquare, MousePointerClick, Plus } from 'lucide-react'
import { useState } from 'react'
import CompareCard from '../components/CompareCard'
import Dropzone from '../components/Dropzone'
import ItemEditor, { PRICE_INPUT_ID } from '../components/ItemEditor'
import PhotoStage from '../components/PhotoStage'
import RoomItemRail from '../components/RoomItemRail'
import { Button, Card, EmptyState, ItemThumb } from '../components/ui'
import { STATUS_LABEL } from '../lib/constants'
import { money } from '../lib/format'
import { activeItem, priceOf } from '../lib/model'
import { useStore } from '../lib/store'

export default function RoomView() {
  const { state, commands } = useStore()
  const [browsing, setBrowsing] = useState(false)
  const item = activeItem(state)
  const { items, questions } = state.snapshot
  const pending = questions.filter((question) => question.status === 'pending').length

  if (!state.photo && !browsing) {
    return <Dropzone onBrowse={() => setBrowsing(true)} />
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto min-[760px]:overflow-hidden">
      <div className="grid gap-3 p-3 min-[760px]:h-full min-[760px]:grid-cols-[minmax(0,1.14fr)_minmax(0,1fr)] min-[760px]:grid-rows-[minmax(0,1fr)]">
        {state.photo ? (
          <PhotoStage photo={state.photo} />
        ) : (
          <section className="flex min-w-0 flex-col gap-2 min-[760px]:min-h-0">
            <h2 className="display text-[18px] leading-none">Tu cuarto</h2>
            <div className="dashed-frame flex min-h-[200px] flex-1 items-center justify-center rounded-[12px] border-2 border-dashed border-line-strong">
              <EmptyState
                icon={ImagePlus}
                title="Todavía no hay foto"
                body="Con una foto vas a ver cada objeto marcado y recortado."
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
          className="flex min-w-0 flex-col gap-2.5 min-[760px]:-mr-1.5 min-[760px]:min-h-0 min-[760px]:overflow-y-auto min-[760px]:pr-1.5 [&>*]:shrink-0"
        >
          {item ? (
            <>
              <SelectedItemStrip item={item} />
              <CompareCard item={item} />
              <ItemEditor key={item.id} item={item} />
            </>
          ) : (
            <Card>
              {items.length > 0 ? (
                <EmptyState
                  icon={MousePointerClick}
                  title="Elegí un objeto"
                  body="Tocá una caja en la foto o un recorte de abajo para ver cuánto te deja."
                />
              ) : (
                <EmptyState
                  icon={Plus}
                  title="No hay objetos en la lista"
                  body="Agregá uno a mano y acomodá su caja sobre la foto."
                  action={
                    <Button variant="primary" onClick={commands.addItem}>
                      <Plus className="size-3.5" /> Agregar objeto
                    </Button>
                  }
                />
              )}
            </Card>
          )}

          {pending > 0 ? (
            <button
              type="button"
              onClick={() => commands.setTab('inbox')}
              className="flex items-center gap-2 rounded-[12px] border border-line bg-card px-3 py-2 text-left text-[11px] hover:border-line-strong"
            >
              <MessageSquare className="size-3.5 text-bad" />
              <span className="font-semibold">
                {pending === 1
                  ? '1 comprador espera respuesta'
                  : `${pending} compradores esperan respuesta`}
              </span>
              <span className="ml-auto text-muted underline decoration-dotted underline-offset-2">
                Responder
              </span>
            </button>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

/**
 * Contexto mínimo del objeto elegido antes del comparador. La edición completa
 * (nombre, precio, tamaño, decisiones) queda debajo, para que el "cuánto me
 * queda" sea lo primero que se ve.
 */
function SelectedItemStrip({ item }: { item: RoomItem }) {
  const { state } = useStore()
  const price = priceOf(item, state.evaluations)
  const currency = currencyForSite(state.snapshot.ml.siteId)
  return (
    <div className="flex items-center gap-2 rounded-[12px] border border-line bg-card px-2.5 py-2 shadow-panel">
      <ItemThumb photo={state.photo} bbox={item.bbox} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] font-semibold leading-tight">{item.name}</p>
        <p className="mt-0.5 truncate text-[10px] text-muted">
          {STATUS_LABEL[item.status]} · {price > 0 ? money(price, currency) : 'sin precio'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => document.getElementById(PRICE_INPUT_ID)?.focus()}
        className="shrink-0 text-[10.5px] font-semibold text-muted underline decoration-dotted underline-offset-2 hover:text-ink"
      >
        Editar
      </button>
    </div>
  )
}
