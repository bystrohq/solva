import { ArrowUpRight, ChevronDown, PanelsTopLeft, Smartphone } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DEMO_ROOM_NAME, DEMO_SITE, HERO_OBJECT, SCENE_OBJECTS } from '../lib/demo'
import { APP_HOST, APP_URL, DESKA_DOWNLOAD_URL } from '../lib/links'
import { useTween } from '../lib/motion'
import { computeNetBreakdown, money } from '../lib/net'
import RoomStage, { SCAN_DONE, useScanSequence } from './RoomStage'
import { ButtonLink, Chip } from './ui'

export default function Hero() {
  return (
    <section id="inicio" aria-labelledby="hero-title" className="page pb-16 pt-8 md:pb-24 md:pt-14">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:gap-14">
        <div className="rise">
          <p className="eyebrow">Para vender en Mercado Libre · Argentina, México y Chile</p>
          <h1 id="hero-title" className="headline mt-4">
            De tu cuarto
            <br />a una venta.
          </h1>
          <p className="lede mt-5 max-w-[34ch]">
            Sacale una foto a tu cuarto. El agente encuentra qué vender, lo tasa con los costos reales de
            Mercado Libre y responde a los compradores cuando vos lo aprobás.
          </p>

          <div className="mt-8">
            <ButtonLink href={APP_URL} variant="primary" size="xl" className="group w-full sm:w-auto">
              Abrir la app web
              <ArrowUpRight
                className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                strokeWidth={2.4}
              />
            </ButtonLink>
            <p className="mt-2.5 text-[14px] text-muted">En el navegador de tu compu. Sin instalar nada.</p>
          </div>

          <EntryPoints />
        </div>

        <ScanCard />
      </div>
    </section>
  )
}

/** Las otras dos puertas: el teléfono (PWA) y Deska. Secundarias al CTA. */
function EntryPoints() {
  return (
    <div className="mt-8 grid gap-2 sm:grid-cols-2">
      <details className="group rounded-[20px] bg-card px-3.5 py-3 shadow-panel">
        <summary className="flex cursor-pointer items-start gap-3 rounded-[14px] outline-offset-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-paper-2 text-ink">
            <Smartphone className="size-4" strokeWidth={2.2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2 text-[15px] font-semibold">
              En el teléfono
              <ChevronDown className="chevron size-4 text-muted transition-transform duration-200" strokeWidth={2.4} />
            </span>
            <span className="mt-0.5 block text-[14px] leading-snug text-muted">
              Instalala como app desde el navegador.
            </span>
          </span>
        </summary>
        <div className="reveal mt-3 space-y-2 pl-12 text-[14px] leading-snug">
          <p>
            <span className="font-semibold">iPhone:</span> abrí <span className="num">{APP_HOST}</span> en Safari,
            tocá Compartir y después “Agregar a pantalla de inicio”.
          </p>
          <p>
            <span className="font-semibold">Android:</span> abrí <span className="num">{APP_HOST}</span> en Chrome,
            menú ⋮ y después “Instalar app”.
          </p>
          <a
            href={APP_URL}
            className="inline-flex items-center gap-1 rounded-full font-semibold underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink"
          >
            Abrir {APP_HOST}
            <ArrowUpRight className="size-3.5" strokeWidth={2.4} />
          </a>
        </div>
      </details>

      <a
        href={DESKA_DOWNLOAD_URL}
        className="group flex items-start gap-3 rounded-[20px] bg-card px-3.5 py-3 shadow-panel transition-[box-shadow,transform] duration-200 hover:shadow-lift active:scale-[0.99]"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-paper-2 text-ink">
          <PanelsTopLeft className="size-4" strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2 text-[15px] font-semibold">
            Dentro de Deska
            <ArrowUpRight
              className="size-4 text-muted transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink"
              strokeWidth={2.4}
            />
          </span>
          <span className="mt-0.5 block text-[14px] leading-snug text-muted">
            Cargás el panel como carpeta y un agente lo maneja.
          </span>
        </span>
      </a>
    </div>
  )
}

/** La firma: el living de ejemplo, escaneado una vez, con el neto del objeto elegido. */
function ScanCard() {
  const step = useScanSequence(true)
  const done = step >= SCAN_DONE
  const [selectedId, setSelectedId] = useState(HERO_OBJECT.id)
  const selected = SCENE_OBJECTS.find((object) => object.id === selectedId) ?? HERO_OBJECT
  const breakdown = useMemo(
    () => computeNetBreakdown({ site: DEMO_SITE, channel: 'ml', price: selected.price, size: selected.size }),
    [selected],
  )
  const net = useTween(done ? breakdown.netPerUnit : selected.price, 420)

  return (
    <div className="drift relative">
      <div className="pop rounded-[20px] bg-card p-2 shadow-lift">
        <div className="flex h-12 items-center gap-2 px-2">
          <span className="text-[15px] font-semibold">{DEMO_ROOM_NAME}</span>
          <span className="ml-auto">
            {done ? (
              <Chip tone="neutral" className="fade">
                <span className="num">{SCENE_OBJECTS.length}</span> objetos
              </Chip>
            ) : (
              <span className="inline-flex h-7 items-center gap-2 rounded-full bg-paper-2 px-2.5 text-[13px] font-medium text-muted">
                <span className="h-1 w-8 overflow-hidden rounded-full bg-card">
                  <span className="scanning block h-full w-full" />
                </span>
                Buscando objetos
              </span>
            )}
          </span>
        </div>

        <RoomStage step={step} selectedId={selectedId} onSelect={setSelectedId} />

        <div className="flex items-end justify-between gap-3 px-2 pb-1.5 pt-3" aria-live="polite">
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold">{selected.name}</p>
            <p className="mt-0.5 text-[13px] text-muted">
              Neto en Mercado Libre · de <span className="num">{money(selected.price, 'ARS')}</span>
            </p>
          </div>
          <p className="figure shrink-0 text-[26px] sm:text-[30px]">
            {done ? money(net, breakdown.currency) : <span className="text-faint">—</span>}
          </p>
        </div>
      </div>
      {done ? (
        <p className="fade mt-3 px-2 text-[13px] text-muted">Pasá el cursor o tocá otro objeto.</p>
      ) : null}
    </div>
  )
}
