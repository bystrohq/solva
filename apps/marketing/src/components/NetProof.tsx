import { useEffect, useMemo, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { DEMO_SITE, HERO_OBJECT } from '../lib/demo'
import { prefersReducedMotion, useTween } from '../lib/motion'
import {
  FEE_SHORT_LABEL,
  computeNetBreakdown,
  feesReviewedAt,
  getFeeTable,
  money,
  percent,
  type CountrySite,
  type ItemSize,
} from '../lib/net'
import { Segmented } from './ui'

const RECEIPT = computeNetBreakdown({
  site: DEMO_SITE,
  channel: 'ml',
  price: HERO_OBJECT.price,
  size: HERO_OBJECT.size,
})
const DIRECT = computeNetBreakdown({
  site: DEMO_SITE,
  channel: 'wa',
  price: HERO_OBJECT.price,
  size: HERO_OBJECT.size,
})

export default function NetProof() {
  return (
    <section id="neto" aria-labelledby="net-title" className="bg-card py-16 md:py-28">
      <div className="page">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:gap-16">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <div className="scroll-in">
              <p className="eyebrow">El neto real</p>
              <h2 id="net-title" className="title mt-3">
                Lo que te queda, no el precio de lista.
              </h2>
              <p className="lede mt-4 max-w-[40ch]">
                Mercado Libre cobra comisión, cuotas y envío. VendeTodo los descuenta antes de que publiques, con
                la misma cuenta en el panel, la app y el servidor.
              </p>
            </div>
          </div>
          <Receipt />
        </div>

        <Calculator />
      </div>
    </section>
  )
}

/** Cada costo se resta cuando entra en pantalla: el número se achica mientras leés. */
function Receipt() {
  const rowRefs = useRef<(HTMLLIElement | null)[]>([])
  const [revealed, setRevealed] = useState(() => (prefersReducedMotion() ? RECEIPT.fees.length : 0))

  useEffect(() => {
    if (revealed >= RECEIPT.fees.length) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const index = Number((entry.target as HTMLElement).dataset.row)
          setRevealed((current) => Math.max(current, index + 1))
        }
      },
      { rootMargin: '0px 0px -30% 0px' },
    )
    rowRefs.current.forEach((row) => row && observer.observe(row))
    return () => observer.disconnect()
  }, [revealed])

  const subtracted = RECEIPT.fees.slice(0, revealed).reduce((sum, fee) => sum + fee.amount, 0)
  const total = useTween(RECEIPT.listPrice - subtracted, 360)
  const complete = revealed >= RECEIPT.fees.length
  const gap = DIRECT.netPerUnit - RECEIPT.netPerUnit

  return (
    <div className="rounded-[20px] bg-paper p-4 md:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-semibold">{HERO_OBJECT.name}</p>
        <p className="label shrink-0">Mercado Libre {DEMO_SITE}</p>
      </div>

      <div className="mt-5 flex items-baseline justify-between border-b border-line pb-4">
        <span className="text-[15px] text-muted">Precio de lista</span>
        <span className="num text-[22px] font-semibold">{money(RECEIPT.listPrice, RECEIPT.currency)}</span>
      </div>

      <ol className="divide-y divide-line">
        {RECEIPT.fees.map((fee, index) => (
          <li
            key={fee.id}
            ref={(element) => {
              rowRefs.current[index] = element
            }}
            data-row={index}
            className="flex items-baseline justify-between gap-3 py-4"
          >
            <span className={cx('text-[15px] transition-colors duration-300', index < revealed ? 'text-ink' : 'text-muted')}>
              {fee.label}
            </span>
            <span
              className={cx(
                'num inline-block shrink-0 text-[17px] font-semibold transition-[color,transform] duration-300 ease-out',
                index < revealed ? 'text-bad' : 'translate-x-1 text-muted',
              )}
            >
              −{money(fee.amount, fee.currency)}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-2 rounded-[16px] bg-card px-4 py-4 shadow-panel md:px-5 md:py-5" aria-live="polite">
        <p className="label">{complete ? 'Te queda' : 'Descontando…'}</p>
        <p className="figure mt-2 text-[48px] md:text-[64px]">{money(total, RECEIPT.currency)}</p>
        <p
          className={cx(
            'mt-3 text-[14px] leading-snug text-muted transition-opacity duration-300',
            complete ? 'opacity-100' : 'opacity-0',
          )}
        >
          Vendiendo mano a mano, sin comisión, te quedarían{' '}
          <span className="num font-semibold text-ink">{money(DIRECT.netPerUnit, DIRECT.currency)}</span>: Mercado Libre
          se lleva <span className="num font-semibold text-ink">{money(gap, RECEIPT.currency)}</span> (
          {percent(gap / RECEIPT.listPrice)}) a cambio de llegar a más compradores.
        </p>
      </div>
    </div>
  )
}

const SITES: { value: CountrySite; label: string; hint: string }[] = [
  { value: 'MLA', label: 'Argentina', hint: 'Mercado Libre Argentina, en pesos argentinos' },
  { value: 'MLM', label: 'México', hint: 'Mercado Libre México, en pesos mexicanos' },
  { value: 'MLC', label: 'Chile', hint: 'Mercado Libre Chile, en pesos chilenos' },
]

const SIZES: { value: ItemSize; label: string }[] = [
  { value: 'small', label: 'Chico' },
  { value: 'medium', label: 'Mediano' },
  { value: 'large', label: 'Grande' },
]

/** Rango del control de precio por sitio. El punto de partida de Argentina es el sillón. */
const PRICE_RANGE: Record<CountrySite, { min: number; max: number; step: number; start: number }> = {
  MLA: { min: 5_000, max: 1_000_000, step: 1_000, start: HERO_OBJECT.price },
  MLM: { min: 100, max: 25_000, step: 50, start: 5_000 },
  MLC: { min: 5_000, max: 1_000_000, step: 1_000, start: 250_000 },
}

/** Probador: la misma función del panel, con el sitio, el tamaño y el precio que elijas. */
function Calculator() {
  const [site, setSite] = useState<CountrySite>(DEMO_SITE)
  const [size, setSize] = useState<ItemSize>(HERO_OBJECT.size)
  const [price, setPrice] = useState(PRICE_RANGE[DEMO_SITE].start)
  const range = PRICE_RANGE[site]

  const breakdown = useMemo(
    () => computeNetBreakdown({ site, channel: 'ml', price, size }),
    [site, price, size],
  )
  const net = useTween(breakdown.netPerUnit, 220)
  const loses = breakdown.netPerUnit <= 0
  const keepShare = price > 0 ? Math.max(0, breakdown.netPerUnit) / price : 0
  const fill = ((price - range.min) / (range.max - range.min)) * 100

  const changeSite = (next: CountrySite) => {
    setSite(next)
    setPrice(PRICE_RANGE[next].start)
  }

  // Tramos de la barra: el neto en acento (el dato vivo), los costos en grises de tinta.
  const segments = [
    { id: 'net', label: 'Te queda', amount: Math.max(0, breakdown.netPerUnit), tone: 'bg-accent' },
    ...breakdown.fees.map((fee, index) => ({
      id: fee.id,
      label: FEE_SHORT_LABEL[fee.kind] ?? fee.label,
      amount: fee.amount,
      tone: ['bg-ink', 'bg-muted', 'bg-faint', 'bg-line-strong'][index] ?? 'bg-line-strong',
    })),
  ]

  return (
    <div className="scroll-in mt-16 rounded-[20px] bg-paper p-4 md:mt-24 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="display text-[22px]">Probalo con lo tuyo</h3>
        <p className="text-[13px] text-muted">
          Tarifas estimadas de Mercado Libre {getFeeTable(site).siteId}, revisadas el {feesReviewedAt(site)}.
        </p>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10">
        <div className="space-y-5">
          <div className="flex flex-wrap gap-3">
            <Segmented label="País" value={site} options={SITES} onChange={changeSite} />
            <Segmented label="Tamaño del envío" value={size} options={SIZES} onChange={setSize} />
          </div>

          <label className="block">
            <span className="flex items-baseline justify-between gap-3">
              <span className="label">Precio de publicación</span>
              <span className="num text-[18px] font-semibold">{money(price, breakdown.currency)}</span>
            </span>
            <input
              type="range"
              className="price-range mt-2"
              min={range.min}
              max={range.max}
              step={range.step}
              value={price}
              onChange={(event) => setPrice(Number(event.target.value))}
              aria-valuetext={money(price, breakdown.currency)}
              style={{ '--fill': `${fill}%` } as React.CSSProperties}
            />
          </label>
        </div>

        <div aria-live="polite">
          <p className="label">{loses ? 'No cubre los costos' : 'Te queda'}</p>
          <p className={cx('figure mt-2 text-[44px] md:text-[56px]', loses && 'text-bad')}>
            {money(net, breakdown.currency)}
          </p>
          <p className="mt-1 text-[14px] text-muted">
            {loses
              ? 'El envío y la comisión superan el precio. Subilo o vendelo mano a mano.'
              : `El ${percent(keepShare)} del precio.`}
          </p>

          <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
            {segments.map((segment) => (
              <span
                key={segment.id}
                className={cx('split-seg min-w-0 first:rounded-l-full last:rounded-r-full', segment.tone)}
                style={{ flexGrow: segment.amount, flexBasis: 0 }}
              />
            ))}
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
            {segments.map((segment) => (
              <li key={segment.id} className="flex items-center gap-2">
                <span className={cx('size-2 shrink-0 rounded-full', segment.tone)} />
                <span className="text-muted">{segment.label}</span>
                <span className="num ml-auto font-semibold">{money(segment.amount, breakdown.currency)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
