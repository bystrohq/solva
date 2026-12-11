/**
 * Primitivas visuales. Chicas, con tokens del tema y sin dependencias nuevas.
 * Superficies suaves en lugar de bordes: el orden lo da el relleno y la sombra.
 */
import { AlertCircle, Check, Package, X } from 'lucide-react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useEffect } from 'react'
import type { BoundingBox } from '@solva/shared'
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
  'inline-flex select-none items-center justify-center gap-1.5 rounded-full font-semibold transition-[background-color,color,opacity,transform,filter] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink hover:brightness-95',
  secondary: 'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
  ghost: 'text-muted hover:bg-paper-2 hover:text-ink',
  danger: 'bg-bad text-on-solid hover:brightness-95',
  quiet: 'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-[13px]',
  md: 'h-9 px-3.5 text-[14px]',
  lg: 'h-11 px-4 text-[15px]',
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
        'grid size-9 shrink-0 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-95 disabled:opacity-40',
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
  neutral: 'bg-paper-2 text-muted',
  accent: 'bg-accent-soft text-ink',
  good: 'bg-good-soft text-good',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
  outline: 'bg-paper-2 text-ink',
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
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium leading-none',
        CHIP_TONE[tone],
        className,
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2.4} /> : null}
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
  options: {
    value: T
    label: string
    icon?: React.ComponentType<{ className?: string }>
    /** Número chico junto a la etiqueta (por ejemplo preguntas sin responder). */
    badge?: number
  }[]
  onChange: (value: T) => void
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div role="tablist" className={cx('inline-flex items-center gap-0.5 rounded-full bg-paper-2 p-1', className)}>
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
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-[background-color,color,box-shadow] duration-150',
              size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-3.5 text-[14px]',
              active ? 'bg-raise text-ink shadow-panel' : 'text-muted hover:text-ink',
            )}
          >
            {Icon ? <Icon className="size-4" /> : null}
            {option.label}
            {option.badge && option.badge > 0 ? (
              <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-bold leading-none text-accent-ink">
                {option.badge}
              </span>
            ) : null}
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
        'flex items-center justify-between gap-3 py-1',
        disabled ? 'opacity-60' : 'cursor-pointer',
      )}
    >
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold leading-tight">{label}</span>
        {hint ? <span className="mt-0.5 block text-[13px] leading-snug text-muted">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative h-7 w-10 shrink-0 rounded-full transition-colors duration-200',
          checked ? 'bg-ink' : 'bg-[color-mix(in_srgb,var(--solva-ink)_16%,transparent)]',
        )}
      >
        <span
          className={cx(
            'absolute top-1 size-4 rounded-full shadow-sm transition-[left,background-color] duration-200',
            checked ? 'left-[20px] bg-accent' : 'left-1 bg-card',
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
      <div className="mt-1.5">{children}</div>
      {hint ? <p className="mt-1.5 text-[13px] leading-snug text-muted">{hint}</p> : null}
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
        'field h-10 w-full px-3 text-[15px] text-ink outline-none placeholder:text-faint',
        className,
      )}
      {...props}
    />
  )
}

const GROUPING_LOCALE: Record<string, string> = { ARS: 'es-AR', MXN: 'es-MX', CLP: 'es-CL' }

