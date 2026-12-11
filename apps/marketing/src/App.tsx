import { startTransition, useEffect, useState } from 'react'
import { Closing, Footer } from './components/Closing'
import Guard from './components/Guard'
import Header from './components/Header'
import Hero from './components/Hero'
import HowItWorks from './components/HowItWorks'
import NetProof from './components/NetProof'
import { useRevealFallback } from './lib/motion'

/**
 * El hero se pinta primero. El resto se monta en una transición: React lo
 * hace por partes y el hilo principal no se bloquea durante la carga.
 */
function useDeferredMount(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    startTransition(() => setReady(true))
  }, [])
  useEffect(() => {
    if (!ready || !location.hash) return
    // Un enlace directo a una sección (#neto) llega antes de que la sección exista.
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()
  }, [ready])
  return ready
}

export default function App() {
  useRevealFallback()
  const ready = useDeferredMount()
  return (
    <>
      <a
        href="#contenido"
        className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-paper focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Saltar al contenido
      </a>
      <Header ready={ready} />
      <main id="contenido">
        <Hero />
        {ready ? (
          <>
            <HowItWorks />
            <NetProof />
            <Guard />
            <Closing />
          </>
        ) : null}
      </main>
      {ready ? <Footer /> : null}
    </>
  )
}
