import { Plug } from 'lucide-react'
import type { MlTokenHealth } from '@solva/shared'
import { isCloudConfigured } from '../lib/cloud'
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
  const real = state.mode === 'live'
  const cloud = isCloudConfigured()

  return (
    <>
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
              <div className="truncate text-[14px] font-semibold">
                {ml.connected ? (ml.nickname ?? 'Cuenta conectada') : 'Sin conectar'}
              </div>
              <div className="text-[13px] text-muted">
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
                    active
                      ? 'bg-ink text-paper'
                      : 'bg-paper-2 hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
                  )}
                >
                  <span className="block text-[14px] font-semibold">{option.country}</span>
                  <span className={cx('block text-[13px]', active ? 'opacity-70' : 'text-muted')}>
                    {option.site} · {option.currency}
                  </span>
                </button>
              )
            })}
          </div>
          {real ? (
            <p className="mt-2.5 text-[13px] leading-snug text-muted">
              El país lo define el servidor. Los tokens nunca llegan al panel.
            </p>
          ) : null}
        </SettingsPanel>
      </SettingsBlock>

      {/* En producción o cloud no mostramos el selector de simulación/backend. */}
      {!cloud && (import.meta.env.DEV || state.runtime === 'local') ? (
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
            <p className="mt-2.5 text-[14px] leading-snug text-muted">
              {real
                ? 'Conectado en tiempo real con tu cuenta y tus tasaciones.'
                : 'Todo de ejemplo. Nada sale a internet.'}
            </p>
            {state.serverNote ? (
              <p className="mt-2 rounded-xl bg-paper-2 px-3 py-2 text-[13px] leading-snug">
                <strong className="font-semibold">Último aviso:</strong> {state.serverNote}
              </p>
            ) : null}
          </SettingsPanel>
        </SettingsBlock>
      ) : null}
    </>
  )
}
