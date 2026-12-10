/**
 * Primitivas visuales. Chicas, con tokens del tema y sin dependencias nuevas.
 * La idea es que todo se vea como una libreta de barrio: papel, tinta y
 * resaltador; nada de gradientes corporativos ni cajas con sombras raras.
 */
import { AlertCircle, Check, Package, X } from 'lucide-react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useEffect } from 'react'
import type { BoundingBox } from '@vendetodo/shared'
import type { PhotoState } from '../lib/model'

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

// ---------------------------------------------------------------------------
// Botones
// ---------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet'
type ButtonSize = 'sm' | 'md' | 'lg'

const BUTTON_BASE =
  'inline-flex select-none items-center justify-center gap-1.5 rounded-[9px] font-semibold transition-[background,color,border-color,opacity] disabled:cursor-not-allowed disabled:opacity-45'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:brightness-95',
  secondary: 'border border-line-strong bg-card text-ink hover:bg-paper-2',
  ghost: 'text-muted hover:bg-paper-2 hover:text-ink',
  danger: 'bg-bad text-white hover:brightness-95',
  quiet: 'border border-line bg-transparent text-ink hover:border-line-strong hover:bg-paper-2',
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-[11px]',
  md: 'h-8 px-3 text-[12px]',
  lg: 'h-10 px-4 text-[13px]',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
}) {
  return (
    <button
      type="button"
      className={cx(BUTTON_BASE, BUTTON_VARIANT[variant], BUTTON_SIZE[size], className)}
      {...props}
    >
      {children}
    </button>
  )
}

export function IconButton({
  label,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'grid size-8 shrink-0 place-items-center rounded-[9px] border border-line bg-card text-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Chips y etiquetas
// ---------------------------------------------------------------------------

type ChipTone = 'neutral' | 'accent' | 'good' | 'bad' | 'info' | 'outline'

const CHIP_TONE: Record<ChipTone, string> = {
  neutral: 'border-line bg-paper-2 text-muted',
  accent: 'border-accent/50 bg-accent-soft text-ink',
  good: 'border-good/25 bg-good-soft text-good',
  bad: 'border-bad/25 bg-bad-soft text-bad',
  info: 'border-info/20 bg-info-soft text-info',
  outline: 'border-line-strong bg-transparent text-ink',
}

export function Chip({
  tone = 'neutral',
  icon: Icon,
  children,
  title,
  className,
}: {
  tone?: ChipTone
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>
  children: ReactNode
  title?: string
  className?: string
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[3px] text-[10px] font-semibold leading-none',
        CHIP_TONE[tone],
        className,
      )}
    >
      {Icon ? <Icon className="size-3" strokeWidth={2.4} /> : null}
      {children}
    </span>
  )
}

export function Dot({ className }: { className?: string }) {
  return <span className={cx('inline-block size-1.5 rounded-full', className)} />
}

// ---------------------------------------------------------------------------
// Controles
// ---------------------------------------------------------------------------

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
  size = 'sm',
}: {
  value: T
  options: { value: T; label: string; icon?: React.ComponentType<{ className?: string }> }[]
  onChange: (value: T) => void
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div
      role="tablist"
      className={cx(
        'inline-flex items-center gap-0.5 rounded-[10px] border border-line bg-paper-2/70 p-0.5',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-[8px] font-semibold transition-colors',
              size === 'sm' ? 'h-7 px-2.5 text-[11px]' : 'h-8 px-3 text-[12px]',
              active
                ? 'bg-card text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-muted hover:text-ink',
            )}
          >
            {Icon ? <Icon className="size-3.5" /> : null}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  hint?: string
  disabled?: boolean
}) {
  return (
    <label
      className={cx(
        'flex items-center justify-between gap-3 rounded-[10px] border border-line bg-card px-3 py-2.5',
        disabled ? 'opacity-60' : 'cursor-pointer',
      )}
    >
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold leading-tight">{label}</span>
        {hint ? <span className="mt-0.5 block text-[10.5px] leading-snug text-muted">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative h-5 w-9 shrink-0 rounded-full border transition-colors',
          checked ? 'border-ink bg-ink' : 'border-line-strong bg-paper-2',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 size-3.5 rounded-full transition-all',
            checked ? 'left-[18px] bg-accent' : 'left-0.5 bg-faint',
          )}
        />
      </button>
    </label>
  )
}

