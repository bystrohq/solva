import { Camera, Check, MessageSquare, Settings2, Store } from 'lucide-react'
import { useEffect } from 'react'
import { PhotoViewerProvider } from './components/PhotoViewer'
import CameraModal from './components/CameraModal'
import { Segmented } from './components/ui'
import type { Tab } from './lib/model'
import { useStore } from './lib/store'
import InboxView from './views/InboxView'
import RoomView from './views/RoomView'
import SalesView from './views/SalesView'
import SettingsSheet from './views/SettingsSheet'
import KitModal from './views/KitModal'

const TABS: { value: Tab; label: string; icon: typeof Camera }[] = [
  { value: 'room', label: 'Cuarto', icon: Camera },
  { value: 'sales', label: 'Ventas', icon: Store },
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
    document.title = 'Solva · de tu cuarto a una venta'
  }, [])

  if (!state.ready) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-paper text-ink">
        <div className="h-1 w-24 overflow-hidden rounded-full bg-paper-2">
          <div className="scanning h-full w-full rounded-full bg-accent" />
        </div>
        <p className="text-[14px] text-muted">Preparando tu cuarto…</p>
      </div>
    )
  }

  const ml = state.snapshot.ml
  const mlStatus = ml.connected ? 'conectado' : 'sin conectar'
  const modeLabel =
    state.mode === 'mock'
      ? 'Simulación'
      : state.connection === 'live'
        ? 'En vivo'
        : 'Reconectando'
  const modeDot =
    state.mode === 'mock'
      ? 'bg-accent'
      : state.connection === 'live'
        ? 'live-dot bg-good'
        : 'bg-bad'

  return (
    <PhotoViewerProvider>
      <div className={`flex h-full min-h-0 flex-col bg-paper text-ink ${state.toast ? 'has-toast' : ''}`}>
        <header className="flex h-14 shrink-0 items-center gap-2 px-3">
          <Segmented
            value={state.tab}
            options={TABS.map((tab) => ({
              value: tab.value,
              label: tab.label,
              icon: tab.icon,
              badge: tab.value === 'inbox' ? inboxBadge : undefined,
            }))}
            onChange={commands.setTab}
            size="md"
          />

          {/* Un solo control de estado: el punto dice el modo, el texto el sitio. */}
          <button
            type="button"
            onClick={state.settingsOpen ? commands.closeSettings : commands.openSettings}
            title={`${modeLabel} · Mercado Libre ${ml.siteId}: ${mlStatus}`}
            aria-label={`${modeLabel}. Mercado Libre ${ml.siteId}, ${mlStatus}. Abrir ajustes`}
            aria-pressed={state.settingsOpen}
            className={`ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-full pl-3 pr-2 text-[14px] font-semibold transition-[background-color,transform] duration-150 active:scale-95 ${
              state.settingsOpen
                ? 'bg-ink text-paper'
                : 'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_86%,var(--solva-ink))]'
            }`}
          >
            <span className={`size-2 rounded-full ${modeDot}`} />
            {ml.siteId}
            <Settings2 className={`size-4 ${state.settingsOpen ? 'text-paper/80' : 'text-muted'}`} />
          </button>
        </header>

        {state.mode === 'live' && state.serverNote ? (
          <p
            title={state.serverNote}
            className="mx-3 mb-1 truncate rounded-lg bg-bad-soft px-3 py-1.5 text-[14px] text-bad"
          >
            {state.serverNote}
          </p>
        ) : null}

        <main className="min-h-0 flex-1 overflow-hidden">
          <div key={state.settingsOpen ? 'settings' : state.tab} className="view-in h-full min-h-0">
            {state.settingsOpen ? <SettingsSheet /> : renderView(state.tab)}
          </div>
        </main>

        {state.toast ? (
          <div
            role="status"
            title={state.toast.text}
            className={`rise relative z-[60] mx-3 mb-2 flex h-8 max-w-[calc(100%-1.5rem)] shrink-0 items-center gap-2 self-center rounded-full px-4 text-[14px] font-semibold ${
              state.toast.kind === 'ok'
                ? 'bg-good text-on-solid'
                : state.toast.kind === 'bad'
                  ? 'bg-bad text-on-solid'
                  : 'bg-ink text-paper'
            }`}
          >
            {state.toast.kind === 'ok' ? <Check className="size-4 shrink-0" strokeWidth={3} /> : null}
            <span className="truncate">{state.toast.text}</span>
          </div>
        ) : null}

        <KitModal />
        <CameraModal />
      </div>
    </PhotoViewerProvider>
  )
}

function renderView(tab: Tab) {
  if (tab === 'sales') return <SalesView />
  if (tab === 'inbox') return <InboxView />
  return <RoomView />
}
