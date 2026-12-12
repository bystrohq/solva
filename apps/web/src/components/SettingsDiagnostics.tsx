import { CONTRACT_VERSION } from '@solva/shared'
import { API_BASE } from '../lib/api'
import { CLOUD_API_BASE } from '../lib/cloud'
import type { AppState, Runtime } from '../lib/model'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'

const RUNTIME_LABEL: Record<Runtime, string> = {
  booting: 'Arrancando',
  browser: 'Navegador, sin servidor',
  local: 'Navegador, con servidor local',
}

function streamLabel(state: AppState): string {
  if (state.mode === 'mock') return 'Apagado (simulación)'
  if (state.connection === 'live') return 'SSE conectado'
  return state.connection === 'connecting' ? 'SSE conectando' : 'SSE sin conexión'
}

function dateTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return 'sin fecha'
  return date.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' })
}

function aiLabel(state: AppState): string {
  if (state.settings.cloudAi === false) return 'Local del navegador (sin red)'
  if (state.mode === 'live') return 'Servidor local'
  return CLOUD_API_BASE ? `Cloud · ${CLOUD_API_BASE}` : 'Local del navegador'
}

export function SettingsDiagnostics({ state }: { state: AppState }) {
  const rows: [string, string][] = [
    ['Runtime', RUNTIME_LABEL[state.runtime]],
    ['Modo de datos', state.mode === 'live' ? 'Real' : 'Mock'],
    ['IA', aiLabel(state)],
    ['Stream', streamLabel(state)],
    ['Servidor', API_BASE],
    ['Último snapshot', dateTime(state.snapshot.updatedAt)],
    [
      'Última lectura del servidor',
      state.lastSyncAt ? dateTime(state.lastSyncAt) : 'Todavía ninguna',
    ],
    ['Contrato', CONTRACT_VERSION],
    ['Storage', 'localStorage del navegador'],
    [
      'Contenido',
      `${state.snapshot.items.length} ítems, ${state.snapshot.questions.length} preguntas`,
    ],
  ]

  return (
    <>
      <SettingsBlock title="Diagnóstico">
        <SettingsPanel>
          <dl className="m-0 space-y-1.5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-3">
                <dt className="shrink-0 text-[13px] text-muted">{label}</dt>
                <dd className="num m-0 min-w-0 flex-1 break-words text-right text-[14px] font-medium">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </SettingsPanel>
      </SettingsBlock>

      <p className="text-[13px] leading-snug text-muted">
        <strong className="display text-[15px] text-ink">Solva v1</strong> · Bystro Labs. El
        panel no guarda secretos: las credenciales de Mercado Libre viven cifradas en el servidor.
      </p>
    </>
  )
}
