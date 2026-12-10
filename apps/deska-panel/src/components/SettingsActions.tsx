import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { DECLARED_ACTIONS, PRODUCT_ACTIONS } from '../lib/constants'
import type { AppState, PanelCommands } from '../lib/model'
import { comparisonFor } from '../lib/store'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'
import { Button, Chip, cx } from './ui'

const PANEL_ID = 'vendetodo-room'

/** Input de ejemplo para cada acción declarada, armado con datos de la sala. */
function exampleInput(action: string, state: AppState): Record<string, string | number> {
  const item = state.snapshot.items[0]
  const itemId = item?.id ?? 'itm-sillon'
  const questionId = state.snapshot.questions[0]?.id ?? 'q-1'
  const policy = state.snapshot.policy

  switch (action) {
    case 'focus_item':
      return { itemId }
    case 'apply_evaluation': {
      if (!item) return { itemId }
      const comparison = comparisonFor(state, item)
      return {
        itemId,
        listPrice: comparison.price,
        suggestedPrice: comparison.price,
        netPerUnit: comparison.ml.net,
        totalFees: comparison.ml.totalFees,
        currency: comparison.currency,
      }
    }
    case 'set_negotiation_policy':
      return {
        floorPrice: policy?.floorPrice ?? 1000,
        targetPrice: policy?.targetPrice ?? 1500,
      }
    case 'push_question':
      return { itemId, text: '¿Sigue disponible?' }
    case 'stage_answer':
      return { questionId, answer: 'Sí, sigue disponible.' }
    default:
      return {}
  }
}

export function SettingsActions({
  state,
  commands,
}: {
  state: AppState
  commands: PanelCommands
}) {
  const [selected, setSelected] = useState(DECLARED_ACTIONS[0]?.name ?? '')
  const example = `Usá panel_action con panel "${PANEL_ID}", action "${selected}" e input ${JSON.stringify(
    exampleInput(selected, state),
  )}.`

  return (
    <SettingsBlock title="Acciones para agentes">
      <SettingsPanel>
        <div className="flex items-center gap-2">
          <span className="mr-auto text-[12px] font-semibold">Disponibles hoy</span>
          <Chip tone="good">{DECLARED_ACTIONS.length} declaradas</Chip>
        </div>
        <ul className="m-0 mt-2 grid list-none grid-cols-2 gap-1.5 p-0">
          {DECLARED_ACTIONS.map((action) => (
            <li key={action.name}>
              <button
                type="button"
                aria-pressed={selected === action.name}
                onClick={() => setSelected(action.name)}
                className={cx(
                  'h-full w-full rounded-[9px] border px-2 py-1.5 text-left transition-colors',
                  selected === action.name
                    ? 'border-ink bg-accent-soft'
                    : 'border-line bg-paper hover:border-line-strong',
                )}
              >
                <ActionLabel {...action} />
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-2 rounded-[9px] border border-line bg-paper-2 p-2">
          <code className="block break-words text-[10.5px] leading-relaxed">{example}</code>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="mr-auto text-[10px] leading-snug text-muted">
              Cargado como carpeta, el id real aparece en <code>panels_connected</code>.
            </span>
            <Button size="sm" onClick={() => void commands.copy(example, 'Ejemplo')}>
              <Copy className="size-3" /> Copiar ejemplo
            </Button>
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel>
        <div className="flex items-center gap-2">
          <span className="mr-auto text-[12px] font-semibold">Propuestas</span>
          <Chip tone="info">{PRODUCT_ACTIONS.length} en propuesta</Chip>
        </div>
        <p className="mt-1 text-[10.5px] leading-snug text-muted">
          Todavía no figuran en <code>panel.json</code>: esperan el issue{' '}
          <code>contract-change</code> #3.
        </p>
        <ul className="m-0 mt-2 grid list-none grid-cols-2 gap-1.5 p-0">
          {PRODUCT_ACTIONS.map((action) => (
            <li
              key={action.name}
              className="rounded-[9px] border border-dashed border-line-strong px-2 py-1.5"
            >
              <ActionLabel {...action} proposed />
            </li>
          ))}
        </ul>
      </SettingsPanel>
    </SettingsBlock>
  )
}

function ActionLabel({
  name,
  kind,
  hint,
  proposed,
}: {
  name: string
  kind: 'read' | 'write'
  hint: string
  proposed?: boolean
}) {
  return (
    <>
      <span className="flex items-center gap-1">
        {proposed ? null : <Check className="size-3 shrink-0 text-good" strokeWidth={3} />}
        <code className="min-w-0 flex-1 break-all text-[10px] font-semibold">{name}</code>
        <span className="shrink-0 text-[8.5px] font-semibold uppercase tracking-wide text-muted">
          {kind}
        </span>
      </span>
      <span className="mt-0.5 block text-[10px] leading-snug text-muted">{hint}</span>
    </>
  )
}
