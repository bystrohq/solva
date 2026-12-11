import { useEffect, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/motion'
import PanelMock, { type MockStage } from './PanelMock'

const STEPS: { title: string; body: string }[] = [
  {
    title: 'Escaneás el cuarto',
    body: 'Una foto o la cámara en vivo. El agente marca cada objeto y lo recorta de tu foto: no inventa imágenes.',
  },
  {
    title: 'El agente tasa con costos reales',
    body: 'Busca comparables en Mercado Libre y descuenta comisión, cuotas y envío. Ves el rango, el sugerido y lo que te queda.',
  },
  {
    title: 'Publicás. Él responde, vos aprobás',
    body: 'Publica en Mercado Libre y redacta cada respuesta. Nada sale sin tu aprobación ni con datos de contacto.',
  },
]

/** Paso activo: el que cruza la mitad de la pantalla. */
function useActiveStep(count: number) {
  const refs = useRef<(HTMLLIElement | null)[]>([])
  const [active, setActive] = useState<MockStage>(0)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const index = Number((entry.target as HTMLElement).dataset.step)
          if (index === 0 || index === 1 || index === 2) setActive(index)
        }
      },
      { rootMargin: '-48% 0px -48% 0px' },
    )
    refs.current.slice(0, count).forEach((element) => element && observer.observe(element))
    return () => observer.disconnect()
  }, [count])
  return { refs, active }
}

export default function HowItWorks() {
  const { refs, active } = useActiveStep(STEPS.length)
  // Se monta una sola variante: tres recortes en teléfono o el panel fijo en escritorio.
  const wide = useMediaQuery('(min-width: 1024px)')

  return (
    <section id="como-funciona" aria-labelledby="how-title" className="page py-16 md:py-28">
      <div className="scroll-in max-w-[640px]">
        <p className="eyebrow">Cómo funciona</p>
        <h2 id="how-title" className="title mt-3">
          Tres pasos. El último lo aprobás vos.
        </h2>
      </div>

      <div className="mt-10 lg:mt-4 lg:grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:gap-16">
        <ol className="space-y-14 lg:space-y-0">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              ref={(element) => {
                refs.current[index] = element
              }}
              data-step={index}
              className="lg:flex lg:min-h-[78svh] lg:items-center"
            >
              <div className="scroll-in">
                <span
                  className={cx(
                    'num grid size-9 place-items-center rounded-full text-[15px] font-bold transition-colors duration-300',
                    index === active ? 'lg:bg-accent lg:text-accent-ink' : '',
                    'bg-paper-2 text-ink',
                  )}
                >
                  {index + 1}
                </span>
                <h3
                  className={cx(
                    'display mt-4 text-[26px] leading-tight transition-colors duration-300 md:text-[32px]',
                    index !== active && 'lg:text-muted',
                  )}
                >
                  {step.title}
                </h3>
                <p className="lede mt-3 max-w-[40ch]">{step.body}</p>
              </div>
              {/* En teléfono y tablet, cada paso trae su recorte del panel. */}
              {wide ? null : <PanelMock stage={index as MockStage} className="scroll-in mt-6" />}
            </li>
          ))}
        </ol>

        {/* En escritorio, el panel se queda y cambia de pestaña con cada paso. */}
        {wide ? (
        <div>
          <div className="sticky top-[calc(50svh-290px)] py-6">
            <PanelMock stage={active} className="mx-auto max-w-[460px]" />
            <div className="mt-5 flex justify-center gap-1.5" aria-hidden="true">
              {STEPS.map((step, index) => (
                <span
                  key={step.title}
                  className={cx(
                    'h-1.5 rounded-full transition-[width,background-color] duration-300',
                    index === active ? 'w-6 bg-ink' : 'w-1.5 bg-line-strong',
                  )}
                />
              ))}
            </div>
          </div>
        </div>
        ) : null}
      </div>
    </section>
  )
}
