import { useCallback, useEffect, useRef, useState } from 'react'
import {
  APP_URL,
  ITEMS,
  SCENE_H,
  SCENE_W,
  cxOf,
  isFinePointer,
  money,
  netOf,
  prefersReducedMotion,
  tweenValue,
  vb,
  type LandingItem,
  type TweenState,
} from '../lib/landingData'
import { DESKA_PANEL_URL } from '../lib/links'

export function HeroSection() {
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set())
  const [pubIds, setPubIds] = useState<Set<string>>(() => new Set())
  const [selectedId, setSelectedId] = useState<LandingItem['id'] | null>(null)
  const [inviteId, setInviteId] = useState<LandingItem['id'] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [stageHov, setStageHov] = useState(false)
  const [interacted, setInteracted] = useState(false)
  const [swapKey, setSwapKey] = useState(0)

  const cardRef = useRef<HTMLDivElement | null>(null)
  const scanRef = useRef<HTMLDivElement | null>(null)
  const totalElRef = useRef<HTMLElement | null>(null)
  const netElRef = useRef<HTMLElement | null>(null)
  const totalTween = useRef<TweenState>({})
  const netTween = useRef<TweenState>({})
  const busyRef = useRef(false)
  const totalValRef = useRef(0)

  const sweep = useCallback((dur: number, onProgress?: (p: number) => void) => {
    return new Promise<void>((resolve) => {
      const el = scanRef.current
      if (!el) {
        resolve()
        return
      }
      const t0 = performance.now()
      el.style.opacity = '1'
      const frame = (t: number) => {
        const p = Math.min(1, (t - t0) / dur)
        el.style.left = `${p * 100}%`
        onProgress?.(p)
        if (p < 1) {
          requestAnimationFrame(frame)
        } else {
          el.style.opacity = '0'
          resolve()
        }
      }
      requestAnimationFrame(frame)
    })
  }, [])

  const selectItem = useCallback((id: LandingItem['id'], user: boolean) => {
    const item = ITEMS.find((it) => it.id === id)
    if (!item) return
    if (user) {
      setInteracted(true)
      setInviteId(null)
    }
    setSelectedId(id)
    setSwapKey((k) => k + 1)
    tweenValue(netElRef.current, netTween.current, netOf(item), 700)
  }, [])

  const runScan = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setScanning(true)
    setSeenIds(new Set())
    setPubIds(new Set())
    setSelectedId(null)
    setInviteId(null)
    totalValRef.current = 0
    totalTween.current.value = 0
    if (totalElRef.current) totalElRef.current.textContent = money(0)
    tweenValue(netElRef.current, netTween.current, 0, 300)

    const reveal = (it: LandingItem) => {
      setSeenIds((prev) => {
        const next = new Set(prev)
        next.add(it.id)
        return next
      })
      totalValRef.current += netOf(it)
      tweenValue(totalElRef.current, totalTween.current, totalValRef.current, 700)
    }

    const reduced = prefersReducedMotion()
    if (reduced) {
      ITEMS.forEach(reveal)
    } else {
      const order = [...ITEMS].sort((a, b) => cxOf(a) - cxOf(b))
      let k = 0
      await sweep(2100, (p) => {
        while (k < order.length) {
          const next = order[k]
          if (!next || p * SCENE_W < cxOf(next) - 30) break
          reveal(next)
          k++
        }
      })
      while (k < order.length) {
        const next = order[k]
        if (next) reveal(next)
        k++
      }
    }

    setScanning(false)
    busyRef.current = false
    selectItem('sofa', false)
    setInviteId('bike')
  }, [selectItem, sweep])

  useEffect(() => {
    const t = window.setTimeout(() => void runScan(), prefersReducedMotion() ? 0 : 900)
    return () => window.clearTimeout(t)
  }, [runScan])

  const selectedItem = ITEMS.find((it) => it.id === selectedId) ?? null
  const isPublished = selectedItem ? pubIds.has(selectedItem.id) : false
  const allPublished = ITEMS.every((it) => pubIds.has(it.id))

  const handlePublish = () => {
    if (!selectedItem) return
    const nextPub = new Set(pubIds)
    nextPub.add(selectedItem.id)
    setPubIds(nextPub)
    if (ITEMS.every((it) => nextPub.has(it.id)) && !prefersReducedMotion()) {
      void sweep(1100)
    }
  }

  const handleReplay = () => {
    setInteracted(false)
    void runScan()
  }

  return (
    <section className="hero" id="top">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <h1 className="h1">
            <span className="ln">
              <span>De tu cuarto</span>
            </span>
            <span className="ln">
              <span>a una venta.</span>
            </span>
          </h1>
          <p className="lead fade" style={{ '--d': '.45s' } as React.CSSProperties}>
            Una foto. El agente tasa, publica y responde. Vos aprobás.
          </p>
          <div className="cta-row fade" style={{ '--d': '.6s' } as React.CSSProperties}>
            <a
              className="btn btn-y lg"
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
            <span className="micro">
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M2.5 7.5l3 3 6-7" />
              </svg>
              Sin instalar nada
            </span>
            <a
              className="btn btn-line"
              href={DESKA_PANEL_URL}
              target="_blank"
              rel="noopener"
            >
              <span className="roll">
                <span>Instalar el panel</span>
                <span aria-hidden="true">Instalar el panel</span>
              </span>
            </a>
          </div>
        </div>

        <div className="fade" style={{ '--d': '.3s' } as React.CSSProperties}>
          <div
            className="landing-card hero-card"
            id="heroCard"
            ref={cardRef}
            onPointerMove={(e) => {
              if (!isFinePointer() || prefersReducedMotion() || !cardRef.current) return
              const r = cardRef.current.getBoundingClientRect()
              const x = (e.clientX - r.left) / r.width - 0.5
              const y = (e.clientY - r.top) / r.height - 0.5
              cardRef.current.style.transform = `perspective(1400px) rotateY(${x * 3.2}deg) rotateX(${-y * 3.2}deg)`
            }}
            onPointerLeave={() => {
              if (cardRef.current) cardRef.current.style.transform = ''
            }}
          >
            <div className="hc-head">
              <div className="hc-title">
                Living
                <button
                  className="icon-btn"
                  id="replay"
                  type="button"
                  aria-label="Escanear de nuevo"
                  onClick={handleReplay}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
                  </svg>
                </button>
              </div>
              <div className={`hc-total ${allPublished ? 'done' : ''}`} id="hcTotalWrap">
                <span id="hcTotalLbl">{allPublished ? 'Todo publicado' : 'Neto'}</span>
                <b id="hcTotal" ref={totalElRef}>
                  $ 0
                </b>
              </div>
            </div>

            <div className={`stage ${scanning ? 'scanning' : ''} ${stageHov ? 'hov' : ''}`} id="stage">
              <svg
                className="scene"
                viewBox="0 0 900 600"
                role="img"
                aria-label="Living con sillón, lámpara, bicicleta y cafetera"
              >
                <use href="#sceneContent" />
              </svg>
              <div className="scan" id="scan" ref={scanRef} />
              <div className="hotspots" id="hotspots">
                {ITEMS.map((it) => {
                  const seen = seenIds.has(it.id)
                  const sel = selectedId === it.id
                  const invite = !interacted && inviteId === it.id
                  return (
                    <button
                      key={it.id}
                      type="button"
                      className={`hs ${seen ? 'seen' : ''} ${sel ? 'sel' : ''} ${invite ? 'invite' : ''}`}
                      data-id={it.id}
                      data-a={it.anchor}
                      data-v={it.below ? 'below' : undefined}
                      aria-label={`${it.tag} ${money(it.price)}`}
                      style={{
                        left: `${(it.box[0] / SCENE_W) * 100}%`,
                        top: `${(it.box[1] / SCENE_H) * 100}%`,
                        width: `${(it.box[2] / SCENE_W) * 100}%`,
                        height: `${(it.box[3] / SCENE_H) * 100}%`,
                      }}
                      onClick={() => seen && selectItem(it.id, true)}
                      onPointerEnter={() => setStageHov(true)}
                      onPointerLeave={() => setStageHov(false)}
                      onFocus={() => setStageHov(true)}
                      onBlur={() => setStageHov(false)}
                    >
                      <span className="hs-box brk" />
                      <span className="hs-tag">
                        <b>{it.tag}</b>
                        <span>{money(it.price)}</span>
                      </span>
                      <span className="hs-ping" />
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="hc-bar">
              <div className="segs" id="segs">
                {ITEMS.map((it) => {
                  const cls = pubIds.has(it.id) ? 'pub' : seenIds.has(it.id) ? 'tas' : ''
                  return <span key={it.id} className={cls} />
                })}
              </div>

              <div className={`hc-row ${swapKey > 0 ? 'swap' : ''}`} key={swapKey} id="hcRow">
                <svg
                  className="thumb"
                  id="hcThumb"
                  viewBox={selectedItem ? vb(selectedItem.box) : '0 0 900 600'}
                  preserveAspectRatio="xMidYMid slice"
                  aria-hidden="true"
                >
                  <use href="#sceneContent" />
                </svg>
                <div style={{ minWidth: 0 }}>
                  <div className="hc-name" id="hcName">
                    {selectedItem ? selectedItem.name : 'Escaneando…'}
                  </div>
                  <div className="hc-sub">
                    <span className={`chip-pill ${isPublished ? 'pub' : ''}`} id="hcChip">
                      {!selectedItem ? 'Tasando' : isPublished ? 'Publicado' : 'Tasado'}
                    </span>
                    <span className="hc-list-hide" id="hcList">
                      {selectedItem ? `de ${money(selectedItem.price)}` : ''}
                    </span>
                  </div>
                </div>
                <div className="hc-net">
                  <small>Te queda</small>
                  <b id="hcNet" ref={netElRef}>
                    $ 0
                  </b>
                </div>
                <button
                  className="btn btn-y sm"
                  id="pubBtn"
                  type="button"
                  disabled={!selectedItem || isPublished}
                  style={isPublished ? { background: 'var(--g-soft)', color: 'var(--g)' } : undefined}
                  onClick={handlePublish}
                >
                  {isPublished ? (
                    <>
                      <svg
                        width="14"
                        height="14"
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
                    </>
                  ) : (
                    <span className="roll">
                      <span>Publicar</span>
                      <span aria-hidden="true">Publicar</span>
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <p className={`hint ${interacted ? 'off' : ''}`} id="hint">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M3 1.5l9.5 5.2-4.1 1.2 2.4 4.6-1.9 1-2.4-4.6L3.4 11z" />
            </svg>
            Tocá un objeto
          </p>
        </div>
      </div>
    </section>
  )
}
