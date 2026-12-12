import { useCallback, useEffect, useState } from 'react'
import { MobileHeader, NavRail, TabBar, type AppRoute } from './components/AppNav'
import { PhotoViewerProvider } from './components/PhotoViewer'
import { StatusToast } from './components/StatusToast'
import CameraModal from './components/CameraModal'
import type { Tab } from './lib/model'
import { useStore } from './lib/store'
import AccountPage from './views/AccountPage'
import InboxView from './views/InboxView'
import PhoneHandoffView from './views/PhoneHandoffView'
import RoomView from './views/RoomView'
import SalesView from './views/SalesView'
import SettingsPage from './views/SettingsPage'
import KitModal from './views/KitModal'

type PageRoute = 'app' | 'account' | 'settings'

function readPageRoute(): PageRoute {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/cuenta') return 'account'
  if (new URLSearchParams(window.location.search).get('cuenta') === '1') return 'account'
  if (path === '/ajustes' || path === '/settings') return 'settings'
  return 'app'
}

export default function App() {
  const handoffParams = new URLSearchParams(window.location.search)
  const handoffToken = handoffParams.get('handoff')
  if (handoffToken) {
    return (
      <PhoneHandoffView
        token={handoffToken}
        handoffApiParam={handoffParams.get('handoffApi')}
      />
    )
  }

  const { state, commands } = useStore()
  const [pageRoute, setPageRoute] = useState<PageRoute>(readPageRoute)
  const inboxBadge = state.snapshot.questions.filter(
    (question) => question.status === 'pending' || question.status === 'drafted',
  ).length

  useEffect(() => {
    const onPopState = () => setPageRoute(readPageRoute())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((path: '/' | '/cuenta' | '/ajustes') => {
    const next: PageRoute =
      path === '/cuenta' ? 'account' : path === '/ajustes' ? 'settings' : 'app'
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path)
    }
    setPageRoute(next)
  }, [])

  const handleTab = useCallback(
    (tab: Tab) => {
      commands.setTab(tab)
      if (pageRoute !== 'app') {
        navigate('/')
      }
    },
    [commands, navigate, pageRoute],
  )

  if (!state.ready && pageRoute !== 'account') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-paper text-ink">
        <div className="h-1 w-24 overflow-hidden rounded-full bg-paper-2">
          <div className="scanning h-full w-full rounded-full bg-accent" />
        </div>
        <p className="text-[14px] text-muted">Preparando tu cuarto…</p>
      </div>
    )
  }

  const activeRoute: AppRoute = pageRoute === 'app' ? state.tab : pageRoute

  return (
    <PhotoViewerProvider>
      <div className={`app-shell flex h-full min-h-0 bg-paper text-ink ${state.toast ? 'has-toast' : ''}`}>
        <NavRail
          activeRoute={activeRoute}
          onTab={handleTab}
          onNavigate={navigate}
          badge={inboxBadge}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <MobileHeader onNavigate={navigate} />

          {pageRoute === 'app' ? (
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
                  {renderRoute(activeRoute, navigate)}
                </div>
              </div>
            </main>
          ) : (
            <main className="scroll-y min-h-0 flex-1">
              <div key={activeRoute} className="view-in">
                {renderRoute(activeRoute, navigate)}
              </div>
            </main>
          )}

          <TabBar
            activeRoute={activeRoute}
            onTab={handleTab}
            onNavigate={navigate}
            badge={inboxBadge}
          />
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

function renderRoute(route: AppRoute, onNavigate: (path: '/' | '/cuenta' | '/ajustes') => void) {
  if (route === 'account') return <AccountPage onNavigate={onNavigate} />
  if (route === 'settings') return <SettingsPage onNavigate={onNavigate} />
  if (route === 'sales') return <SalesView />
  if (route === 'inbox') return <InboxView />
  return <RoomView />
}
