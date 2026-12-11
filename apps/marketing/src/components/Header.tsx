import { Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx } from '../lib/cx'
import { APP_URL } from '../lib/links'
import { useTheme } from '../lib/theme'
import { ButtonLink, Logo, SegThumb, useThumb } from './ui'

export const SECTIONS = [
  { id: 'como-funciona', label: 'Cómo funciona' },
  { id: 'neto', label: 'Neto real' },
  { id: 'conversacion', label: 'Conversación' },
] as const

/** Sección visible: la que cruza la franja central de la pantalla. */
function useActiveSection(ready: boolean): number {
  const [active, setActive] = useState(-1)
  useEffect(() => {
    if (!ready) return
    const targets = SECTIONS.map((section) => document.getElementById(section.id)).filter(
      (element): element is HTMLElement => element !== null,
    )
    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id)
          else visible.delete(entry.target.id)
        }
        setActive(SECTIONS.findIndex((section) => visible.has(section.id)))
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )
    targets.forEach((target) => observer.observe(target))
    return () => observer.disconnect()
  }, [ready])
  return active
}

export default function Header({ ready }: { ready: boolean }) {
  const { theme, toggle } = useTheme()
  const active = useActiveSection(ready)
  const { containerRef, thumb } = useThumb(active)
  const nextTheme = theme === 'dark' ? 'claro' : 'oscuro'

  return (
    <header className="site-header sticky top-0 z-40">
      <div className="page flex h-14 items-center gap-3">
        <a
          href="#inicio"
          className="-ml-1 inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-2 transition-transform duration-150 active:scale-[0.97]"
        >
          <Logo />
          <span className="display text-[16px]">VendeTodo</span>
        </a>

        <nav aria-label="Secciones" className="mx-auto hidden md:block">
          <div ref={containerRef} className="relative inline-flex items-center gap-0.5 rounded-full bg-paper-2 p-1">
            <SegThumb thumb={active >= 0 ? thumb : null} />
            {SECTIONS.map((section, index) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                data-seg-item
                aria-current={index === active ? 'location' : undefined}
                className={cx(
                  'relative z-[1] inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 text-[14px] font-semibold transition-colors duration-150 active:scale-[0.97]',
                  index === active ? 'text-ink' : 'text-muted hover:text-ink',
                )}
              >
                {section.label}
              </a>
            ))}
          </div>
        </nav>

        <div className="ml-auto flex items-center gap-1.5 md:ml-0">
          <button
            type="button"
            onClick={toggle}
            aria-label={`Cambiar a tema ${nextTheme}`}
            title={`Tema ${nextTheme}`}
            className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-95"
          >
            {theme === 'dark' ? (
              <Sun className="size-4" strokeWidth={2.2} />
            ) : (
              <Moon className="size-4" strokeWidth={2.2} />
            )}
          </button>
          <ButtonLink href={APP_URL} variant="secondary" size="md">
            Abrir la app
          </ButtonLink>
        </div>
      </div>
    </header>
  )
}
