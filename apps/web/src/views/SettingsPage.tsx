/**
 * Ajustes como página (`/ajustes`).
 *
 * Antes era un modal con todo apilado. Como página hay lugar para leer, el
 * estado de la conexión queda a la vista y lo de agentes vive en "Avanzado".
 * Los cambios se guardan solos en `localStorage`, igual que en la app.
 */
import { ArrowLeft, ChevronDown, Cloud, Download } from 'lucide-react'
import { useEffect } from 'react'
import { SettingsActions } from '../components/SettingsActions'
import { SettingsBlock, SettingsPanel } from '../components/SettingsBlock'
import { SettingsConnection } from '../components/SettingsConnection'
import { SettingsDiagnostics } from '../components/SettingsDiagnostics'
import { SettingsSelling } from '../components/SettingsSelling'
import { StatusToast } from '../components/StatusToast'
import { useInstallPrompt } from '../components/installPrompt'
import { Button, Card, Segmented, cx } from '../components/ui'
import { isCloudConfigured } from '../lib/cloud'
import { useStore } from '../lib/store'

const HOVER_ON_PAPER_2 = 'hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_86%,var(--solva-ink))]'

export default function SettingsPage() {
  const { state, commands } = useStore()
  const { install } = useInstallPrompt()

  useEffect(() => {
    if (state.ready) document.title = 'Ajustes · Solva'
  }, [state.ready])

  if (!state.ready) {
    return (
      <div className="page grid place-items-center bg-paper text-ink">
        <div className="flex flex-col items-center gap-3">
          <div className="h-1 w-24 overflow-hidden rounded-full bg-paper-2">
            <div className="scanning h-full w-full rounded-full bg-accent" />
          </div>
          <p className="text-[14px] text-muted">Preparando tus ajustes…</p>
        </div>
      </div>
    )
  }

  const ml = state.snapshot.ml
  const modeLabel =
    state.mode === 'mock'
      ? 'Simulación'
      : state.connection === 'live'
        ? 'En vivo'
        : 'Reconectando'
  const dot =
    state.mode === 'mock'
      ? 'bg-accent'
      : state.connection === 'live'
        ? 'live-dot bg-good'
        : 'bg-bad'

  return (
    <div className="page bg-paper-2 text-ink">
      <header className="sticky top-0 z-20 bg-paper-2/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[720px] items-center gap-3 px-4 pt-[var(--solva-safe-top)]">
          <a
            href="/"
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[13px] font-semibold text-muted transition-colors hover:text-ink',
              HOVER_ON_PAPER_2,
            )}
          >
            <ArrowLeft className="size-4" />
            Volver a la app
          </a>
          <span
            title={`${modeLabel} · Mercado Libre ${ml.siteId}`}
            className="ml-auto inline-flex items-center gap-2 text-[13px] font-semibold text-muted"
          >
            <span className={cx('size-2 rounded-full', dot)} />
            {modeLabel} · {ml.siteId}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[720px] px-4 pb-[calc(32px+var(--solva-safe-bottom))] pt-3">
        <div className="mb-5 px-1">
          <h1 className="display text-[26px] leading-tight">Ajustes</h1>
          <p className="mt-1 text-[14px] leading-snug text-muted">
            Se guardan solos y quedan en este dispositivo.
          </p>
        </div>

        <div className="space-y-4">
          <CloudCard />
          <Card className="space-y-6 p-4 sm:p-5">
            <SettingsConnection state={state} commands={commands} />
            <SettingsSelling state={state} commands={commands} />
            <SettingsBlock title="Apariencia">
              <SettingsPanel className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-[14px] font-semibold">Tema</span>
                <Segmented
                  value={state.settings.theme}
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'light', label: 'Claro' },
                    { value: 'dark', label: 'Oscuro' },
                  ]}
                  onChange={(theme) => commands.setSettings({ theme })}
                />
              </SettingsPanel>
              {install ? (
                <SettingsPanel className="flex items-center gap-2">
                  <span className="mr-auto text-[14px] font-semibold">App en este dispositivo</span>
                  <Button size="sm" variant="primary" onClick={() => void install()}>
                    <Download className="size-4" /> Instalar
                  </Button>
                </SettingsPanel>
              ) : null}
            </SettingsBlock>
          </Card>

          <Card className="p-4 sm:p-5">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
                <ChevronDown className="size-4 shrink-0 text-muted transition-transform duration-150 group-open:rotate-180" />
                Avanzado
                <span className="ml-auto text-[13px] font-medium text-muted">
                  Agentes y diagnóstico
                </span>
              </summary>
              <div className="mt-5 space-y-6">
                <SettingsActions state={state} commands={commands} />
                <SettingsDiagnostics state={state} />
              </div>
            </details>
          </Card>
        </div>

        <p className="mt-6 px-1 text-center text-[13px] leading-snug text-muted">
          Solva v1 · Bystro Labs. Los tokens de Mercado Libre viven cifrados en el servidor, nunca
          acá.
        </p>
      </main>

      {state.toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(20px+var(--solva-safe-bottom))] z-[160] flex justify-center px-4">
          <StatusToast toast={state.toast} />
        </div>
      ) : null}
    </div>
  )
}

function CloudCard() {
  const cloud = isCloudConfigured()
  return (
    <Card className="flex flex-wrap items-center gap-3 p-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
        <Cloud className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold">Cuenta cloud</div>
        <p className="text-[13px] leading-snug text-muted">
          {cloud
            ? 'Tus publicaciones y preguntas reales, desde cualquier dispositivo.'
            : 'Falta configurar Supabase en este build.'}
        </p>
      </div>
      <a
        href="/cuenta"
        className={cx(
          'inline-flex h-9 shrink-0 items-center justify-center rounded-full px-3.5 text-[14px] font-semibold transition-[background-color,filter,transform] duration-150 active:scale-[0.97]',
          cloud
            ? 'bg-accent text-accent-ink hover:brightness-95'
            : 'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
        )}
      >
        Abrir
      </a>
    </Card>
  )
}
