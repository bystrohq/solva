import { currencyForSite, type NegotiationTone } from '@solva/shared'
import { Check, Loader2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { TONE_LABEL, TONE_OPTIONS } from '../lib/constants'
import type { AppState, PanelCommands } from '../lib/model'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'
import { Button, Field, MoneyInput, RangeSlider, Segmented, Switch } from './ui'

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
  const fallbackTarget = policy?.targetPrice ?? 100_000
  const fallbackFloor = policy?.floorPrice ?? Math.round(fallbackTarget * 0.75)

  const [floorPrice, setFloorPrice] = useState(fallbackFloor)
  const [targetPrice, setTargetPrice] = useState(fallbackTarget)
  const [maxAutoDiscountPct, setMaxAutoDiscountPct] = useState(policy?.maxAutoDiscountPct ?? 12)
  const [tone, setTone] = useState<NegotiationTone>(policy?.tone ?? 'friendly')
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setFloorPrice(policy?.floorPrice ?? Math.round((policy?.targetPrice ?? 100_000) * 0.75))
    setTargetPrice(policy?.targetPrice ?? 100_000)
    setMaxAutoDiscountPct(policy?.maxAutoDiscountPct ?? 12)
    setTone(policy?.tone ?? 'friendly')
  }, [
    policy?.floorPrice,
    policy?.targetPrice,
    policy?.maxAutoDiscountPct,
    policy?.tone,
    policy?.updatedAt,
  ])

  const invalidRange = floorPrice > targetPrice
  const hasChanges =
    !policy ||
    floorPrice !== policy.floorPrice ||
    targetPrice !== policy.targetPrice ||
    maxAutoDiscountPct !== policy.maxAutoDiscountPct ||
    tone !== policy.tone

  const onSubmitPolicy = async (event: FormEvent) => {
    event.preventDefault()
    if (invalidRange || saving) return
    setSaving(true)
    setSavedNotice(false)
    try {
      const ok = await commands.updatePolicy({
        floorPrice,
        targetPrice,
        maxAutoDiscountPct,
        tone,
      })
      if (ok) {
        setSavedNotice(true)
        commands.toast('ok', 'Reglas de negociación guardadas.')
      }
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

      <div className="grid grid-cols-2 gap-2">
        <SettingsPanel>
          <Field label="Regateo esperado" htmlFor="settings-haggle" hint="En mano a mano.">
            <div className="flex h-10 items-center gap-3">
              <RangeSlider
                id="settings-haggle"
                min={0}
                max={30}
                value={settings.directHagglePct}
                onChange={(directHagglePct) => commands.setSettings({ directHagglePct })}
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
        <form onSubmit={(event) => void onSubmitPolicy(event)} className="space-y-3" noValidate>
          <div>
            <div className="text-[14px] font-semibold">Reglas de negociación</div>
            <p className="mt-0.5 text-[13px] leading-snug text-muted">
              El agente usa estos límites para responder ofertas sin regalar margen.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="Precio mínimo (piso)" htmlFor="settings-policy-floor">
              <MoneyInput
                id="settings-policy-floor"
                value={floorPrice}
                currency={currency}
                className="bg-card!"
                onChange={(value) => {
                  setFloorPrice(value)
                  setSavedNotice(false)
                }}
              />
            </Field>
            <Field label="Precio objetivo" htmlFor="settings-policy-target">
              <MoneyInput
                id="settings-policy-target"
                value={targetPrice}
                currency={currency}
                className="bg-card!"
                onChange={(value) => {
                  setTargetPrice(value)
                  setSavedNotice(false)
                }}
              />
            </Field>
          </div>

          <Field
            label="Descuento máximo"
            htmlFor="settings-policy-discount"
            hint="Hasta qué porcentaje puede bajar en una contraoferta automática."
          >
            <div className="flex h-10 items-center gap-3">
              <RangeSlider
                id="settings-policy-discount"
                min={0}
                max={80}
                value={maxAutoDiscountPct}
                onChange={(nextDiscount) => {
                  setMaxAutoDiscountPct(nextDiscount)
                  setSavedNotice(false)
                }}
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
              onChange={(nextTone) => {
                setTone(nextTone)
                setSavedNotice(false)
              }}
            />
          </div>

          {invalidRange ? (
            <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2 text-[13px] font-medium text-bad">
              El precio mínimo no puede ser mayor al precio objetivo.
            </p>
          ) : null}

          <div className="flex items-center gap-2 pt-1">
            {savedNotice && !hasChanges ? (
              <span className="inline-flex items-center gap-1 text-[13px] font-medium text-good">
                <Check className="size-3.5" strokeWidth={3} />
                Guardado
              </span>
            ) : null}
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={invalidRange || saving || !hasChanges}
              className="ml-auto"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {saving ? 'Guardando…' : 'Guardar reglas'}
            </Button>
          </div>
        </form>
      </SettingsPanel>
    </SettingsBlock>
  )
}
