import { Check } from 'lucide-react'
import type { Toast } from '../lib/model'
import { cx } from './ui'

/** Burbuja del aviso. El lugar donde flota lo decide cada shell. */
export function StatusToast({ toast }: { toast: Toast | null }) {
  if (!toast) return null
  return (
    <div
      key={toast.id}
      role="status"
      title={toast.text}
      className={cx(
        'rise pointer-events-auto flex h-10 max-w-full items-center gap-2 rounded-full px-4 text-[14px] font-semibold shadow-lift',
        toast.kind === 'ok'
          ? 'bg-good text-on-solid'
          : toast.kind === 'bad'
            ? 'bg-bad text-on-solid'
            : 'bg-ink text-paper',
      )}
    >
      {toast.kind === 'ok' ? <Check className="size-4 shrink-0" strokeWidth={3} /> : null}
      <span className="truncate">{toast.text}</span>
    </div>
  )
}
