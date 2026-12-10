import { Check, Copy, Info, Plug, RefreshCw, Server, Sparkles, Terminal } from 'lucide-react'
import { useState } from 'react'
import type { CountrySite, ItemSize, NegotiationTone } from '@vendetodo/shared'
import { CONTRACT_VERSION } from '@vendetodo/shared'
import { Button, Chip, Field, Modal, MoneyInput, Segmented, Switch } from '../components/ui'
import {
  DECLARED_ACTIONS,
  PRODUCT_ACTIONS,
  SITE_OPTIONS,
  SIZE_LABEL,
  SIZE_OPTIONS,
  TONE_LABEL,
  TONE_OPTIONS,
} from '../lib/constants'
import { money } from '../lib/format'
import { useStore } from '../lib/store'

export default function SettingsSheet() {
  const { state, commands } = useStore()
  const [copied, setCopied] = useState<string | null>(null)
  const site = state.snapshot.ml.siteId
  const currency = state.snapshot.evaluation?.currency ?? 'ARS'
  const policy = state.snapshot.policy
  const example = `Usá panel_action con panel "vendetodo-room" y action "list_inventory_status" (input {}).`

  const copy = (text: string, key: string) => {
    void commands.copy(text, key).then(() => {
      setCopied(key)
      setTimeout(() => setCopied(null), 1600)
    })
  }

  return (
    <Modal
      open={state.settingsOpen}
      onClose={commands.closeSettings}
      title="Ajustes del panel"
      subtitle="Datos, Mercado Libre y cómo lo maneja el agente."
      width="max-w-[620px]"
      footer={
        <>
          <span className="mr-auto text-[10px] text-muted">
            Contrato {CONTRACT_VERSION} · {state.runtime === 'deska' ? 'carpeta Deska' : state.runtime === 'local' ? 'servidor local' : 'navegador'}
          </span>
          <Button variant="secondary" onClick={commands.closeSettings}>
            Listo
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <section>
          <h3 className="label">Datos</h3>
          <div className="mt-1.5 rounded-[12px] border border-line bg-card p-3">
            <Segmented
              value={state.mode}
              size="md"
              options={[
                { value: 'mock', label: 'Simulación local' },
                { value: 'live', label: 'Backend real' },
              ]}
              onChange={(value) => void commands.setMode(value)}
            />
            <p className="mt-2 text-[10.5px] leading-snug text-muted">
              {state.mode === 'mock'
                ? 'No necesita servidor ni cuenta: la detección, el neto y las preguntas se calculan acá. Es el modo de la demo si algo falla.'
                : 'Lee http://localhost:3456/api/state y escucha el stream SSE. Si un endpoint todavía devuelve 501, el panel lo avisa y sigue en simulación para ese paso.'}
            </p>
            {state.runtime === 'deska' ? (
              <p className="mt-1.5 flex items-start gap-1 text-[10px] text-bad">
                <Info className="mt-0.5 size-3 shrink-0" />
                Cargado como carpeta: Deska no le da red al paquete. El backend se usa abriendo el panel como página de localhost.
              </p>
            ) : null}
            {state.serverNote ? (
              <p className="mt-1.5 rounded-[8px] bg-bad-soft px-2 py-1 text-[10px] text-bad">{state.serverNote}</p>
            ) : null}
          </div>
        </section>

        <section>
          <h3 className="label">Mercado Libre</h3>
          <div className="mt-1.5 rounded-[12px] border border-line bg-card p-3">
            <div className="flex items-center gap-2">
              <span
                className={`grid size-8 place-items-center rounded-[9px] ${
                  state.snapshot.ml.connected ? 'bg-good-soft text-good' : 'bg-paper-2 text-muted'
                }`}
              >
                <Plug className="size-4" />
              </span>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold">
                  {state.snapshot.ml.connected ? 'Conectado' : 'Sin conectar'}
                  <span className="ml-1.5 font-normal text-muted">
                    {state.snapshot.ml.nickname ?? 'cuenta de demostración'}
                  </span>
                </div>
                <div className="text-[10px] text-muted">
                  {site} · token {state.snapshot.ml.tokenHealth}
                </div>
              </div>
              <Button
                size="sm"
                variant="primary"
                className="ml-auto"
                onClick={() => void commands.connectMl()}
              >
                {state.snapshot.ml.connected ? 'Reconectar' : 'Conectar'}
              </Button>
            </div>
            <div className="mt-2.5 flex items-center gap-1.5">
              {SITE_OPTIONS.map((option) => (
                <button
                  key={option.site}
                  type="button"
                  onClick={() => void commands.setSite(option.site)}
                  className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${
                    site === option.site
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line text-muted hover:text-ink'
                  }`}
                >
                  {option.flag} {option.country} · {option.currency}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] leading-snug text-muted">
              El login real abre <code className="rounded bg-paper-2 px-1">/api/ml/auth</code> en el navegador y vuelve por <code className="rounded bg-paper-2 px-1">/api/ml/callback</code>. Los tokens quedan cifrados en el servidor: el panel nunca los ve.
            </p>
          </div>
        </section>

        <section>
          <h3 className="label">Cómo vender</h3>
          <div className="mt-1.5 space-y-2">
            <div className="rounded-[12px] border border-line bg-card p-3">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-semibold">La recomendación prioriza</span>
                <div className="ml-auto">
                  <Segmented
                    value={state.settings.goal}
                    options={[
                      { value: 'money', label: 'Más plata' },
                      { value: 'speed', label: 'Más rápido' },
                    ]}
                    onChange={(goal) => commands.setSettings({ goal })}
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[10px] leading-snug text-muted">
                “Más plata” compara el neto en el bolsillo. “Más rápido” prioriza el alcance de Mercado Libre.
              </p>
            </div>

            <Switch
              checked={state.settings.autoPilot}
              onChange={(autoPilot) => commands.setSettings({ autoPilot })}
              label="Piloto automático"
              hint="Responde sin aprobación si el texto pasa el anti-ban. Si no, queda el borrador."
            />

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[12px] border border-line bg-card p-3">
                <Field label="Regateo esperado" hint="En mano a mano, sobre el precio.">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="range"
                      min={0}
                      max={30}
                      value={state.settings.directHagglePct}
                      onChange={(event) =>
                        commands.setSettings({ directHagglePct: Number(event.target.value) })
                      }
                      className="h-1.5 flex-1 accent-[var(--vt-ink)]"
                    />
                    <span className="w-8 text-right text-[11px] font-semibold tabular-nums">
                      {state.settings.directHagglePct}%
                    </span>
                  </div>
                </Field>
              </div>
              <div className="rounded-[12px] border border-line bg-card p-3">
                <Field label="Embalaje y viaje" hint="Sólo para envíos de ML.">
                  <MoneyInput
                    value={state.settings.packingBySite[site]}
                    currency={currency}
                    onChange={(value) =>
                      commands.setSettings({
                        packingBySite: { ...state.settings.packingBySite, [site]: value },
                      })
                    }
                  />
                </Field>
              </div>
            </div>

            {policy ? (
              <div className="rounded-[12px] border border-line bg-card p-3">
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] font-semibold">Política de negociación</span>
                  <Chip tone="outline" className="ml-auto">
                    piso {money(policy.floorPrice, currency)}
                  </Chip>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-2 text-[10px] text-muted">
                  <div>
                    <span className="label">Objetivo</span>
                    <div className="text-[12px] font-semibold text-ink">{money(policy.targetPrice, currency)}</div>
                  </div>
                  <div>
                    <span className="label">Descuento</span>
                    <div className="text-[12px] font-semibold text-ink">{policy.maxAutoDiscountPct}%</div>
                  </div>
                  <div>
                    <span className="label">Tono</span>
                    <div className="mt-0.5 flex gap-0.5">
                      {TONE_OPTIONS.map((tone: NegotiationTone) => (
                        <button
                          key={tone}
                          type="button"
                          onClick={() => commands.setTone(tone)}
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                            policy.tone === tone ? 'bg-ink text-paper' : 'border border-line text-muted'
                          }`}
                        >
                          {TONE_LABEL[tone]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="rounded-[12px] border border-line bg-card p-3">
              <Field label="Tamaño por ítem" hint="El envío de ML cambia con el tamaño.">
                <div className="flex gap-1">
                  {SIZE_OPTIONS.map((size: ItemSize) => (
                    <Chip key={size} tone="neutral">
                      {SIZE_LABEL[size]}
                    </Chip>
                  ))}
                </div>
              </Field>
            </div>
          </div>
        </section>

        <section>
          <h3 className="label">Apariencia</h3>
          <div className="mt-1.5 flex items-center gap-2 rounded-[12px] border border-line bg-card p-3">
            <span className="text-[11.5px] font-semibold">Tema</span>
            <div className="ml-auto">
              <Segmented
                value={state.settings.theme}
                options={[
                  { value: 'auto', label: 'Deska' },
                  { value: 'light', label: 'Papel' },
                  { value: 'dark', label: 'Noche' },
                ]}
                onChange={(theme) => commands.setSettings({ theme })}
              />
            </div>
          </div>
        </section>

        <section>
          <h3 className="label">Acciones para agentes</h3>
          <div className="mt-1.5 rounded-[12px] border border-line bg-card p-3">
            <div className="flex items-center gap-2">
              <Terminal className="size-3.5 text-muted" />
              <span className="text-[11.5px] font-semibold">MCP del panel</span>
              <Chip tone="good" className="ml-auto">
                {DECLARED_ACTIONS.length} declaradas
              </Chip>
              <Chip tone="info">{PRODUCT_ACTIONS.length} en propuesta</Chip>
            </div>
            <p className="mt-1.5 text-[10px] leading-snug text-muted">
              {example} El panel responde aunque esté cerrado: Deska levanta una copia oculta (
              <code className="rounded bg-paper-2 px-1">place: connector</code>).
            </p>

            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {DECLARED_ACTIONS.map((action) => (
                <div key={action.name} className="rounded-[8px] border border-line bg-paper px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    <Check className="size-2.5 text-good" />
                    <code className="truncate text-[9.5px] font-semibold">{action.name}</code>
                    <span className="ml-auto text-[8px] uppercase tracking-wide text-faint">{action.kind}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[9px] text-muted">{action.hint}</p>
                </div>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {PRODUCT_ACTIONS.map((action) => (
                <div key={action.name} className="rounded-[8px] border border-dashed border-line-strong bg-paper px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    <Sparkles className="size-2.5 text-info" />
                    <code className="truncate text-[9.5px] font-semibold">{action.name}</code>
                    <span className="ml-auto text-[8px] uppercase tracking-wide text-faint">{action.kind}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[9px] text-muted">{action.hint}</p>
                </div>
              ))}
            </div>

            <div className="mt-2 flex items-center gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => copy(example, 'Ejemplo')}>
                <Copy className="size-3" /> {copied === 'Ejemplo' ? 'Copiado' : 'Copiar ejemplo'}
              </Button>
              <span className="text-[9px] text-faint">
                Los 6 verbos de producto esperan el issue <code>contract-change</code>.
              </span>
            </div>
          </div>
        </section>

        <section>
          <h3 className="label">Diagnóstico</h3>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            <div className="rounded-[12px] border border-line bg-card p-2.5">
              <div className="flex items-center gap-1 text-[10px] font-semibold text-muted">
                <Server className="size-3" /> Runtime
              </div>
              <div className="mt-0.5 text-[12px] font-semibold">
                {state.runtime === 'local' ? 'Servidor local' : state.runtime === 'deska' ? 'Deska carpeta' : 'Navegador'}
              </div>
              <div className="text-[9.5px] text-muted">
                {state.mode === 'live' ? 'datos del server' : 'datos simulados'}
              </div>
            </div>
            <div className="rounded-[12px] border border-line bg-card p-2.5">
              <div className="flex items-center gap-1 text-[10px] font-semibold text-muted">
                <RefreshCw className="size-3" /> Último snapshot
              </div>
              <div className="mt-0.5 text-[12px] font-semibold">
                {state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleTimeString('es-AR') : 'local'}
              </div>
              <div className="text-[9.5px] text-muted">{state.snapshot.updatedAt.slice(0, 10)}</div>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  )
}
