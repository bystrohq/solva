import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ITEMS,
  SCENE_W,
  cxOf,
  money,
  netOf,
  tweenValue,
  vb,
  type TweenState,
} from '../lib/landingData'

const STEPS = [
  {
    title: 'Escaneás el cuarto',
    desc: 'Una foto. El agente marca cada objeto.',
  },
  {
    title: 'Tasa con costos reales',
    desc: 'Compara en Mercado Libre y descuenta comisión, cuotas y envío.',
  },
  {
    title: 'Publicás. Vos aprobás.',
    desc: 'Nada sale sin tu OK.',
  },
]

const CDOTS = [8, 22, 34, 42, 50, 57, 64, 76, 88]

export function StepsSection() {
  const [cur, setCur] = useState(0)
  const [live, setLive] = useState(false)
  const [paused, setPaused] = useState(false)
  const [foundN, setFoundN] = useState(0)
  const [p2Done, setP2Done] = useState(false)

  const panelRef = useRef<HTMLDivElement | null>(null)
  const tasNetRef = useRef<HTMLElement | null>(null)
  const tasTween = useRef<TweenState>({})
  const timersRef = useRef<number[]>([])
  const startedRef = useRef(false)

  const orderedItems = useMemo(() => [...ITEMS].sort((a, b) => cxOf(a) - cxOf(b)), [])
  const sofa = ITEMS[0]!

  const enter = useCallback(
    (idx: number) => {
      timersRef.current.forEach((t) => window.clearTimeout(t))
      timersRef.current = []
      setFoundN(0)
      setP2Done(false)
      tasTween.current.value = 0
      if (tasNetRef.current) tasNetRef.current.textContent = money(0)

      const later = (fn: () => void, ms: number) => {
        timersRef.current.push(window.setTimeout(fn, ms))
      }

      if (idx === 0) {
        orderedItems.forEach((it, k) => {
          later(() => setFoundN(k + 1), (0.4 + (cxOf(it) / SCENE_W) * 2.4) * 1000 + 100)
        })
      } else if (idx === 1) {
        later(() => tweenValue(tasNetRef.current, tasTween.current, netOf(sofa), 1100), 2100)
      } else if (idx === 2) {
        later(() => setP2Done(true), 2300)
      }
    },
    [orderedItems, sofa],
  )

  const go = useCallback(
    (idx: number) => {
      if (idx === cur) return
      setCur(idx)
      enter(idx)
    },
    [cur, enter],
  )

  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        const v = entries[0]?.isIntersecting ?? false
        setLive(v)
        if (v && !startedRef.current) {
          startedRef.current = true
          enter(0)
        }
      },
      { threshold: 0.35 },
    )
    obs.observe(el)
    return () => {
      obs.disconnect()
      timersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [enter])

  return (
    <section className="steps" id="como">
      <div className="wrap steps-grid">
        <div>
          <h2 className="h2">
            Tres pasos.
            <br />
            El último lo aprobás vos.
          </h2>
          <ol className={`slist ${live ? 'live' : ''} ${paused ? 'paused' : ''}`} id="slist">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <button
                  className={`step ${cur === i ? 'on' : ''}`}
                  type="button"
                  data-i={i}
                  onClick={() => go(i)}
                >
                  <span className="n">{i + 1}</span>
                  <span className="st">
                    <b>{step.title}</b>
                    <span className="sd">{step.desc}</span>
                  </span>
                  <span className="bar">
                    <i
                      onAnimationEnd={() => {
                        if (cur === i) go((cur + 1) % STEPS.length)
                      }}
                    />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        <div
          className={`landing-card panel ${live ? 'live' : ''}`}
          id="panel"
          ref={panelRef}
          onPointerEnter={() => setPaused(true)}
          onPointerLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          <div className={`pane p0 ${cur === 0 ? 'on' : ''}`}>
            <div className="mini-wrap">
              <svg viewBox="0 0 900 600" style={{ width: '100%', height: '100%' }} aria-hidden="true">
                <use href="#sceneContent" />
                <g id="miniBoxes">
                  {orderedItems.map((it) => (
                    <rect
                      key={it.id}
                      className="mb"
                      x={it.box[0]}
                      y={it.box[1]}
                      width={it.box[2]}
                      height={it.box[3]}
                      rx={14}
                      style={{ '--dl': `${0.4 + (cxOf(it) / SCENE_W) * 2.4}s` } as React.CSSProperties}
                    />
                  ))}
                </g>
              </svg>
              <div className="mini-scan" />
              <div className="brk" />
            </div>
            <div className="found">
              <span>Objetos encontrados</span>
              <span className="chip-pill num" id="foundN">
                {foundN}
              </span>
            </div>
          </div>

          <div className={`pane p1 ${cur === 1 ? 'on' : ''}`}>
            <div className="tas-head">
              <svg
                className="thumb"
                id="tasThumb"
                viewBox={vb(sofa.box)}
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
              >
                <use href="#sceneContent" />
              </svg>
              <div>
                <b>Sillón 3 cuerpos</b>
                <span>9 comparables</span>
              </div>
            </div>
            <div className="range">
              <div className="track">
                <div className="fillr" />
              </div>
              <div id="cdots">
                {CDOTS.map((p, i) => (
                  <span
                    key={p}
                    className="cdot"
                    style={{ left: `${p}%`, '--dl': `${0.15 + i * 0.08}s` } as React.CSSProperties}
                  />
                ))}
              </div>
              <div className="pin">
                <span className="tip">
                  <small>Sugerido</small>$&nbsp;320.000
                </span>
              </div>
            </div>
            <div className="rl num">
              <span>$&nbsp;270.000</span>
              <span>$&nbsp;360.000</span>
            </div>
            <div className="tas-net">
              <span>Te queda</span>
              <b className="num" id="tasNet" ref={tasNetRef}>
                $&nbsp;0
              </b>
            </div>
          </div>

          <div className={`pane p2 ${cur === 2 ? 'on' : ''} ${p2Done ? 'done' : ''}`} id="p2">
            <div className="lst">
              <svg
                className="thumb"
                id="lstThumb"
                viewBox={vb(sofa.box)}
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
              >
                <use href="#sceneContent" />
              </svg>
              <div>
                <b>Sillón 3 cuerpos de pana verde</b>
                <span className="price num">$&nbsp;320.000</span>
              </div>
            </div>
            <div className="appr">
              <button className="btn btn-y lg" type="button" tabIndex={-1}>
                <span className="swap2">
                  <span>Aprobar y publicar</span>
                  <span>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 14 14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2.5 7.5l3 3 6-7" />
                    </svg>
                    Publicado
                  </span>
                </span>
              </button>
              <svg
                className="fake-cur"
                viewBox="0 0 16 16"
                fill="#151413"
                stroke="#fff"
                strokeWidth="1"
              >
                <path d="M3 1.5l9.5 5.2-4.1 1.2 2.4 4.6-1.9 1-2.4-4.6L3.4 11z" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
