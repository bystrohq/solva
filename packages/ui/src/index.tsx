import { type ButtonHTMLAttributes, type ReactNode } from 'react'

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

export function BrandMark({
  className,
  boxed = false,
}: {
  className?: string
  boxed?: boolean
}) {
  if (boxed) {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true" className={cx('shrink-0', className)}>
        <rect width="64" height="64" rx="16" fill="var(--solva-ink)" />
        <path
          d="M12.5 32 V20 C12.5 15.858 15.858 12.5 20 12.5 H32 V20.5 A11.5 11.5 0 0 0 20.5 32 Z"
          fill="var(--solva-paper)"
        />
        <path
          d="M51.5 32 V44 C51.5 48.142 48.142 51.5 44 51.5 H32 V43.5 A11.5 11.5 0 0 0 43.5 32 Z"
          fill="var(--solva-paper)"
        />
        <circle cx="32" cy="32" r="7.2" fill="var(--solva-accent)" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cx('shrink-0', className)}>
      <path
        d="M10 32 V18.5 C10 13.806 13.806 10 18.5 10 H32 V19.5 A12.5 12.5 0 0 0 19.5 32 Z"
        fill="currentColor"
      />
      <path
        d="M54 32 V45.5 C54 50.194 50.194 54 45.5 54 H32 V44.5 A12.5 12.5 0 0 0 44.5 32 Z"
        fill="currentColor"
      />
      <circle className="brand-dot" cx="32" cy="32" r="7.8" fill="currentColor" />
    </svg>
  )
}

export type ButtonVariant = 'primary' | 'ink' | 'secondary' | 'ghost' | 'good' | 'bad'
export type ButtonSize = 'sm' | 'md' | 'lg'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink hover:bg-accent-strong',
  ink: 'bg-ink text-paper hover:opacity-90',
  secondary:
    'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
  ghost: 'bg-transparent text-muted hover:bg-paper-2 hover:text-ink',
  good: 'bg-good text-on-solid hover:brightness-110',
  bad: 'bg-bad text-on-solid hover:brightness-110',
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[14px] gap-1.5',
  md: 'h-11 px-4 text-[15px] gap-2',
  lg: 'h-14 px-7 text-[16px] gap-2.5',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
}) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full font-semibold transition-[background-color,color,filter,transform,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100',
        BUTTON_VARIANT[variant],
        BUTTON_SIZE[size],
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Card({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={cx('rounded-[20px] bg-card shadow-panel', className)}>{children}</div>
}

export type ChipTone = 'neutral' | 'good' | 'bad' | 'info' | 'accent'

const CHIP_TONE: Record<ChipTone, string> = {
  neutral: 'bg-paper-2 text-muted',
  good: 'bg-good-soft text-good',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
  accent: 'bg-accent-soft text-accent-ink',
}

export function Chip({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: ChipTone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold',
        CHIP_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'sm',
  className,
  ariaLabel,
}: {
  value: T
  options: { value: T; label: string; disabled?: boolean }[]
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  className?: string
  ariaLabel?: string
}) {
  const height = size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-[14px]'
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cx('inline-flex rounded-full bg-paper-2 p-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cx(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-[background-color,color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-45',
              height,
              active ? 'bg-raise text-ink shadow-panel' : 'text-muted hover:text-ink',
            )}
          >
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
            'absolute top-1/2 size-4 -translate-y-1/2 rounded-full transition-[left,background-color] duration-200',
            checked ? 'left-[18px] bg-accent' : 'left-1.5 bg-card',
          )}
        />
      </button>
    </label>
  )
}

/**
 * Custom Solva range slider: yellow accent fill track + dark ink thumb with
 * yellow ring (matching the landing page slider and web app controls).
 */
export function RangeSlider({
  id,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  disabled = false,
  ariaLabel,
  className,
}: {
  id?: string
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
}) {
  const span = Math.max(1, max - min)
  const pct = Math.min(100, Math.max(0, ((value - min) / span) * 100))

  return (
    <div className={cx('group relative flex h-7 min-w-0 flex-1 items-center', className)}>
      <div className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-paper-2">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-75 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.target.value))}
        className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className={cx(
          'pointer-events-none absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[6px] border-accent bg-ink transition-[transform,box-shadow] duration-150',
          'group-hover:scale-110 peer-active:scale-115 peer-focus-visible:ring-2 peer-focus-visible:ring-ink/35',
          disabled && 'opacity-50',
        )}
        style={{ left: `calc(${pct}% + ${12 - pct * 0.24}px)` }}
      />
    </div>
  )
}
