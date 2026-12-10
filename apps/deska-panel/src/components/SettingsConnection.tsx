import { Info, Plug } from 'lucide-react'
import type { MlTokenHealth } from '@vendetodo/shared'
import { SITE_OPTIONS } from '../lib/constants'
import type { AppState, PanelCommands } from '../lib/model'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'
import { Button, Segmented, cx } from './ui'

const SESSION_LABEL: Record<MlTokenHealth, string> = {
  ok: 'sesión vigente',
  expiring: 'sesión por vencer',
  expired: 'sesión vencida',
  missing: 'sin credenciales',
}

export function SettingsConnection({
  state,
  commands,
}: {
  state: AppState
  commands: PanelCommands
}) {
  const ml = state.snapshot.ml
  const folderMode = state.runtime === 'deska'
  const real = state.mode === 'live'

  return (
    <>
      <SettingsBlock title="Datos">
        <SettingsPanel>
          <Segmented
            value={state.mode}
            size="md"
            options={[
              { value: 'mock', label: 'Simulación' },
              { value: 'live', label: 'Backend real' },
            ]}
            onChange={(mode) => void commands.setMode(mode)}
          />
          <p className="mt-2 text-[11px] leading-snug text-muted">
            {real
              ? 'Los datos vienen del servidor que corre en tu computadora (localhost:3456). Los pasos que el servidor todavía no implementa se simulan y el panel te avisa.'
              : 'Detección, publicaciones y preguntas son de ejemplo y se calculan acá. Nada sale a internet. El neto usa la tabla de costos del contrato.'}
          </p>
          {folderMode ? (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug">
              <Info className="mt-px size-3.5 shrink-0 text-info" />
              Cargado como carpeta, el panel no tiene red: sólo funciona la simulación. Para usar
              el backend real, abrilo en Deska como página de localhost.
            </p>
          ) : null}
          {state.serverNote ? (
            <p className="mt-2 rounded-[8px] border border-line bg-paper-2 px-2 py-1.5 text-[10.5px] leading-snug">
              <strong className="font-semibold">Último aviso:</strong> {state.serverNote}
            </p>
          ) : null}
        </SettingsPanel>
      </SettingsBlock>

      <SettingsBlock title="Mercado Libre">
        <SettingsPanel>
          <div className="flex items-center gap-2.5">
            <span
              className={cx(
                'grid size-8 shrink-0 place-items-center rounded-[9px]',
                ml.connected ? 'bg-good-soft text-good' : 'bg-paper-2 text-muted',
              )}
            >
              <Plug className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] font-semibold">
                {ml.connected ? (ml.nickname ?? 'Cuenta conectada') : 'Sin conectar'}
              </div>
              <div className="text-[10.5px] text-muted">
                {ml.connected ? 'Conectada' : 'Desconectada'} · {SESSION_LABEL[ml.tokenHealth]}
                {real ? '' : ' · demostración'}
              </div>
            </div>
            <Button size="sm" variant="primary" onClick={() => void commands.connectMl()}>
              {ml.connected ? 'Reconectar' : 'Conectar'}
            </Button>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="País">
            {SITE_OPTIONS.map((option) => {
              const active = ml.siteId === option.site
              return (
                <button
                  key={option.site}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={real && !active}
                  onClick={() => void commands.setSite(option.site)}
                  className={cx(
                    'rounded-[9px] border px-2 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-45',
                    active ? 'border-ink bg-ink text-paper' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className="block text-[11px] font-semibold">{option.country}</span>
                  <span className={cx('block text-[10px]', active ? 'text-accent' : 'text-muted')}>
                    {option.site} · {option.currency}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-[10.5px] leading-snug text-muted">
            {real
              ? 'Con el backend real el país lo define el servidor. El login se abre en el navegador y los tokens quedan cifrados allá: el panel nunca los ve.'
              : 'Cambiar de país reinicia precios, decisiones y publicaciones de ejemplo.'}
          </p>
        </SettingsPanel>
      </SettingsBlock>
    </>
  )
}
