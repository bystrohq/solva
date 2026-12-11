import { Camera, Check, MessageSquare, Settings2, Store } from 'lucide-react'
import { useEffect } from 'react'
import { PhotoViewerProvider } from './components/PhotoViewer'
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
    document.title = 'VendeTodo · de tu cuarto a una venta'
  }, [])

  if (!state.ready) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-paper text-ink">
        <div className="h-1 w-24 overflow-hidden rounded-full bg-paper-2">
          <div className="scanning h-full w-full rounded-full bg-accent" />
        </div>
        <p className="text-[12px] text-muted">Preparando tu cuarto…</p>
      </div>
    )
  }

  const ml = state.snapshot.ml
  const mlStatus = ml.connected ? 'conectado' : 'sin conectar'
  const dotClass = ml.connected ? 'bg-good' : ml.tokenHealth === 'missing' ? 'bg-faint' : 'bg-bad'

  return (
    <PhotoViewerProvider>
      <div className={`flex h-full min-h-0 flex-col bg-paper text-ink ${state.toast ? 'has-toast' : ''}`}>
        <header className="flex h-11 shrink-0 items-center gap-2 px-3">
          <Segmented
            value={state.tab}
            options={TABS.map((tab) => ({
              value: tab.value,
              label: tab.label,
              icon: tab.icon,
              badge: tab.value === 'inbox' ? inboxBadge : undefined,
            }))}
            onChange={commands.setTab}
          />

          <div className="ml-auto flex items-center gap-1">
            {state.mode === 'mock' ? (
              <span
                title="Todo funciona sin servidor ni Mercado Libre"
                className="rounded-full bg-accent-soft px-2 py-1 text-[11px] font-medium leading-none"
              >
                Simulación
              </span>
            ) : (
              <span
                className={`rounded-full px-2 py-1 text-[11px] font-medium leading-none ${
                  state.connection === 'live' ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'
                }`}
              >
                {state.connection === 'live' ? 'En vivo' : 'Reconectando'}
              </span>
            )}
            <button
              type="button"
              onClick={commands.openSettings}
              title={`Mercado Libre ${ml.siteId}: ${mlStatus}`}
              aria-label={`Mercado Libre ${ml.siteId}, ${mlStatus}. Abrir ajustes`}
              className="inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-[11.5px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-paper-2 active:scale-95"
            >
              <span className={`size-1.5 rounded-full ${dotClass}`} />
              {ml.siteId}
            </button>
            <button
              type="button"
              onClick={commands.openSettings}
              title="Ajustes"
              aria-label="Ajustes"
              className="grid size-7 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-95"
            >
              <Settings2 className="size-3.5" />
            </button>
          </div>
        </header>

        {state.mode === 'live' && state.serverNote ? (
          <p
            title={state.serverNote}
            className="mx-3 mb-1 truncate rounded-lg bg-bad-soft px-3 py-1.5 text-[12px] text-bad"
          >
            {state.serverNote}
          </p>
        ) : null}

        <main className="min-h-0 flex-1 overflow-hidden">
          <div key={state.tab} className="view-in h-full min-h-0">
            {renderView(state.tab)}
          </div>
        </main>

        {state.toast ? (
          <div
            role="status"
            title={state.toast.text}
            className={`rise relative z-[60] mx-3 mb-2 flex h-7 max-w-[calc(100%-1.5rem)] shrink-0 items-center gap-2 self-center rounded-full px-4 text-[12px] font-semibold ${
              state.toast.kind === 'ok'
                ? 'bg-good text-on-solid'
                : state.toast.kind === 'bad'
                  ? 'bg-bad text-on-solid'
                  : 'bg-ink text-paper'
            }`}
          >
            {state.toast.kind === 'ok' ? <Check className="size-3.5 shrink-0" strokeWidth={3} /> : null}
            <span className="truncate">{state.toast.text}</span>
          </div>
        ) : null}

        <KitModal />
        <SettingsSheet />
      </div>
    </PhotoViewerProvider>
  )
}

function renderView(tab: Tab) {
  if (tab === 'sales') return <SalesView />
  if (tab === 'inbox') return <InboxView />
  return <RoomView />
}
