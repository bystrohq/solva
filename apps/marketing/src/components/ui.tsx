/**
 * Las primitivas del panel (`apps/deska-panel/src/components/ui.tsx`) con las
 * mismas clases. Acá además existen como enlaces: la landing navega, no muta.
 */
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, KeyboardEvent, ReactNode } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { cx } from '../lib/cx'

type ButtonVariant = 'primary' | 'secondary' | 'ghost'
type ButtonSize = 'sm' | 'md' | 'lg' | 'xl'

const BUTTON_BASE =
  'inline-flex select-none items-center justify-center gap-1.5 rounded-full font-semibold transition-[background-color,color,opacity,transform,filter] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100'

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink hover:brightness-95',
  secondary: 'bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]',
  ghost: 'text-muted hover:bg-paper-2 hover:text-ink',
}

const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-[13px]',
  md: 'h-9 px-3.5 text-[14px]',
  lg: 'h-11 px-4 text-[15px]',
  // Sólo para el CTA de la landing: misma píldora, un escalón más.
  xl: 'h-13 px-5 text-[16px]',
}

export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md') {
  return cx(BUTTON_BASE, BUTTON_VARIANT[variant], BUTTON_SIZE[size])
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button type="button" className={cx(buttonClass(variant, size), className)} {...props}>
      {children}
    </button>
  )
}

export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <a className={cx(buttonClass(variant, size), className)} {...props}>
      {children}
    </a>
  )
}

type ChipTone = 'neutral' | 'accent' | 'good' | 'bad' | 'info'

const CHIP_TONE: Record<ChipTone, string> = {
  neutral: 'bg-paper-2 text-muted',
  accent: 'bg-accent-soft text-ink',
  good: 'bg-good-soft text-good',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
}

export function Chip({
  tone = 'neutral',
  icon: Icon,
  children,
  className,
}: {
  tone?: ChipTone
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>
  children: ReactNode
  className?: string
}) {
  return (
    <span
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

/** Posición del indicador del segmentado: se desliza en vez de saltar. */
export function useThumb(activeIndex: number) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const measure = () => {
      const items = container.querySelectorAll<HTMLElement>('[data-seg-item]')
      const active = items[activeIndex]
      setThumb(active ? { x: active.offsetLeft, w: active.offsetWidth } : null)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [activeIndex])

  return { containerRef, thumb }
}

export function SegThumb({ thumb }: { thumb: { x: number; w: number } | null }) {
  if (!thumb) return null
  return (
    <span
      aria-hidden="true"
      className="seg-thumb pointer-events-none absolute inset-y-1 left-0 rounded-full bg-raise shadow-panel"
      style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }}
    />
  )
}

/** Segmentado del panel como grupo de opciones (radio), con flechas del teclado. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'sm',
  className,
}: {
  label: string
  value: T
  options: { value: T; label: string; hint?: string }[]
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  className?: string
}) {
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  const { containerRef, thumb } = useThumb(activeIndex)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!delta) return
    event.preventDefault()
    const next = options[(activeIndex + delta + options.length) % options.length]
    if (!next) return
    onChange(next.value)
    containerRef.current
      ?.querySelectorAll<HTMLButtonElement>('[data-seg-item]')
      [(activeIndex + delta + options.length) % options.length]?.focus()
  }

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cx('relative inline-flex items-center gap-0.5 rounded-full bg-paper-2 p-1', className)}
    >
      <SegThumb thumb={thumb} />
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            data-seg-item
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cx(
              'relative z-[1] inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-colors duration-150 active:scale-[0.97]',
              size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-3.5 text-[14px]',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Símbolo de Solva sin caja: dos esquinas de visor alrededor de un núcleo solar.
 * Las esquinas van en tinta; el núcleo es tinta en claro y acento en oscuro
 * (el punto amarillo suelto sobre papel claro no tiene contraste).
 */
export function SolvaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={cx('text-ink', className)}>
      <path
        d="M10 32 V18.5 C10 13.806 13.806 10 18.5 10 H32 V19.5 A12.5 12.5 0 0 0 19.5 32 Z"
        fill="currentColor"
      />
      <path
        d="M54 32 V45.5 C54 50.194 50.194 54 45.5 54 H32 V44.5 A12.5 12.5 0 0 0 44.5 32 Z"
        fill="currentColor"
      />
      <circle className="solva-core" cx="32" cy="32" r="7.8" />
    </svg>
  )
}

/** Lockup: símbolo + wordmark. El nombre accesible lo pone el contenedor. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <SolvaMark className="size-7" />
      <span className="wordmark text-[20px]">Solva</span>
    </span>
  )
}
