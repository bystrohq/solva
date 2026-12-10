import { CONTRACT_VERSION } from '@vendetodo/shared'
import { API_BASE } from '../lib/api'
import type { AppState, Runtime } from '../lib/model'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'

const RUNTIME_LABEL: Record<Runtime, string> = {
  booting: 'Arrancando',
  browser: 'Navegador, sin Deska',
  deska: 'Deska, carpeta sin red',
  local: 'Deska, con servidor local',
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

export function SettingsDiagnostics({ state }: { state: AppState }) {
  const rows: [string, string][] = [
    ['Runtime', RUNTIME_LABEL[state.runtime]],
    ['Modo de datos', state.mode === 'live' ? 'Real' : 'Mock'],
    ['Stream', streamLabel(state)],
    ['Servidor', state.runtime === 'deska' ? 'No disponible sin red' : API_BASE],
    ['Último snapshot', dateTime(state.snapshot.updatedAt)],
    [
      'Última lectura del servidor',
      state.lastSyncAt ? dateTime(state.lastSyncAt) : 'Todavía ninguna',
    ],
    ['Contrato', CONTRACT_VERSION],
    [
      'Storage',
      state.runtime === 'browser' ? 'localStorage del navegador' : 'deska.storage (JSON plano)',
    ],
    [
      'Contenido',
      `${state.snapshot.items.length} ítems, ${state.snapshot.questions.length} preguntas`,
    ],
  ]

  return (
    <>
      <SettingsBlock title="Diagnóstico">
        <SettingsPanel>
          <dl className="m-0 divide-y divide-line">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-3 py-1.5 first:pt-0 last:pb-0">
                <dt className="shrink-0 text-[10.5px] text-muted">{label}</dt>
                <dd className="num m-0 min-w-0 flex-1 break-words text-right text-[11px] font-semibold">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </SettingsPanel>
      </SettingsBlock>

      <SettingsBlock title="Acerca de">
        <p className="text-[11px] leading-snug text-muted">
          <strong className="display text-[13px] text-ink">VendeTodo v1</strong> · Bystro Labs. El
          panel no guarda secretos: las credenciales de Mercado Libre viven cifradas en el
          servidor.
        </p>
      </SettingsBlock>
    </>
  )
}
