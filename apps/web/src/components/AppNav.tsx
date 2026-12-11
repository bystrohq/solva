import { Camera, MessageSquare, Settings2, Store } from 'lucide-react'
import type { Tab } from '../lib/model'
import { cx } from './ui'

export const NAV_TABS: { value: Tab; label: string; icon: typeof Camera }[] = [
  { value: 'room', label: 'Cuarto', icon: Camera },
  { value: 'sales', label: 'Ventas', icon: Store },
  { value: 'inbox', label: 'Bandeja', icon: MessageSquare },
]

export interface ShellStatus {
  /** Mode label: Simulación / En vivo / Reconectando. */
  label: string
  /** Tailwind classes for the mode dot. */
  dot: string
  siteId: string
  /** Full sentence for screen readers and tooltips. */
  description: string
}

interface NavProps {
  tab: Tab
  onTab: (tab: Tab) => void
  badge: number
  status: ShellStatus
  onSettings: () => void
}

const HOVER_ON_PAPER_2 = 'hover:bg-[color-mix(in_srgb,var(--vt-paper-2)_86%,var(--vt-ink))]'

/** Logo drawn with theme tokens so it follows light/dark like the rest of the UI. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cx('shrink-0', className)}>
      <rect width="64" height="64" rx="15" fill="var(--vt-accent)" />
      <g transform="translate(-1.8 -1.8) rotate(45 32 32)">
        <path
          d="M13 32 22.5 21.5H47a4.5 4.5 0 0 1 4.5 4.5v12a4.5 4.5 0 0 1-4.5 4.5H22.5Z"
          fill="var(--vt-accent-ink)"
          stroke="var(--vt-accent-ink)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <circle cx="22.5" cy="32" r="3" fill="var(--vt-accent)" />
      </g>
      <path
        d="m28.6 33.8 4.2 4.2 8.3-8.6"
        fill="none"
        stroke="var(--vt-accent)"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function Badge({ value, className }: { value: number; className?: string }) {
  if (value <= 0) return null
  return (
    <span
      className={cx(
        'num grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-bold leading-none text-accent-ink',
        className,
      )}
    >
      {value}
    </span>
  )
}

/**
 * Side rail for tablet (icons only) and desktop (icon + label). Hidden on
 * phones, where `TabBar` takes over.
 */
export function NavRail({ tab, onTab, badge, status, onSettings }: NavProps) {
  return (
    <nav
      aria-label="Secciones"
      className="nav-rail hidden shrink-0 flex-col bg-paper-2 sm:flex"
    >
      <div className="flex h-16 items-center justify-center gap-2.5 lg:justify-start lg:px-5">
        <BrandMark className="size-9 lg:size-8" />
        <span className="display hidden text-[17px] lg:inline">VendeTodo</span>
      </div>

      <ul className="mt-2 flex flex-col items-center gap-1.5 px-3 lg:items-stretch">
        {NAV_TABS.map(({ value, label, icon: Icon }) => {
          const active = value === tab
          const count = value === 'inbox' ? badge : 0
          return (
            <li key={value}>
              <button
                type="button"
                onClick={() => onTab(value)}
                aria-current={active ? 'page' : undefined}
                aria-label={count > 0 ? `${label}, ${count} pendientes` : label}
                title={label}
                className={cx(
                  'relative flex items-center gap-3 rounded-2xl font-semibold transition-[background-color,color,box-shadow] duration-150',
                  'size-12 justify-center lg:h-11 lg:w-full lg:justify-start lg:px-3.5',
                  active ? 'bg-raise text-ink shadow-panel' : cx('text-muted hover:text-ink', HOVER_ON_PAPER_2),
                )}
              >
                <Icon className="size-5 shrink-0 lg:size-[18px]" strokeWidth={active ? 2.3 : 2} />
                <span className="hidden text-[15px] lg:inline">{label}</span>
                <Badge value={count} className="absolute -right-1 -top-1 lg:static lg:ml-auto" />
              </button>
            </li>
          )
        })}
      </ul>

      <div className="mt-auto flex justify-center p-3 lg:block">
        <button
          type="button"
          onClick={onSettings}
          title={status.description}
          aria-label={`${status.description}. Abrir ajustes`}
          className={cx(
            'relative flex items-center gap-2.5 rounded-2xl text-ink transition-[background-color,transform] duration-150 active:scale-[0.97]',
            'size-12 justify-center lg:h-12 lg:w-full lg:justify-start lg:px-3.5',
            HOVER_ON_PAPER_2,
          )}
        >
          <Settings2 className="size-5 text-muted lg:hidden" />
          <span
            className={cx(
              'size-2 shrink-0 rounded-full',
              'absolute right-2.5 top-2.5 lg:static',
              status.dot,
            )}
          />
          <span className="hidden min-w-0 flex-1 text-left lg:block">
            <span className="block truncate text-[14px] font-semibold leading-tight">{status.label}</span>
            <span className="block truncate text-[13px] leading-tight text-muted">
              Mercado Libre {status.siteId}
            </span>
          </span>
          <Settings2 className="hidden size-[18px] shrink-0 text-muted lg:block" />
        </button>
      </div>
    </nav>
  )
}

/** Phone header: brand on the left, the single status control on the right. */
export function MobileHeader({ status, onSettings }: Pick<NavProps, 'status' | 'onSettings'>) {
  return (
    <header className="mobile-header flex shrink-0 items-center gap-2.5 sm:hidden">
      <BrandMark className="size-8" />
      <span className="display text-[17px]">VendeTodo</span>
      <button
        type="button"
        onClick={onSettings}
        title={status.description}
        aria-label={`${status.description}. Abrir ajustes`}
        className={cx(
          'ml-auto inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-paper-2 pl-3.5 pr-3 text-[14px] font-semibold text-ink transition-[background-color,transform] duration-150 active:scale-95',
          HOVER_ON_PAPER_2,
        )}
      >
        <span className={cx('size-2 rounded-full', status.dot)} />
        {status.siteId}
        <Settings2 className="size-4 text-muted" />
      </button>
    </header>
  )
}

/** Phone bottom tab bar. Sits in normal flow so content never hides under it. */
export function TabBar({ tab, onTab, badge }: Pick<NavProps, 'tab' | 'onTab' | 'badge'>) {
  return (
    <nav aria-label="Secciones" className="tab-bar flex shrink-0 bg-paper-2 sm:hidden">
      {NAV_TABS.map(({ value, label, icon: Icon }) => {
        const active = value === tab
        const count = value === 'inbox' ? badge : 0
        return (
          <button
            key={value}
            type="button"
            onClick={() => onTab(value)}
            aria-current={active ? 'page' : undefined}
            aria-label={count > 0 ? `${label}, ${count} pendientes` : label}
            className={cx(
              'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[13px] font-semibold transition-colors duration-150',
              active ? 'text-ink' : 'text-muted',
            )}
          >
            <span
              className={cx(
                'relative grid h-8 w-14 place-items-center rounded-full transition-[background-color,box-shadow] duration-150',
                active && 'bg-raise shadow-panel',
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2.3 : 2} />
              <Badge value={count} className="absolute -right-1.5 -top-1.5" />
            </span>
            <span className="truncate">{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