export function MoneyInput({
  value,
  onChange,
  currency,
  placeholder,
  className,
  id,
  label,
  labelHidden,
}: {
  /** Etiqueta dentro del campo, para filas compactas. */
  label?: string
  /** La etiqueta queda sólo para lectores de pantalla; el campo muestra "$". */
  labelHidden?: boolean
  value: number
  onChange: (value: number) => void
  currency: string
  placeholder?: string
  className?: string
  id?: string
}) {
  const grouped =
    value > 0 ? new Intl.NumberFormat(GROUPING_LOCALE[currency] ?? 'es-AR').format(value) : ''
  return (
    <div className={cx('field flex h-11 items-center overflow-hidden', className)}>
      {label ? (
        <label htmlFor={id} className={labelHidden ? 'sr-only' : 'label shrink-0 pl-3.5'}>
          {label}
        </label>
      ) : null}
      {labelHidden || !label ? (
        <span aria-hidden="true" className="shrink-0 pl-3.5 text-[18px] font-semibold text-muted">
          $
        </span>
      ) : null}
      <input
        id={id}
        inputMode="numeric"
        value={grouped}
        onChange={(event) => {
          const digits = event.target.value.replace(/[^\d]/g, '')
          onChange(digits ? Number(digits) : 0)
        }}
        placeholder={placeholder ?? '0'}
        className={cx(
          'h-full min-w-0 flex-1 bg-transparent pr-2 text-[18px] font-semibold tabular-nums tracking-tight outline-none placeholder:text-faint',
          labelHidden || !label ? 'pl-1.5' : 'pl-3',
        )}
      />
      <span className="shrink-0 pr-3.5 text-[13px] font-medium text-muted">{currency}</span>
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
  return <div className={cx('rounded-[20px] bg-card shadow-panel', className)}>{children}</div>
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
      {Icon ? <Icon className="size-4 shrink-0 text-muted" strokeWidth={2.2} /> : null}
      <span className="text-[15px] font-semibold">{title}</span>
      {hint ? <span className="truncate text-[13px] text-faint">{hint}</span> : null}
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
  const color = tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-ink'
  return (
    <div className="rounded-2xl bg-card px-3 py-2.5 shadow-panel">
      <div className="truncate text-[13px] font-medium text-muted">{label}</div>
      <div className={cx('num mt-1 text-[22px] font-semibold leading-none', color)}>{value}</div>
      {hint ? <div className="mt-1 truncate text-[13px] text-muted">{hint}</div> : null}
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
    <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-6 text-center">
      {Icon ? (
        <div className="mb-1 grid size-11 place-items-center rounded-full bg-paper-2 text-muted">
          <Icon className="size-5" strokeWidth={1.9} />
        </div>
      ) : null}
      <p className="text-[15px] font-semibold">{title}</p>
      {body ? <p className="max-w-[30ch] text-[14px] leading-snug text-muted">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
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
      className="modal-overlay fade fixed inset-0 z-50 flex items-end justify-center bg-ink/35 backdrop-blur-[3px] sm:items-center sm:p-6"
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
          'sheet flex w-full flex-col overflow-hidden rounded-t-[22px] bg-card shadow-lift sm:rounded-2xl',
          width,
        )}
      >
        <div className="flex items-start gap-3 px-4 pb-1 pt-3.5 sm:pt-3">
          <div className="min-w-0 flex-1">
            <h2 className="display text-[17px] leading-tight">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 text-[14px] leading-snug text-muted">{subtitle}</p>
            ) : null}
          </div>
          <IconButton label="Cerrar" onClick={onClose} className="-mr-2 -mt-1.5 max-sm:size-11 sm:-mt-1">
            <X className="size-4" />
          </IconButton>
        </div>
        <div className={cx('scroll-y min-h-0 flex-1 px-4 py-2.5', !footer && 'pb-[max(10px,var(--solva-safe-bottom))] sm:pb-2.5')}>
          {children}
        </div>
        {footer ? (
          <>
            <div aria-hidden="true" className="pointer-events-none -mt-5 h-5 shrink-0 bg-gradient-to-t from-card to-transparent" />
            <div className="flex flex-wrap items-center justify-end gap-2 px-4 pb-[calc(12px+var(--solva-safe-bottom))] pt-1 sm:pb-3">
              {footer}
            </div>
          </>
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
    size === 'xs' ? 'size-9' : size === 'sm' ? 'size-10' : size === 'md' ? 'size-12' : 'size-16'
  if (!photo || !bbox) {
    return (
      <div
        className={cx(
          'grid shrink-0 place-items-center overflow-hidden rounded-xl bg-paper-2 text-faint',
          dimensions,
          className,
        )}
      >
        <Package className={size === 'lg' ? 'size-5' : 'size-4'} strokeWidth={1.8} />
      </div>
    )
  }
  return (
    <CropImage
      photo={photo}
      bbox={bbox}
      mode="square"
      alt={alt}
      className={cx('shrink-0 rounded-xl', dimensions, className)}
    />
  )
}

export function AntiBanBanner({ reasons }: { reasons: string[] }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-bad-soft px-3 py-2 text-[14px] leading-snug text-bad">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <span>
        <strong className="font-semibold">No se puede enviar:</strong> incluye {reasons.join(', ')}.
        Mercado Libre puede sancionar tu cuenta si sacás la charla del sitio.
      </span>
    </div>
  )
}

export function CheckLine({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-good">
      <Check className="size-3.5" strokeWidth={3} />
      {children}
    </span>
  )
}
