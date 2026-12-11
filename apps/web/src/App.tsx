import { MobileHeader, NavRail, TabBar, type ShellStatus } from './components/AppNav'
import { PhotoViewerProvider } from './components/PhotoViewer'
import { StatusToast } from './components/StatusToast'
import CameraModal from './components/CameraModal'
import type { Tab } from './lib/model'
import { useStore } from './lib/store'
import InboxView from './views/InboxView'
import RoomView from './views/RoomView'
import SalesView from './views/SalesView'
import KitModal from './views/KitModal'

export default function App() {
  const { state, commands } = useStore()
  const inboxBadge = state.snapshot.questions.filter(
    (question) => question.status === 'pending' || question.status === 'drafted',
  ).length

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
  const status: ShellStatus = {
    label: modeLabel,
    siteId: ml.siteId,
    description: `${modeLabel} · Mercado Libre ${ml.siteId}: ${mlStatus}`,
    dot:
      state.mode === 'mock'
        ? 'bg-accent'
        : state.connection === 'live'
          ? 'live-dot bg-good'
          : 'bg-bad',
  }

  return (
    <PhotoViewerProvider>
      <div className={`app-shell flex h-full min-h-0 bg-paper text-ink ${state.toast ? 'has-toast' : ''}`}>
        <NavRail tab={state.tab} onTab={commands.setTab} badge={inboxBadge} status={status} />

        <div className="flex min-w-0 flex-1 flex-col">
          <MobileHeader status={status} />

          <main className="app-main flex min-h-0 flex-1 flex-col">
            <div className="mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col">
              {state.mode === 'live' && state.serverNote ? (
                <p
                  title={state.serverNote}
                  className="mx-3 mb-2 shrink-0 truncate rounded-xl bg-bad-soft px-3 py-2 text-[14px] text-bad"
                >
                  {state.serverNote}
                </p>
              ) : null}
              <div key={state.tab} className="view-in min-h-0 flex-1">
                {renderView(state.tab)}
              </div>
            </div>
          </main>

          <TabBar tab={state.tab} onTab={commands.setTab} badge={inboxBadge} />
        </div>

        {state.toast ? (
          <div className="app-toast pointer-events-none fixed z-[160] flex justify-center px-3">
            <StatusToast toast={state.toast} />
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
