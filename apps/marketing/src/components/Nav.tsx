import { useCallback, useEffect, useRef, useState } from 'react'
import { BrandMark } from '@solva/ui'
import { APP_URL } from '../lib/landingData'

const NAV_LINKS = [
  { id: 'como', label: 'Cómo funciona' },
  { id: 'neto', label: 'Neto real' },
  { id: 'conversacion', label: 'Conversación' },
  { id: 'equipo', label: 'Equipo' },
] as const

type SectionId = (typeof NAV_LINKS)[number]['id']

export function Nav() {
  const [scrolled, setScrolled] = useState(false)
  const [activeId, setActiveId] = useState<SectionId | null>(null)
  const [hoveredId, setHoveredId] = useState<SectionId | null>(null)
  const pillRef = useRef<HTMLElement | null>(null)
  const indRef = useRef<HTMLSpanElement | null>(null)
  const spyLockRef = useRef<SectionId | null>(null)
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({})

  const moveInd = useCallback((id: SectionId | null) => {
    const ind = indRef.current
    if (!ind) return
    const el = id ? linkRefs.current[id] : null
    if (!el) {
      ind.style.opacity = '0'
      return
    }
    ind.style.opacity = '1'
    ind.style.width = `${el.offsetWidth}px`
    ind.style.transform = `translateX(${el.offsetLeft - 4}px)`
  }, [])

  useEffect(() => {
    moveInd(hoveredId ?? activeId)
  }, [activeId, hoveredId, moveInd])

  useEffect(() => {
    const spyUpdate = () => {
      if (spyLockRef.current) return
      const probe = window.innerHeight * 0.4
      const secSteps = document.getElementById('como')
      const secBento = document.querySelector('.bento')
      let id: SectionId | null = null
      if (secSteps) {
        const s = secSteps.getBoundingClientRect()
        if (probe >= s.top && probe < s.bottom) id = 'como'
      }
      if (!id && secBento) {
        const b = secBento.getBoundingClientRect()
        if (probe >= b.top && probe < b.bottom) {
          id = (probe - b.top) / b.height < 0.5 ? 'neto' : 'conversacion'
        }
      }
      if (!id) {
        const secTeam = document.getElementById('equipo')
        if (secTeam) {
          const t = secTeam.getBoundingClientRect()
          if (probe >= t.top && probe < t.bottom) id = 'equipo'
        }
      }
      setActiveId(id)
    }

    const onScroll = () => {
      setScrolled(window.scrollY > 24)
      spyUpdate()
    }

    const unlock = () => {
      if (spyLockRef.current) {
        spyLockRef.current = null
        window.setTimeout(spyUpdate, 50)
      }
    }

    const onResize = () => moveInd(hoveredId ?? activeId)

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    for (const ev of ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const) {
      window.addEventListener(ev, unlock, { passive: true })
    }
    onScroll()

    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      for (const ev of ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const) {
        window.removeEventListener(ev, unlock)
      }
    }
  }, [activeId, hoveredId, moveInd])

  return (
    <header className={`nav ${scrolled ? 's' : ''}`} id="nav">
      <div className="nav-in">
        <a className="brand" href="#top" aria-label="Solva">
          <BrandMark boxed className="size-[26px]" />
          Solva
        </a>

        <nav
          className="pill"
          id="pill"
          ref={pillRef}
          aria-label="Secciones"
          onPointerLeave={() => setHoveredId(null)}
        >
          <span className="ind" id="ind" ref={indRef} />
          {NAV_LINKS.map((item) => (
            <a
              key={item.id}
              ref={(el) => {
                linkRefs.current[item.id] = el
              }}
              href={`#${item.id}`}
              className={activeId === item.id ? 'on' : undefined}
              onPointerEnter={() => setHoveredId(item.id)}
              onClick={() => {
                spyLockRef.current = item.id
                setActiveId(item.id)
              }}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <a className="btn btn-ink sm" href={APP_URL} target="_blank" rel="noopener">
          <span className="roll">
            <span>Abrir la app</span>
            <span aria-hidden="true">Abrir la app</span>
          </span>
        </a>
      </div>
    </header>
  )
}
