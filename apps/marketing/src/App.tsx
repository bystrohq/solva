import { useEffect, useRef } from 'react'
import { BentoSection } from './components/BentoSection'
import { CtaSection, Footer } from './components/CtaFooter'
import { HeroSection } from './components/HeroSection'
import { Nav } from './components/Nav'
import { SceneDefs } from './components/SceneDefs'
import { StepsSection } from './components/StepsSection'
import { TeamSection } from './components/TeamSection'
import { isFinePointer, prefersReducedMotion } from './lib/landingData'

export default function App() {
  const glowRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const start = () => requestAnimationFrame(() => document.body.classList.add('ready'))
    const fontsReady = document.fonts?.ready
      ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 700))])
      : Promise.resolve()
    void fontsReady.then(start)
  }, [])

  useEffect(() => {
    if (!isFinePointer() || prefersReducedMotion()) return
    const g = glowRef.current
    let tx = window.innerWidth * 0.7
    let ty = window.innerHeight * 0.35
    let cx = tx
    let cy = ty
    let on = false
    let raf = 0

    const onMove = (e: PointerEvent) => {
      tx = e.clientX
      ty = e.clientY
      if (!on && g) {
        on = true
        g.classList.add('on')
      }
    }
    window.addEventListener('pointermove', onMove, { passive: true })

    const loop = () => {
      cx += (tx - cx) * 0.08
      cy += (ty - cy) * 0.08
      if (g) g.style.transform = `translate(${cx}px,${cy}px)`
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    const cleanups: (() => void)[] = []
    document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((b) => {
      const mv = (e: PointerEvent) => {
        const r = b.getBoundingClientRect()
        b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px,${(e.clientY - r.top - r.height / 2) * 0.28}px)`
      }
      const lv = () => {
        b.style.transform = ''
      }
      b.addEventListener('pointermove', mv)
      b.addEventListener('pointerleave', lv)
      cleanups.push(() => {
        b.removeEventListener('pointermove', mv)
        b.removeEventListener('pointerleave', lv)
      })
    })

    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(raf)
      cleanups.forEach((fn) => fn())
    }
  }, [])

  return (
    <>
      <div className="glow" id="glow" ref={glowRef} />
      <SceneDefs />
      <Nav />
      <main>
        <HeroSection />
        <StepsSection />
        <BentoSection />
        <TeamSection />
        <CtaSection />
      </main>
      <Footer />
    </>
  )
}
