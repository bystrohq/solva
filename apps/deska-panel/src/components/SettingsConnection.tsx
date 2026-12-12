import { Plug } from 'lucide-react'
import type { MlTokenHealth } from '@solva/shared'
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
  const showDevDataSwitch = import.meta.env.DEV || state.runtime === 'local'

  return (
    <>
      {showDevDataSwitch ? (
        <SettingsBlock title="Datos">
          <SettingsPanel>
            <Segmented
              value={state.mode}
              size="md"
              options={[
                { value: 'mock', label: 'Simulación' },
                { value: 'live', label: 'Conectado' },
              ]}
              onChange={(mode) => void commands.setMode(mode)}
            />
            <p className="mt-2.5 text-[15px] leading-snug text-muted">
              {real
                ? 'Conectado a tu cuenta y tasación en tiempo real.'
                : folderMode
                  ? 'Modo carpeta sin red: los datos viven en el panel y las acciones MCP son la entrada.'
                  : 'Modo de ejemplo local.'}
            </p>
          </SettingsPanel>
        </SettingsBlock>
      ) : null}

      <SettingsBlock title="Mercado Libre">
        <SettingsPanel>
          <div className="flex items-center gap-3">
            <span
              className={cx(
                'grid size-9 shrink-0 place-items-center rounded-full',
                ml.connected ? 'bg-good-soft text-good' : 'bg-paper-2 text-muted',
              )}
            >
              <Plug className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold">
                {ml.connected ? (ml.nickname ?? 'Cuenta conectada') : 'Sin conectar'}
              </div>
              <div className="text-[14px] text-muted">
                {ml.connected ? 'Conectada' : 'Desconectada'} · {SESSION_LABEL[ml.tokenHealth]}
                {real ? '' : ' · demo'}
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => void commands.connectMl()}>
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
                    'rounded-xl px-3 py-2 text-left transition-[background-color,color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45',
                    active ? 'bg-ink text-paper' : 'bg-paper-2 hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
                  )}
                >
                  <span className="block text-[15px] font-semibold">{option.country}</span>
                  <span className={cx('block text-[14px]', active ? 'opacity-70' : 'text-muted')}>
                    {option.site} · {option.currency}
                  </span>
                </button>
              )
            })}
          </div>
          {real ? (
            <p className="mt-2.5 text-[15px] leading-snug text-muted">
              El país corresponde a tu cuenta conectada. Las credenciales nunca llegan al panel.
            </p>
          ) : null}
        </SettingsPanel>
      </SettingsBlock>
    </>
  )
}
