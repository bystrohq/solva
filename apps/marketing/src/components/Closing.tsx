import { ArrowUpRight } from 'lucide-react'
import { DEMO_SITE } from '../lib/demo'
import { APP_HOST, APP_URL, DESKA_DOWNLOAD_URL, DESKA_GUIDE_URL, REPO_URL } from '../lib/links'
import { useInViewOnce } from '../lib/motion'
import { feesReviewedAt } from '../lib/net'
import { ButtonLink, Logo } from './ui'

export function Closing() {
  const [ref, seen] = useInViewOnce<HTMLSpanElement>('0px 0px -25% 0px')

  return (
    <section aria-labelledby="closing-title" className="page py-20 md:py-32">
      <h2 id="closing-title" className="headline scroll-in max-w-[14ch]">
        Escaneá tu primer{' '}
        {/* La firma otra vez: el detector "bloquea" la palabra cuando llega a pantalla. */}
        <span ref={ref} className="relative inline-block px-[0.12em]">
          <span
            aria-hidden="true"
            data-state={seen ? 'locked' : 'tracking'}
            data-tone="ink"
            className="det-box -inset-x-[0.02em] -bottom-[0.02em] -top-[0.04em]"
          />
          <span className="relative">cuarto</span>
        </span>
        .
      </h2>
      <p className="lede scroll-in mt-6 max-w-[38ch]">
        Una foto alcanza para saber qué tenés, cuánto vale y cuánto te queda.
      </p>
      <div className="scroll-in mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
        <ButtonLink href={APP_URL} variant="primary" size="xl" className="group">
          Abrir la app web
          <ArrowUpRight
            className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            strokeWidth={2.4}
          />
        </ButtonLink>
        <span className="num text-[14px] text-muted">{APP_HOST}</span>
      </div>
    </section>
  )
}

export function Footer() {
  return (
    <footer className="bg-card">
      <div className="page flex flex-col gap-6 py-10 md:flex-row md:items-start md:justify-between">
        <div className="max-w-[46ch]">
          <div className="flex items-center gap-2">
            <Logo />
            <span className="display text-[16px]">VendeTodo</span>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Los montos son estimaciones con las tarifas que usa VendeTodo para Mercado Libre, revisadas el{' '}
            {feesReviewedAt(DEMO_SITE)}. Cambian por categoría, reputación y medidas del paquete.
          </p>
        </div>
        <nav aria-label="Enlaces" className="flex flex-wrap gap-x-5 gap-y-2 text-[14px] font-semibold">
          <a className="rounded-full text-muted transition-colors hover:text-ink" href={APP_URL}>
            App web
          </a>
          <a className="rounded-full text-muted transition-colors hover:text-ink" href={DESKA_DOWNLOAD_URL}>
            Deska
          </a>
          <a className="rounded-full text-muted transition-colors hover:text-ink" href={DESKA_GUIDE_URL}>
            Instalar el panel
          </a>
          <a className="rounded-full text-muted transition-colors hover:text-ink" href={REPO_URL}>
            Código
          </a>
        </nav>
      </div>
    </footer>
  )
}
