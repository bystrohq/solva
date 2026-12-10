import {
  Camera,
  CloudOff,
  Landmark,
  MessageSquare,
  Settings2,
  Store,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { useEffect } from 'react'
import { CONTRACT_VERSION } from '@vendetodo/shared'
import { Chip, Dot, IconButton, Segmented } from './components/ui'
import type { Tab } from './lib/model'
import { useStore } from './lib/store'
import InboxView from './views/InboxView'
import RoomView from './views/RoomView'
import SalesView from './views/SalesView'
import SettingsSheet from './views/SettingsSheet'
import KitModal from './views/KitModal'

const TABS: { value: Tab; label: string; icon: typeof Camera }[] = [
  { value: 'room', label: 'Cuarto', icon: Camera },
  { value: 'sales', label: 'Mesa de ventas', icon: Store },
  { value: 'inbox', label: 'Bandeja', icon: MessageSquare },
]

export default function App() {
  const { state, commands } = useStore()
  const pending = state.snapshot.questions.filter((question) => question.status === 'pending')
    .length
  const drafted = state.snapshot.questions.filter((question) => question.status === 'drafted')
    .length
  const inboxBadge = pending + drafted

  useEffect(() => {
    document.title = 'VendeTodo · de tu cuarto a una venta'
  }, [])

  if (!state.ready) {
    return (
      <div className="panel-bg flex h-full flex-col items-center justify-center gap-4 bg-paper px-6 text-ink">
        <div className="grid size-12 place-items-center rounded-[14px] bg-accent text-accent-ink shadow-panel">
          <Store className="size-6" strokeWidth={2.3} />
        </div>
        <div className="text-center">
          <h1 className="display text-[26px] leading-none">VendeTodo</h1>
          <p className="mt-1.5 text-[11px] text-muted">Preparando tu cuarto…</p>
        </div>
        <div className="h-1 w-40 overflow-hidden rounded-full bg-line">
          <div className="scanning h-full w-full rounded-full bg-accent" />
        </div>
      </div>
    )
  }

  const runtimeLabel =
    state.runtime === 'local'
      ? 'Servidor local'
      : state.runtime === 'deska'
        ? 'Deska · sin red'
        : 'Navegador'

  const ml = state.snapshot.ml

  return (
    <div className="panel-bg flex h-full min-h-0 flex-col bg-paper text-ink">
      <header className="shrink-0 border-b border-line bg-paper/85 backdrop-blur">
        <div className="flex h-[54px] items-center gap-3 px-4">
          <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-accent text-accent-ink shadow-[0_1px_0_rgba(0,0,0,0.12)]">
            <Store className="size-[19px]" strokeWidth={2.3} />
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="display text-[19px] leading-none">VendeTodo</h1>
              <span className="hidden text-[9px] font-semibold uppercase tracking-[0.14em] text-faint sm:inline">
                el broker de tu cuarto
              </span>
            </div>
            <p className="mt-1 truncate text-[11px] leading-none text-muted">
              {state.snapshot.roomName}
              {state.photo ? ' · foto cargada' : ''}
            </p>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={commands.openSettings}
              title="Conexión con Mercado Libre"
              className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-line bg-card px-2.5 text-[10.5px] font-semibold text-ink transition-colors hover:border-line-strong"
            >
              <span
                className={`size-1.5 rounded-full ${
                  ml.connected ? 'bg-good' : ml.tokenHealth === 'missing' ? 'bg-faint' : 'bg-bad'
                }`}
              />
              ML · {ml.siteId}
              <span className="hidden text-muted sm:inline">
                {ml.connected ? 'conectado' : 'sin conectar'}
              </span>
            </button>
            <IconButton label="Ajustes" onClick={commands.openSettings}>
              <Settings2 className="size-4" />
            </IconButton>
          </div>
        </div>

        <div className="flex h-[42px] items-center gap-2 px-4 pb-2">
          <Segmented
            value={state.tab}
            options={TABS.map((tab) => ({
              value: tab.value,
              label:
                tab.value === 'inbox' && inboxBadge > 0
                  ? `${tab.label} · ${inboxBadge}`
                  : tab.label,
              icon: tab.icon,
            }))}
            onChange={commands.setTab}
          />
          <div className="ml-auto flex items-center gap-1.5">
            {state.mode === 'mock' ? (
              <Chip tone="accent" title="Todo funciona sin servidor ni Mercado Libre">
                Simulación
              </Chip>
            ) : (
              <Chip tone={state.connection === 'live' ? 'good' : 'bad'} icon={Wifi}>
                {state.connection === 'live' ? 'En vivo' : 'Reconectando'}
              </Chip>
            )}
            <Chip
              tone={state.snapshot.items.length > 0 ? 'neutral' : 'outline'}
              title={`${state.snapshot.items.length} objetos, ${inboxBadge} preguntas esperando`}
            >
              {state.snapshot.items.length} ítems · {inboxBadge} preg.
            </Chip>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-hidden">{renderView(state.tab)}</main>

      <footer className="relative flex h-[26px] shrink-0 items-center gap-2 overflow-hidden border-t border-line bg-paper px-4 text-[9.5px] text-faint">
        {state.toast ? (
          <div
            role="status"
            title={state.toast.text}
            className={`absolute inset-0 flex items-center gap-2 px-4 text-[10.5px] font-semibold ${
              state.toast.kind === 'ok'
                ? 'bg-good text-white'
                : state.toast.kind === 'bad'
                  ? 'bg-bad text-white'
                  : 'bg-ink text-paper'
            }`}
          >
            <span className="size-1.5 shrink-0 rounded-full bg-current opacity-80" />
            <span className="truncate">{state.toast.text}</span>
          </div>
        ) : (
          <>
            <span className="inline-flex items-center gap-1">
              <Dot
                className={
                  state.connection === 'live'
                    ? 'live-dot bg-good'
                    : state.mode === 'mock'
                      ? 'bg-accent'
                      : 'bg-bad'
                }
              />
              {state.mode === 'mock' ? 'Simulación local' : state.connection === 'live' ? 'En vivo' : 'Sin stream'}
            </span>
            <span className="text-line-strong">/</span>
            <span className="inline-flex items-center gap-1">
              {state.runtime === 'deska' ? <CloudOff className="size-2.5" /> : <Wifi className="size-2.5" />}
              {runtimeLabel}
            </span>
            <span className="text-line-strong">/</span>
            <span className="inline-flex items-center gap-1">
              <Landmark className="size-2.5" />
              Contrato {CONTRACT_VERSION}
            </span>
            {state.mode === 'live' && state.serverNote ? (
              <>
                <span className="text-line-strong">/</span>
                <span className="truncate text-bad">{state.serverNote}</span>
              </>
            ) : null}
            <span className="ml-auto inline-flex items-center gap-1">
              <WifiOff className="size-2.5 opacity-0" />
              <button
                type="button"
                onClick={commands.openSettings}
                className="text-faint underline decoration-dotted underline-offset-2 hover:text-ink"
              >
                Modo {state.mode === 'mock' ? 'simulación' : 'real'}
              </button>
            </span>
          </>
        )}
      </footer>

      <KitModal />
      <SettingsSheet />
    </div>
  )
}

function renderView(tab: Tab) {
  if (tab === 'sales') return <SalesView />
  if (tab === 'inbox') return <InboxView />
  return <RoomView />
}
