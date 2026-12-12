import { useEffect, useRef, useState } from 'react'
import { BrandMark } from '@solva/ui'
import { APP_URL, isFinePointer, prefersReducedMotion } from '../lib/landingData'
import { DESKA_GUIDE_URL, DESKA_PANEL_URL } from '../lib/links'

export function CtaSection() {
  const [inView, setInView] = useState(false)
  const ctaRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = ctaRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true)
          obs.disconnect()
        }
      },
      { threshold: 0.4 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  return (
    <section className="cta">
      <div className="wrap">
        <div
          className={`cta-card ${inView ? 'in' : ''}`}
          id="ctaCard"
          ref={ctaRef}
          onPointerMove={(e) => {
            if (!isFinePointer() || prefersReducedMotion() || !ctaRef.current) return
            const r = ctaRef.current.getBoundingClientRect()
            const px = ((e.clientX - r.left) / r.width - 0.5) * 2
            const py = ((e.clientY - r.top) / r.height - 0.5) * 2
            ctaRef.current.querySelectorAll<HTMLElement>('.tg').forEach((t) => {
              t.style.setProperty('--px', String(px))
              t.style.setProperty('--py', String(py))
            })
          }}
          onPointerLeave={() => {
            if (!ctaRef.current) return
            ctaRef.current.querySelectorAll<HTMLElement>('.tg').forEach((t) => {
              t.style.setProperty('--px', '0')
              t.style.setProperty('--py', '0')
            })
          }}
        >
          <div className="cta-copy">
            <h2 className="h2">
              Escaneá tu
              <br />
              primer <span className="boxed">cuarto</span>.
            </h2>
            <a
              className="btn btn-ink lg"
              data-magnetic
              href={APP_URL}
              target="_blank"
              rel="noopener"
            >
              <span className="roll">
                <span>Abrir la app</span>
                <span aria-hidden="true">Abrir la app</span>
              </span>
            </a>
          </div>
          <div className="vf brk" aria-hidden="true">
            <div
              className="tg"
              style={{ '--x': '6%', '--y2': '12%', '--k': 16 } as React.CSSProperties}
            >
              <span style={{ '--fd': '0s' } as React.CSSProperties}>
                <b>Sillón</b>
                <i>$ 320.000</i>
              </span>
            </div>
            <div
              className="tg"
              style={{ '--x': '36%', '--y2': '44%', '--k': 28 } as React.CSSProperties}
            >
              <span style={{ '--fd': '-1.6s' } as React.CSSProperties}>
                <b>Bicicleta</b>
                <i>$ 185.000</i>
              </span>
            </div>
            <div
              className="tg"
              style={{ '--x': '12%', '--y2': '74%', '--k': 10 } as React.CSSProperties}
            >
              <span style={{ '--fd': '-3s' } as React.CSSProperties}>
                <b>Cafetera</b>
                <i>$ 95.000</i>
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Footer() {
  const wmRef = useRef<HTMLDivElement | null>(null)

  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-top">
          <div className="foot-brand">
            <a className="brand" href="#top">
              <BrandMark boxed className="size-[26px]" />
              Solva
            </a>
            <p>Luz sobre las cosas. Valor en movimiento.</p>
          </div>
          <div className="cols">
            <div>
              <h4>Usá Solva</h4>
              <a href={APP_URL} target="_blank" rel="noopener">
                App web
              </a>
              <a href={DESKA_PANEL_URL} target="_blank" rel="noopener">
                Deska
              </a>
              <a href={DESKA_GUIDE_URL} target="_blank" rel="noopener">
                Instalar el panel
              </a>
            </div>
            <div>
              <h4>Proyecto</h4>
              <a href="https://github.com/bystrohq/solva" target="_blank" rel="noopener">
                Código
              </a>
              <a href="#como">Cómo funciona</a>
              <a href="#neto">Neto real</a>
            </div>
          </div>
        </div>
        <div className="foot-bot">
          <p className="foot-note">
            El panel empaquetado de Deska no tiene red ni cámara: la visión y la publicación corren
            en la web app o en el agente; sin agente, simula.
          </p>
          <span>© 2026 Solva</span>
          <span>Montos estimados con tarifas de Mercado Libre al 10/12/2026.</span>
        </div>
        <div className="foot-team" aria-label="Equipo de Bystro Labs">
          <span className="foot-team-label">Bystro Labs</span>
          <span className="foot-team-names">
            <span>Lucas de la Fuente</span>
            <span>Leonardo Rearte</span>
            <span>Emiliano Peralta</span>
          </span>
        </div>
        <div
          className="wm"
          id="wm"
          ref={wmRef}
          aria-hidden="true"
          onPointerMove={(e) => {
            if (!wmRef.current) return
            const r = wmRef.current.getBoundingClientRect()
            wmRef.current.style.setProperty('--mx', `${e.clientX - r.left}px`)
            wmRef.current.style.setProperty('--my', `${e.clientY - r.top}px`)
          }}
        >
          <span className="wm-b">Solva</span>
          <span className="wm-h">Solva</span>
        </div>
      </div>
    </footer>
  )
}
