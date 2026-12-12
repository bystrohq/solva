import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CountrySite } from '@solva/shared'
import { SITE_OPTIONS } from '../lib/constants'
import { useStore } from '../lib/store'
import { cx } from './ui'

export default function RoomMarketPicker() {
  const { state, commands } = useStore()
  const active = state.snapshot.ml.siteId
  const locked = state.mode === 'live'
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const activeOption = SITE_OPTIONS.find((option) => option.site === active) ?? {
    site: 'MLA' as const,
    currency: 'ARS' as const,
    country: 'Argentina',
    flag: 'AR',
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={locked}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="País donde vendés"
        title={
          locked
            ? 'En modo real el país lo define la conexión con Mercado Libre.'
            : `${activeOption.country} · ${activeOption.currency}`
        }
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-8 items-center gap-2 rounded-full bg-paper-2 px-3 text-[13px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55"
      >
        <Flag site={activeOption.site} />
        <span>{activeOption.country}</span>
        <ChevronDown
          className={cx('size-3.5 text-muted transition-transform duration-150', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="País donde vendés"
          className="rise absolute bottom-full left-0 z-40 mb-1.5 min-w-[172px] rounded-2xl border border-line bg-card p-1 shadow-pop"
        >
          {SITE_OPTIONS.map((option) => {
            const selected = option.site === active
            return (
              <button
                key={option.site}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  setOpen(false)
                  void commands.setSite(option.site)
                }}
                className={cx(
                  'flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors duration-100',
                  selected ? 'bg-paper-2 font-semibold text-ink' : 'text-ink hover:bg-paper-2/60',
                )}
              >
                <Flag site={option.site} />
                <span className="flex-1">{option.country}</span>
                <span className="text-[11px] font-medium text-muted">{option.currency}</span>
                {selected ? <Check className="size-3.5 text-ink" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function Flag({ site }: { site: CountrySite }) {
  return (
    <svg
      viewBox="0 0 18 12"
      aria-hidden="true"
      className="h-[11px] w-4 shrink-0 overflow-hidden rounded-[2px]"
    >
      {site === 'MLA' ? (
        <>
          <rect width="18" height="12" fill="#75aadb" />
          <rect y="4" width="18" height="4" fill="#fff" />
          <circle cx="9" cy="6" r="1.4" fill="#f6b40e" />
        </>
      ) : site === 'MLM' ? (
        <>
          <rect width="6" height="12" fill="#006847" />
          <rect x="6" width="6" height="12" fill="#fff" />
          <rect x="12" width="6" height="12" fill="#ce1126" />
          <circle cx="9" cy="6" r="1.5" fill="#8c6239" />
        </>
      ) : (
        <>
          <rect width="18" height="6" fill="#fff" />
          <rect y="6" width="18" height="6" fill="#d52b1e" />
          <rect width="6" height="6" fill="#0039a6" />
          <path
            d="M3 1.4 3.4 2.6h1.2l-1 .75.4 1.2L3 3.8l-1 .75.4-1.2-1-.75h1.2Z"
            fill="#fff"
          />
        </>
      )}
    </svg>
  )
}
