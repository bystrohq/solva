import { Camera, Cloud, MessageSquare, Settings2, Store } from 'lucide-react'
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
}

const HOVER_ON_PAPER_2 = 'hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_86%,var(--solva-ink))]'

/** Enlace del rail a una página suelta (`/cuenta`, `/ajustes`). */
function RailLink({
  href,
  label,
  icon: Icon,
}: {
  href: string
  label: string
  icon: typeof Cloud
}) {
  return (
    <a
      href={href}
      title={label}
      className={cx(
        'flex items-center gap-3 rounded-2xl font-semibold text-muted transition-[background-color,color] duration-150 hover:text-ink',
        'size-12 justify-center lg:h-11 lg:w-full lg:justify-start lg:px-3.5',
        HOVER_ON_PAPER_2,
      )}
    >
      <Icon className="size-5 shrink-0 lg:size-[18px]" strokeWidth={2} />
      <span className="hidden text-[15px] lg:inline">{label}</span>
    </a>
  )
}

/**
 * Brand mark: the loose symbol (no box). It inherits the text color, so it
 * works on paper and on raised surfaces; in dark theme the sun dot takes the
 * accent (see `.brand-dot` in index.css) — a lone yellow dot on light paper
 * would lose contrast.
 */
export function BrandMark({ className }: { className?: string }) {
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
export function NavRail({ tab, onTab, badge, status }: NavProps) {
  return (
    <nav
      aria-label="Secciones"
      className="nav-rail hidden shrink-0 flex-col bg-paper-2 sm:flex"
    >
      <div className="flex h-16 items-center justify-center gap-2.5 lg:justify-start lg:px-5">
        <BrandMark className="size-9 lg:size-8" />
        <span className="wordmark hidden text-[17px] lg:inline">Solva</span>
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

      <div className="mt-auto flex flex-col items-center gap-1.5 p-3 lg:items-stretch">
        <span
          title={status.description}
          className="mb-0.5 flex size-6 items-center justify-center lg:hidden"
        >
          <span className={cx('size-2 rounded-full', status.dot)} />
        </span>
        <span
          title={status.description}
          className="mb-1.5 hidden w-full items-center gap-2.5 px-3.5 lg:flex"
        >
          <span className={cx('size-2 shrink-0 rounded-full', status.dot)} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold leading-tight">
              {status.label}
            </span>
            <span className="block truncate text-[13px] leading-tight text-muted">
              Mercado Libre {status.siteId}
            </span>
          </span>
        </span>
        <RailLink href="/cuenta" label="Cuenta cloud" icon={Cloud} />
        <RailLink href="/ajustes" label="Ajustes" icon={Settings2} />
      </div>
    </nav>
  )
}

/** Phone header: brand on the left, connection status that opens Ajustes. */
export function MobileHeader({ status }: Pick<NavProps, 'status'>) {
  return (
    <header className="mobile-header flex shrink-0 items-center gap-2.5 sm:hidden">
      <BrandMark className="size-8" />
      <span className="wordmark text-[17px]">Solva</span>
      <a
        href="/ajustes"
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
      </a>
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
      <a
        href="/cuenta"
        aria-label="Cuenta cloud"
        className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[13px] font-semibold text-muted transition-colors duration-150"
      >
        <span className="grid h-8 w-14 place-items-center rounded-full">
          <Cloud className="size-5" strokeWidth={2} />
        </span>
        <span className="truncate">Cuenta</span>
      </a>
    </nav>
  )
}
