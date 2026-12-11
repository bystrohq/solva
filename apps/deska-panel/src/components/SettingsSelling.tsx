import { currencyForSite } from '@vendetodo/shared'
import { TONE_LABEL, TONE_OPTIONS } from '../lib/constants'
import { money } from '../lib/format'
import type { AppState, PanelCommands } from '../lib/model'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'
import { Field, MoneyInput, Segmented, Switch } from './ui'

export function SettingsSelling({
  state,
  commands,
}: {
  state: AppState
  commands: PanelCommands
}) {
  const { settings } = state
  const site = state.snapshot.ml.siteId
  const currency = currencyForSite(site)
  const policy = state.snapshot.policy

  return (
    <SettingsBlock title="Cómo vender">
      <SettingsPanel className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-semibold">Priorizar</div>
          <p className="text-[11.5px] leading-snug text-muted">
            {settings.goal === 'money'
              ? 'El canal que más plata te deja.'
              : 'Vender antes, con el alcance de ML.'}
          </p>
        </div>
        <Segmented
          value={settings.goal}
          options={[
            { value: 'money', label: 'Más plata' },
            { value: 'speed', label: 'Más rápido' },
          ]}
          onChange={(goal) => commands.setSettings({ goal })}
        />
      </SettingsPanel>

      <SettingsPanel>
        <Switch
          checked={settings.autoPilot}
          onChange={(autoPilot) => commands.setSettings({ autoPilot })}
          label="Piloto automático"
          hint="Responde preguntas nuevas sin pedirte aprobación, si pasan el filtro de contacto."
        />
      </SettingsPanel>

      <div className="grid grid-cols-2 gap-2">
        <SettingsPanel>
          <Field label="Regateo esperado" htmlFor="settings-haggle" hint="En mano a mano.">
            <div className="flex h-9 items-center gap-2">
              <input
                id="settings-haggle"
                type="range"
                min={0}
                max={30}
                value={settings.directHagglePct}
                onChange={(event) =>
                  commands.setSettings({ directHagglePct: Number(event.target.value) })
                }
                className="h-1.5 min-w-0 flex-1 accent-[var(--vt-ink)]"
              />
              <span className="num w-9 text-right text-[12.5px] font-semibold">
                {settings.directHagglePct}%
              </span>
            </div>
          </Field>
        </SettingsPanel>
        <SettingsPanel>
          <Field label="Embalaje y viaje" htmlFor="settings-packing" hint="Se resta en cada envío de ML.">
            <MoneyInput
              id="settings-packing"
              value={settings.packingBySite[site]}
              currency={currency}
              className="bg-card!"
              onChange={(value) =>
                commands.setSettings({
                  packingBySite: { ...settings.packingBySite, [site]: value },
                })
              }
            />
          </Field>
        </SettingsPanel>
      </div>

      <SettingsPanel>
        <div className="text-[12.5px] font-semibold">Negociación</div>
        {policy ? (
          <>
            <dl className="mt-2.5 grid grid-cols-3 gap-2">
              <PolicyFigure label="Piso" value={money(policy.floorPrice, currency)} />
              <PolicyFigure label="Objetivo" value={money(policy.targetPrice, currency)} />
              <PolicyFigure label="Descuento máximo" value={`${policy.maxAutoDiscountPct}%`} />
            </dl>
            <div className="mt-3 flex items-center gap-2">
              <span className="mr-auto text-[12px] font-semibold">Tono</span>
              <Segmented
                value={policy.tone}
                options={TONE_OPTIONS.map((tone) => ({ value: tone, label: TONE_LABEL[tone] }))}
                onChange={commands.setTone}
              />
            </div>
            <p className="mt-2.5 text-[11.5px] leading-snug text-muted">
              Piso, objetivo y descuento los fija tu agente con <code>set_negotiation_policy</code>.
            </p>
          </>
        ) : (
          <p className="mt-1 text-[11.5px] leading-snug text-muted">
            Todavía no hay política. Pedile a tu agente que la cree con{' '}
            <code>set_negotiation_policy</code>.
          </p>
        )}
      </SettingsPanel>
    </SettingsBlock>
  )
}

function PolicyFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="label">{label}</dt>
      <dd className="display num m-0 truncate text-[16px]">{value}</dd>
    </div>
  )
}
