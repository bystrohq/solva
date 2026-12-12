import { currencyForSite, type NegotiationTone } from '@solva/shared'
import { AlertCircle, Check, Loader2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { TONE_LABEL, TONE_OPTIONS } from '../lib/constants'
import type { AppState, PanelCommands } from '../lib/model'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'
import { Button, Field, MoneyInput, Segmented, Switch } from './ui'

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
  const fallbackTarget =
    state.snapshot.items.find((item) => item.id === state.snapshot.activeItemId)?.price ??
    state.snapshot.items[0]?.price ??
    0

  const [floorPrice, setFloorPrice] = useState(
    () => policy?.floorPrice ?? Math.round(fallbackTarget * 0.7),
  )
  const [targetPrice, setTargetPrice] = useState(() => policy?.targetPrice ?? fallbackTarget)
  const [maxAutoDiscountPct, setMaxAutoDiscountPct] = useState(
    () => policy?.maxAutoDiscountPct ?? 15,
  )
  const [tone, setTone] = useState<NegotiationTone>(() => policy?.tone ?? 'friendly')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!policy) return
    setFloorPrice(policy.floorPrice)
    setTargetPrice(policy.targetPrice)
    setMaxAutoDiscountPct(policy.maxAutoDiscountPct)
    setTone(policy.tone)
  }, [
    policy?.updatedAt,
    policy?.floorPrice,
    policy?.targetPrice,
    policy?.maxAutoDiscountPct,
    policy?.tone,
  ])

  const invalidFloor = floorPrice > targetPrice
  const dirty =
    !policy ||
    floorPrice !== policy.floorPrice ||
    targetPrice !== policy.targetPrice ||
    maxAutoDiscountPct !== policy.maxAutoDiscountPct ||
    tone !== policy.tone

  const handleSavePolicy = async (event: FormEvent) => {
    event.preventDefault()
    if (invalidFloor || saving) return
    setSaving(true)
    try {
      await commands.updatePolicy({
        floorPrice,
        targetPrice,
        maxAutoDiscountPct,
        tone,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsBlock title="Cómo vender">
      <SettingsPanel className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">Priorizar</div>
          <p className="text-[13px] leading-snug text-muted">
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

      <div className="grid grid-cols-1 gap-2 min-[440px]:grid-cols-2">
        <SettingsPanel>
          <Field label="Regateo esperado" htmlFor="settings-haggle" hint="En mano a mano.">
            <div className="flex h-10 items-center gap-2">
              <input
                id="settings-haggle"
                type="range"
                min={0}
                max={30}
                value={settings.directHagglePct}
                onChange={(event) =>
                  commands.setSettings({ directHagglePct: Number(event.target.value) })
                }
                className="h-1.5 min-w-0 flex-1 accent-[var(--solva-ink)]"
              />
              <span className="num w-9 text-right text-[14px] font-semibold">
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
        <form onSubmit={(event) => void handleSavePolicy(event)} className="space-y-3">
          <div>
            <div className="text-[14px] font-semibold">Reglas de negociación</div>
            <p className="mt-0.5 text-[13px] leading-snug text-muted">
              El agente usa estos límites para responder ofertas sin regalar margen.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 min-[440px]:grid-cols-2">
            <Field label="Precio mínimo (piso)" htmlFor="settings-policy-floor">
              <MoneyInput
                id="settings-policy-floor"
                value={floorPrice}
                currency={currency}
                className="bg-card!"
                onChange={setFloorPrice}
              />
            </Field>
            <Field label="Precio objetivo" htmlFor="settings-policy-target">
              <MoneyInput
                id="settings-policy-target"
                value={targetPrice}
                currency={currency}
                className="bg-card!"
                onChange={setTargetPrice}
              />
            </Field>
          </div>

          <Field
            label="Descuento máximo"
            htmlFor="settings-policy-discount"
            hint="Tope de rebaja sobre el precio publicado en contraofertas."
          >
            <div className="flex h-10 items-center gap-2">
              <input
                id="settings-policy-discount"
                type="range"
                min={0}
                max={80}
                value={maxAutoDiscountPct}
                onChange={(event) => setMaxAutoDiscountPct(Number(event.target.value))}
                className="h-1.5 min-w-0 flex-1 accent-[var(--solva-ink)]"
              />
              <span className="num w-10 text-right text-[14px] font-semibold">
                {maxAutoDiscountPct}%
              </span>
            </div>
          </Field>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-[14px] font-semibold">Tono</span>
            <Segmented
              value={tone}
              options={TONE_OPTIONS.map((option) => ({ value: option, label: TONE_LABEL[option] }))}
              onChange={setTone}
            />
          </div>

          {invalidFloor ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-bad-soft px-3 py-2 text-[13px] leading-snug text-bad"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>El precio mínimo no puede ser mayor que el precio objetivo.</span>
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-0.5">
            <Button
              type="submit"
              variant="secondary"
              size="md"
              disabled={invalidFloor || saving || !dirty}
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              {saving ? 'Guardando…' : 'Guardar reglas'}
            </Button>
          </div>
        </form>
      </SettingsPanel>
    </SettingsBlock>
  )
}
