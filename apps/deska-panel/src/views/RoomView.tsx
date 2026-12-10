import { Camera, Check, ImagePlus, MessageSquare, Sparkles, X } from 'lucide-react'
import { useRef } from 'react'
import type { ItemSize } from '@vendetodo/shared'
import { Chip, CropImage, EmptyState, ItemThumb, MoneyInput, Segmented, TextInput } from '../components/ui'
import { SIZE_LABEL, SIZE_OPTIONS, SITE_OPTIONS } from '../lib/constants'
import { money } from '../lib/format'
import { activeItem, priceOf } from '../lib/model'
import { comparisonFor, useStore } from '../lib/store'

export default function RoomView() {
  const { state, commands } = useStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const item = activeItem(state)
  const pending = state.snapshot.questions.filter((question) => question.status === 'pending').length
  const comparison = item ? comparisonFor(state, item) : null
  const price = item ? priceOf(item, state.evaluations) : 0
  const currency = comparison?.currency ?? 'ARS'

  return (
    <div className="grid h-full min-h-0 gap-3 p-3 md:grid-cols-[1.06fr_1fr]">
      <section className="flex min-h-0 flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <span className="label">Tu cuarto</span>
          <div className="ml-auto flex items-center gap-1">
            {SITE_OPTIONS.map((option) => (
              <button
                key={option.site}
                type="button"
                onClick={() => void commands.setSite(option.site)}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  state.snapshot.ml.siteId === option.site
                    ? 'border-ink bg-ink text-paper'
                    : 'border-line bg-card text-muted hover:text-ink'
                }`}
              >
                {option.site} · {option.currency}
              </button>
            ))}
          </div>
        </div>

        <div className="relative min-h-[160px] flex-1 overflow-hidden rounded-[14px] border border-line bg-card shadow-panel">
          {state.photo ? (
            <>
              <img
                src={state.photo.src}
                alt="Foto del cuarto"
                className="h-full w-full object-cover"
                draggable={false}
              />
              <div className="absolute inset-0">
                {state.snapshot.items.map((candidate) =>
                  candidate.bbox ? (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => commands.selectItem(candidate.id)}
                      className={`absolute rounded-[6px] border-2 text-left transition-colors ${
                        candidate.id === item?.id
                          ? 'border-accent bg-accent/10'
                          : 'border-white/80 bg-ink/5 hover:border-accent'
                      }`}
                      style={{
                        left: `${candidate.bbox.x * 100}%`,
                        top: `${candidate.bbox.y * 100}%`,
                        width: `${candidate.bbox.w * 100}%`,
                        height: `${candidate.bbox.h * 100}%`,
                      }}
                    >
                      <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[9px] font-semibold text-paper">
                        {candidate.name}
                      </span>
                    </button>
                  ) : null,
                )}
              </div>
              <div className="absolute right-2 top-2 flex gap-1">
                <button
                  type="button"
                  onClick={commands.clearPhoto}
                  className="rounded-md bg-ink/80 px-2 py-1 text-[10px] font-semibold text-paper"
                >
                  Quitar
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="dashed-frame flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center"
            >
              <span className="grid size-11 place-items-center rounded-[13px] bg-accent text-accent-ink shadow-panel">
                <ImagePlus className="size-5" strokeWidth={2.2} />
              </span>
              <span className="display text-[19px] leading-tight">Subí una foto del cuarto</span>
              <span className="max-w-[30ch] text-[11px] leading-snug text-muted">
                Arrastrá una imagen o elegí un archivo. Detectamos los objetos y los recortamos de
                verdad, sin inventar nada.
              </span>
              <span className="mt-1 inline-flex items-center gap-1.5 rounded-[9px] bg-ink px-3 py-1.5 text-[11px] font-semibold text-paper">
                <Camera className="size-3.5" /> Elegir foto
              </span>
            </button>
          )}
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
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void commands.loadDemoPhoto()}
            className="text-[10.5px] font-semibold text-muted underline decoration-dotted underline-offset-2 hover:text-ink"
          >
            Usar foto de ejemplo
          </button>
          {state.photo ? (
            <>
              <span className="text-line-strong">·</span>
              <button
                type="button"
                onClick={() => void commands.rescan()}
                className="text-[10.5px] font-semibold text-muted underline decoration-dotted underline-offset-2 hover:text-ink"
              >
                Volver a detectar
              </button>
            </>
          ) : null}
          <span className="ml-auto text-[10px] text-faint">{state.snapshot.items.length} objetos</span>
        </div>

        <div className="scroll-x flex h-[118px] shrink-0 gap-1.5 pb-0.5">
          {state.snapshot.items.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              onClick={() => commands.selectItem(candidate.id)}
              className={`flex w-[86px] shrink-0 flex-col gap-1 rounded-[10px] border p-1.5 text-left ${
                candidate.id === item?.id
                  ? 'border-ink bg-card'
                  : 'border-line bg-card/60 hover:border-line-strong'
              }`}
            >
              {state.photo ? (
                <CropImage
                  photo={state.photo}
                  bbox={candidate.bbox}
                  mode="square"
                  className="w-full rounded-[6px]"
                />
              ) : (
                <div className="grid aspect-square w-full place-items-center rounded-[6px] bg-paper-2 text-faint">
                  <ImagePlus className="size-4" />
                </div>
              )}
              <span className="truncate text-[10.5px] font-semibold leading-tight">
                {candidate.name}
              </span>
              <span className="text-[9.5px] text-muted">
                {candidate.price ? money(candidate.price, currency) : 'sin precio'}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="scroll-y flex min-h-0 flex-col gap-2.5 pr-0.5">
        {item ? (
          <>
            <div className="rounded-[14px] border border-line bg-card p-3 shadow-panel">
              <div className="flex items-start gap-2.5">
                <ItemThumb photo={state.photo} bbox={item.bbox} size="lg" />
                <div className="min-w-0 flex-1">
                  <TextInput
                    value={item.name}
                    onChange={(event) => commands.updateItem(item.id, { name: event.target.value })}
                    className="h-7 border-transparent bg-transparent px-0 text-[13px] font-semibold"
                  />
                  <div className="mt-1 flex items-center gap-1">
                    <Chip tone={item.condition === 'used' ? 'neutral' : 'good'}>
                      {item.condition === 'used' ? 'Usado' : 'Nuevo'}
                    </Chip>
                    {item.bbox?.confidence ? (
                      <Chip tone="outline">
                        {Math.round(item.bbox.confidence * 100)}% confianza
                      </Chip>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => commands.removeItem(item.id)}
                  className="text-faint hover:text-bad"
                  title="Descartar objeto"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <span className="label">Precio usado estimado</span>
                  <MoneyInput
                    value={item.price ?? 0}
                    currency={currency}
                    onChange={(value) => commands.updateItem(item.id, { price: value })}
                    className="mt-1"
                  />
                </div>
                <div>
                  <span className="label">Tamaño de envío</span>
                  <Segmented<ItemSize>
                    value={state.sizes[item.id] ?? 'medium'}
                    options={SIZE_OPTIONS.map((size) => ({ value: size, label: SIZE_LABEL[size] }))}
                    onChange={(size) => commands.setSize(item.id, size)}
                    className="mt-1 w-full"
                  />
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void commands.evaluate(item.id)}
                  disabled={state.busy.includes(`evaluate:${item.id}`)}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[9px] bg-accent text-[11px] font-semibold text-accent-ink disabled:opacity-50"
                >
                  <Sparkles className="size-3.5" /> Tasar
                </button>
                <button
                  type="button"
                  onClick={() => void commands.publish(item.id)}
                  disabled={price <= 0 || state.busy.includes(`publish:${item.id}`)}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[9px] bg-ink text-[11px] font-semibold text-paper disabled:opacity-40"
                >
                  <Check className="size-3.5" /> Publicar en ML
                </button>
              </div>
            </div>

            {comparison ? (
              <div className="rounded-[14px] border border-line bg-card p-3 shadow-panel">
                <div className="flex items-center gap-2">
                  <span className="label">ML vs mano a mano</span>
                  <div className="ml-auto flex gap-1">
                    <button
                      type="button"
                      onClick={() => commands.setSettings({ goal: 'money' })}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        state.settings.goal === 'money'
                          ? 'bg-ink text-paper'
                          : 'border border-line text-muted'
                      }`}
                    >
                      Más plata
                    </button>
                    <button
                      type="button"
                      onClick={() => commands.setSettings({ goal: 'speed' })}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        state.settings.goal === 'speed'
                          ? 'bg-ink text-paper'
                          : 'border border-line text-muted'
                      }`}
                    >
                      Más rápido
                    </button>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div className="rounded-[10px] border border-line bg-paper-2/60 p-2.5">
                    <div className="text-[10px] font-semibold text-muted">Neto ML</div>
                    <div className="num mt-0.5 text-[20px] font-semibold">
                      {money(comparison.ml.pocket, currency)}
                    </div>
                    <div className="mt-1 text-[10px] text-bad">
                      −{money(comparison.ml.totalFees, currency)} de costos
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-accent/60 bg-accent-soft/60 p-2.5">
                    <div className="text-[10px] font-semibold text-muted">Neto mano a mano</div>
                    <div className="num mt-0.5 text-[20px] font-semibold">
                      {money(comparison.direct.pocket, currency)}
                    </div>
                    <div className="mt-1 text-[10px] text-good">sin comisión ni envío</div>
                  </div>
                </div>
                <div className="mt-2 rounded-[10px] border border-line bg-paper px-2.5 py-2">
                  <div className="text-[12px] font-semibold">{comparison.headline}</div>
                  <p className="mt-0.5 text-[10.5px] leading-snug text-muted">{comparison.detail}</p>
                </div>
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => commands.openKit(item.id)}
                    className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-[8px] border border-line-strong text-[10.5px] font-semibold"
                  >
                    <MessageSquare className="size-3" /> Kit FB/WA
                  </button>
                  <button
                    type="button"
                    onClick={() => void commands.publish(item.id)}
                    className="inline-flex h-7 flex-1 items-center justify-center rounded-[8px] bg-ink text-[10.5px] font-semibold text-paper"
                  >
                    Publicar en ML
                  </button>
                </div>
              </div>
            ) : null}

            <div className="rounded-[14px] border border-line bg-card px-3 py-2.5">
              <div className="flex items-center gap-2 text-[11px] text-muted">
                <MessageSquare className="size-3.5" />
                {pending === 0
                  ? 'Sin preguntas pendientes'
                  : pending === 1
                    ? '1 pregunta esperando'
                    : `${pending} preguntas esperando`}
                <button
                  type="button"
                  onClick={() => commands.setTab('inbox')}
                  className="ml-auto text-[10.5px] font-semibold text-ink underline decoration-dotted underline-offset-2"
                >
                  Abrir bandeja
                </button>
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            icon={Camera}
            title="Sin objetos todavía"
            body="Subí una foto del cuarto o cargá la foto de ejemplo para ver la detección, la tasación y el neto por canal."
          />
        )}
        {state.settingsOpen ? null : null}
      </section>
    </div>
  )
}
