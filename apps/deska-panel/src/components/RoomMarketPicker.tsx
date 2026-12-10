import type { CountrySite } from '@vendetodo/shared'
import { SITE_OPTIONS } from '../lib/constants'
import { useStore } from '../lib/store'
import { cx } from './ui'

export default function RoomMarketPicker() {
  const { state, commands } = useStore()
  const active = state.snapshot.ml.siteId
  const locked = state.mode === 'live'

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="label">Vendés en</span>
      <div role="radiogroup" aria-label="País donde vendés" className="flex gap-1">
        {SITE_OPTIONS.map((option) => {
          const selected = option.site === active
          return (
            <button
              key={option.site}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={locked}
              title={
                locked
                  ? 'En modo real el país lo define la conexión con Mercado Libre.'
                  : undefined
              }
              onClick={() => void commands.setSite(option.site)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-[9px] border px-2 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                selected
                  ? 'border-ink bg-ink text-paper'
                  : 'border-line bg-card text-muted hover:border-line-strong hover:text-ink',
              )}
            >
              <Flag site={option.site} />
              {option.country}
              <span className={cx('text-[9.5px]', selected ? 'opacity-70' : 'text-faint')}>
                {option.currency}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Flag({ site }: { site: CountrySite }) {
  return (
    <svg
      viewBox="0 0 18 12"
      aria-hidden="true"
      className="h-[11px] w-4 shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10"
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
