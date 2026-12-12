/**
 * Cuenta cloud de Solva (`/cuenta`).
 * Vive dentro del shell principal con navegación a `/`, `/cuenta` y `/ajustes`,
 * manteniendo el estado real aislado del modo demo local.
 */
import { Cloud, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { useEffect } from 'react'
import { Button, Card, Chip, Stat } from '../components/ui'
import { isCloudConfigured } from '../lib/cloud'
import { MagicLinkCard, SetupCard } from './account/AuthCards'
import { Banner } from './account/helpers'
import { ItemsSection } from './account/ItemsSection'
import { MlConnectionCard } from './account/MlConnectionCard'
import { QuestionsSection } from './account/QuestionsSection'
import { useAccountState } from './account/useAccountState'

export function AccountPage({
  onNavigate,
}: {
  onNavigate?: (path: '/' | '/cuenta' | '/ajustes') => void
}) {
  const state = useAccountState()
  const { sessionReady, session, health, healthError, me, snapshot, questions, busy, error, notice } =
    state

  useEffect(() => {
    document.title = 'Cuenta · Solva'
  }, [])

  const ml = snapshot?.ml ?? me?.ml ?? null
  const items = snapshot?.items ?? []
  const pendingQuestions = questions.filter((q) => q.status === 'pending' || q.status === 'drafted')
  const publishedCount = items.filter((item) => item.status === 'published').length
  const currency = me?.tenant.currency ?? 'ARS'
  const site = ml?.siteId ?? me?.tenant.siteId ?? 'MLA'

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-4 px-4 pb-8 pt-4 sm:px-6 lg:pt-6">
      <div className="flex items-center gap-2.5 px-1">
        <span className="grid size-8 place-items-center rounded-full bg-accent text-accent-ink">
          <Cloud className="size-4" />
        </span>
        <h1 className="display text-[26px] leading-tight">Cuenta cloud</h1>
      </div>

      {!isCloudConfigured() ? <SetupCard onNavigate={onNavigate} /> : null}

      {healthError && isCloudConfigured() ? (
        <Banner tone="bad" title="No pudimos conectar con el servidor" body={healthError} />
      ) : null}

      {health && !health.supabase.configured ? (
        <Banner
          tone="bad"
          title="Tu cuenta online está en mantenimiento"
          body="Falta completar la conexión de base de datos en el servidor."
        />
      ) : null}

      {error ? (
        <Banner tone="bad" title="No se pudo completar la acción" body={error} onClose={state.clearError} />
      ) : null}

      {notice ? (
        <Banner tone={notice.tone} title={notice.title} body={notice.body} onClose={state.clearNotice} />
      ) : null}

      {!sessionReady ? (
        <Card className="flex items-center justify-center gap-2 px-4 py-12 text-[14px] text-muted">
          <Loader2 className="size-4 animate-spin" />
          Cargando tu cuenta…
        </Card>
      ) : session ? (
        <>
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-paper-2 text-ink">
              <ShieldCheck className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-[15px] font-semibold">
                  {me?.user.displayName ?? session.user.name ?? session.user.email ?? 'Tu cuenta'}
                </p>
                {me?.tenant.role === 'member' ? <Chip tone="neutral">Miembro</Chip> : null}
              </div>
              <p className="truncate text-[13px] text-muted">
                {session.user.email ?? 'Sesión activa'} · {me?.tenant.name ?? 'Cargando espacio…'}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void state.logout()}>
              <LogOut className="size-4" />
              Cerrar sesión
            </Button>
          </Card>

          <MlConnectionCard
            me={me}
            ml={ml}
            health={health}
            busy={busy}
            onConnect={() => void state.connectMl()}
            onSync={() => void state.syncNow()}
            onDisconnect={() => void state.disconnectMl()}
          />

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Objetos" value={String(items.length)} />
            <Stat label="Publicados" value={String(publishedCount)} tone="good" />
            <Stat
              label="Preguntas"
              value={String(pendingQuestions.length)}
              tone={pendingQuestions.length ? 'bad' : undefined}
            />
            <Stat label="Sitio" value={site} hint={currency} />
          </div>

          <ItemsSection
            items={items}
            mlConnected={Boolean(ml?.connected)}
            currency={currency}
            site={site}
            refreshing={busy === 'refresh'}
            onRefresh={() => void state.refreshAll()}
          />

          <QuestionsSection
            questions={questions}
            items={items}
            mlConnected={Boolean(ml?.connected)}
            replying={busy === 'reply'}
            onReply={state.reply}
          />
        </>
      ) : isCloudConfigured() ? (
        <MagicLinkCard onNavigate={onNavigate} />
      ) : null}

      <p className="px-1 text-center text-[13px] leading-snug text-muted">
        Solva nunca pide tu contraseña de Mercado Libre. La autorización se hace en el sitio
        oficial de Mercado Libre y las credenciales quedan cifradas en el servidor.
      </p>
    </div>
  )
}

export default AccountPage