export function Field({
  label,
  hint,
  htmlFor,
  children,
  className,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={htmlFor} className="label block">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {hint ? <p className="mt-1 text-[10.5px] leading-snug text-muted">{hint}</p> : null}
    </div>
  )
}

export function TextInput({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cx(
        'h-8 w-full rounded-[9px] border border-line bg-card px-2.5 text-[12px] text-ink outline-none placeholder:text-faint focus:border-line-strong',
        className,
      )}
      {...props}
    />
  )
}

export function MoneyInput({
  value,
  onChange,
  currency,
  placeholder,
  className,
  id,
}: {
  value: number
  onChange: (value: number) => void
  currency: string
  placeholder?: string
  className?: string
  id?: string
}) {
  return (
    <div
      className={cx(
        'flex h-8 items-center overflow-hidden rounded-[9px] border border-line bg-card focus-within:border-line-strong',
        className,
      )}
    >
      <input
        id={id}
        inputMode="numeric"
        value={value > 0 ? String(value) : ''}
        onChange={(event) => {
          const digits = event.target.value.replace(/[^\d]/g, '')
          onChange(digits ? Number(digits) : 0)
        }}
        placeholder={placeholder ?? '0'}
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-[12px] tabular-nums outline-none placeholder:text-faint"
      />
      <span className="shrink-0 border-l border-line bg-paper-2 px-2 text-[9px] font-bold tracking-wide text-muted">
        {currency}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Contenedores
// ---------------------------------------------------------------------------

export function Card({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cx('rounded-[14px] border border-line bg-card shadow-panel', className)}>
      {children}
    </div>
  )
}

export function SectionTitle({
  icon: Icon,
  title,
  hint,
  right,
  className,
}: {
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>
  title: string
  hint?: string
  right?: ReactNode
  className?: string
}) {
  return (
    <div className={cx('flex items-center gap-2', className)}>
      {Icon ? <Icon className="size-3.5 shrink-0 text-muted" strokeWidth={2.2} /> : null}
      <span className="label">{title}</span>
      {hint ? <span className="truncate text-[10.5px] text-faint">{hint}</span> : null}
      {right ? <div className="ml-auto flex shrink-0 items-center gap-1.5">{right}</div> : null}
    </div>
  )
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: string
  hint?: string
  tone?: 'good' | 'bad' | 'accent'
}) {
  const color =
    tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : tone === 'accent' ? 'text-ink' : 'text-ink'
  return (
    <div className="rounded-[11px] border border-line bg-card px-2.5 py-2">
      <div className="truncate text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
        {label}
      </div>
      <div className={cx('num mt-0.5 text-[17px] font-semibold leading-none', color)}>{value}</div>
      {hint ? <div className="mt-1 truncate text-[10px] text-muted">{hint}</div> : null}
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>
  title: string
  body?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-center">
      {Icon ? (
        <div className="mb-1 grid size-9 place-items-center rounded-[11px] border border-line bg-paper-2 text-muted">
          <Icon className="size-4" strokeWidth={2} />
        </div>
      ) : null}
      <p className="text-[12px] font-semibold">{title}</p>
      {body ? <p className="max-w-[28ch] text-[11px] leading-snug text-muted">{body}</p> : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'max-w-[560px]',
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          'rise flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[16px] border border-line bg-paper shadow-[0_30px_80px_-30px_rgba(0,0,0,0.55)]',
          width,
        )}
      >
        <div className="flex items-start gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="display text-[17px] leading-tight">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 text-[11px] leading-snug text-muted">{subtitle}</p>
            ) : null}
          </div>
          <IconButton label="Cerrar" onClick={onClose} className="border-transparent bg-transparent">
            <X className="size-4" />
          </IconButton>
        </div>
        <div className="scroll-y min-h-0 flex-1 px-4 py-3">{children}</div>
        {footer ? (
          <div className="flex items-center justify-end gap-2 border-t border-line bg-paper-2/60 px-4 py-2.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Recortes reales de la foto (no imágenes generadas)
// ---------------------------------------------------------------------------

interface CropRegion {
  x: number
  y: number
  w: number
  h: number
}

/** Expande el bbox a un cuadrado sin deformar ni salirse de la foto. */
export function squareRegion(photo: PhotoState, box: BoundingBox): CropRegion {
  const ratio = photo.width / photo.height
  const centerX = box.x + box.w / 2
  const centerY = box.y + box.h / 2
  // Trabajamos en unidades de alto: un cuadrado de lado s (0..1) mide
  // s en alto y s / ratio en ancho.
  const side = Math.min(Math.max(box.w * ratio, box.h) * 1.08, 1, ratio)
  const w = side / ratio
  const h = side
  const x = Math.min(Math.max(0, centerX - w / 2), 1 - w)
  const y = Math.min(Math.max(0, centerY - h / 2), 1 - h)
  return { x, y, w, h }
}

export function CropImage({
  photo,
  bbox,
  mode = 'bbox',
  className,
  alt = '',
}: {
  photo: PhotoState
  bbox?: BoundingBox
  mode?: 'bbox' | 'square'
  className?: string
  alt?: string
}) {
  const region = bbox
    ? mode === 'square'
      ? squareRegion(photo, bbox)
      : { x: bbox.x, y: bbox.y, w: bbox.w, h: bbox.h }
    : { x: 0, y: 0, w: 1, h: 1 }

  const aspect =
    mode === 'square'
      ? 1
      : (region.w * photo.width) / Math.max(1, region.h * photo.height)

  return (
    <div
      className={cx('relative overflow-hidden bg-paper-2', className)}
      style={{ aspectRatio: aspect }}
    >
      <img
        src={photo.src}
        alt={alt}
        draggable={false}
        className="pointer-events-none absolute max-w-none select-none"
        style={{
          width: `${100 / Math.max(0.001, region.w)}%`,
          left: `${-(region.x / Math.max(0.001, region.w)) * 100}%`,
          top: `${-(region.y / Math.max(0.001, region.h)) * 100}%`,
          height: 'auto',
        }}
      />
    </div>
  )
}

export function ItemThumb({
  photo,
  bbox,
  size = 'md',
  className,
  alt,
}: {
  photo: PhotoState | null
  bbox?: BoundingBox
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
  alt?: string
}) {
  const dimensions =
    size === 'xs' ? 'size-7' : size === 'sm' ? 'size-9' : size === 'md' ? 'size-12' : 'size-16'
  if (!photo || !bbox) {
    return (
      <div
        className={cx(
          'grid shrink-0 place-items-center overflow-hidden rounded-[8px] border border-line bg-paper-2 text-faint',
          dimensions,
          className,
        )}
      >
        <Package className={size === 'lg' ? 'size-5' : 'size-3.5'} strokeWidth={1.8} />
      </div>
    )
  }
  return (
    <CropImage
      photo={photo}
      bbox={bbox}
      mode="square"
      alt={alt}
      className={cx('shrink-0 rounded-[8px] border border-line', dimensions, className)}
    />
  )
}

export function AntiBanBanner({ reasons }: { reasons: string[] }) {
  return (
    <div className="flex items-start gap-2 rounded-[9px] border border-bad/30 bg-bad-soft px-2.5 py-2 text-[11px] leading-snug text-bad">
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
      <span>
        <strong className="font-semibold">Bloqueado:</strong> el texto incluye{' '}
        {reasons.join(', ')}. Mercado Libre puede sancionar la cuenta si sacás la conversación
        del sitio.
      </span>
    </div>
  )
}

export function CheckLine({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-good">
      <Check className="size-3" strokeWidth={3} />
      {children}
    </span>
  )
}
