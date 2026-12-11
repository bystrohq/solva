import { Camera, Cloud, MessageSquare, Settings2, Store } from 'lucide-react'
import { BrandMark } from '@solva/ui'
import type { Tab } from '../lib/model'
import { cx } from './ui'

export { BrandMark }

export const NAV_TABS: { value: Tab; label: string; icon: typeof Camera }[] = [
  { value: 'room', label: 'Cuarto', icon: Camera },
  { value: 'sales', label: 'Ventas', icon: Store },
  { value: 'inbox', label: 'Bandeja', icon: MessageSquare },
]

export type AppRoute = Tab | 'account' | 'settings'

interface NavProps {
  activeRoute: AppRoute
  onTab: (tab: Tab) => void
  onNavigate: (path: '/' | '/cuenta' | '/ajustes') => void
  badge: number
}

const HOVER_ON_PAPER_2 = 'hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_86%,var(--solva-ink))]'

/** Enlace del rail a `/cuenta` o `/ajustes`. */
function RailLink({
  href,
  label,
  icon: Icon,
  active,
  onNavigate,
}: {
  href: '/cuenta' | '/ajustes'
  label: string
  icon: typeof Cloud
  active: boolean
  onNavigate: (path: '/cuenta' | '/ajustes') => void
}) {
  return (
    <a
      href={href}
      title={label}
      aria-current={active ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        onNavigate(href)
      }}
      className={cx(
        'flex items-center gap-3 rounded-2xl font-semibold transition-[background-color,color] duration-150',
        'size-12 justify-center lg:h-11 lg:w-full lg:justify-start lg:px-3.5',
        active ? 'bg-raise text-ink shadow-none' : cx('text-muted hover:text-ink', HOVER_ON_PAPER_2),
      )}
    >
      <Icon className="size-5 shrink-0 lg:size-[18px]" strokeWidth={active ? 2.3 : 2} />
      <span className="hidden text-[15px] lg:inline">{label}</span>
    </a>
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
export function NavRail({ activeRoute, onTab, onNavigate, badge }: NavProps) {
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
          const active = value === activeRoute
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
                  'relative flex items-center gap-3 rounded-2xl font-semibold transition-[background-color,color] duration-150',
                  'size-12 justify-center lg:h-11 lg:w-full lg:justify-start lg:px-3.5',
                  active ? 'bg-raise text-ink shadow-none' : cx('text-muted hover:text-ink', HOVER_ON_PAPER_2),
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
        <RailLink
          href="/cuenta"
          label="Cuenta cloud"
          icon={Cloud}
          active={activeRoute === 'account'}
          onNavigate={onNavigate}
        />
        <RailLink
          href="/ajustes"
          label="Ajustes"
          icon={Settings2}
          active={activeRoute === 'settings'}
          onNavigate={onNavigate}
        />
      </div>
    </nav>
  )
}

/** Phone header: brand on the left, Ajustes link on the right. */
export function MobileHeader({ onNavigate }: Pick<NavProps, 'onNavigate'>) {
  return (
    <header className="mobile-header flex shrink-0 items-center gap-2.5 sm:hidden">
      <BrandMark className="size-8" />
      <span className="wordmark text-[17px]">Solva</span>
      <a
        href="/ajustes"
        aria-label="Abrir ajustes"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onNavigate('/ajustes')
        }}
        className={cx(
          'ml-auto inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-paper-2 px-3.5 text-[14px] font-semibold text-ink transition-[background-color,transform] duration-150 active:scale-95',
          HOVER_ON_PAPER_2,
        )}
      >
        <Settings2 className="size-4 text-muted" />
        Ajustes
      </a>
    </header>
  )
}

/** Phone bottom tab bar. Sits in normal flow so content never hides under it. */
export function TabBar({
  activeRoute,
  onTab,
  onNavigate,
  badge,
}: Pick<NavProps, 'activeRoute' | 'onTab' | 'onNavigate' | 'badge'>) {
  const accountActive = activeRoute === 'account'
  return (
    <nav aria-label="Secciones" className="tab-bar flex shrink-0 bg-paper-2 sm:hidden">
      {NAV_TABS.map(({ value, label, icon: Icon }) => {
        const active = value === activeRoute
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
                'relative grid h-8 w-14 place-items-center rounded-full transition-colors duration-150',
                active && 'bg-raise',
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
        aria-current={accountActive ? 'page' : undefined}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onNavigate('/cuenta')
        }}
        className={cx(
          'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[13px] font-semibold transition-colors duration-150',
          accountActive ? 'text-ink' : 'text-muted',
        )}
      >
        <span
          className={cx(
            'grid h-8 w-14 place-items-center rounded-full transition-colors duration-150',
            accountActive && 'bg-raise',
          )}
        >
          <Cloud className="size-5" strokeWidth={accountActive ? 2.3 : 2} />
        </span>
        <span className="truncate">Cuenta</span>
      </a>
    </nav>
  )
}
