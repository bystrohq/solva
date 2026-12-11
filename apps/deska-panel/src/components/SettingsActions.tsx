import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { DECLARED_ACTIONS } from '../lib/constants'
import type { AppState, PanelCommands } from '../lib/model'
import { comparisonFor } from '../lib/store'
import { SettingsBlock, SettingsPanel } from './SettingsBlock'
import { Button, Chip, cx } from './ui'

const PANEL_ID = 'vendetodo-room'

/** Input de ejemplo para cada acción declarada, armado con datos de la sala. */
function exampleInput(action: string, state: AppState): Record<string, unknown> {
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
    case 'answer_buyer_question':
      return { questionId, text: 'Sí, sigue disponible.' }
    case 'scan_room':
      return {
        roomName: state.snapshot.roomName,
        items: [
          { name: 'Mesa ratona', condition: 'used', price: 45000, x: 0.1, y: 0.5, w: 0.3, h: 0.2 },
        ],
      }
    case 'price_and_evaluate_item':
    case 'publish_listing':
      return { itemId, price: item?.price ?? 0 }
    case 'delist_item':
      return { itemId, reason: 'pause' }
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
          <span className="mr-auto text-[14px] font-semibold">Disponibles hoy</span>
          <Chip tone="good">{DECLARED_ACTIONS.length} acciones</Chip>
        </div>
        <ul className="m-0 mt-2.5 grid list-none grid-cols-2 gap-1.5 p-0">
          {DECLARED_ACTIONS.map((action) => (
            <li key={action.name}>
              <button
                type="button"
                aria-pressed={selected === action.name}
                onClick={() => setSelected(action.name)}
                className={cx(
                  'h-full w-full rounded-xl px-2.5 py-2 text-left transition-[background-color,transform] duration-150 active:scale-[0.98]',
                  selected === action.name
                    ? 'bg-accent-soft'
                    : 'bg-card hover:bg-paper-2',
                )}
              >
                <ActionLabel {...action} />
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-2 rounded-xl bg-card p-3">
          <code className="block break-words bg-transparent p-0 text-[13px] leading-relaxed">{example}</code>
          <div className="mt-2 flex items-center gap-2">
            <span className="mr-auto text-[13px] leading-snug text-muted">
              Como carpeta, el id real aparece en <code>panels_connected</code>.
            </span>
            <Button size="sm" onClick={() => void commands.copy(example, 'Ejemplo')}>
              <Copy className="size-3.5" /> Copiar
            </Button>
          </div>
        </div>
      </SettingsPanel>
    </SettingsBlock>
  )
}

function ActionLabel({
  name,
  kind,
  hint,
}: {
  name: string
  kind: 'read' | 'write'
  hint: string
}) {
  return (
    <>
      <span className="flex items-center gap-1">
        <Check className="size-3.5 shrink-0 text-good" strokeWidth={3} />
        <code className="min-w-0 flex-1 break-all bg-transparent p-0 text-[13px] font-semibold">{name}</code>
        <span className="shrink-0 text-[11.5px] font-medium text-muted">
          {kind === 'read' ? 'lectura' : 'escritura'}
        </span>
      </span>
      <span className="mt-0.5 block text-[13px] leading-snug text-muted">{hint}</span>
    </>
  )
}
