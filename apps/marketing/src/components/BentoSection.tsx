import { useCallback, useEffect, useRef, useState } from 'react'
import { RangeSlider, Segmented } from '@solva/ui'
import {
  DRAFTS,
  calc,
  money,
  prefersReducedMotion,
  tweenValue,
  type DraftKey,
  type PkgSize,
  type TweenState,
} from '../lib/landingData'

export function BentoSection() {
  return (
    <section className="bento">
      <div className="wrap bento-grid">
        <NetCalculatorCard />
        <ReplyGuardCard />
      </div>
    </section>
  )
}

function NetCalculatorCard() {
  const [price, setPrice] = useState(320000)
  const [size, setSize] = useState<PkgSize>('L')
  const [hlNet, setHlNet] = useState(false)
  const [started, setStarted] = useState(false)

  const cardRef = useRef<HTMLElement | null>(null)
  const netRef = useRef<HTMLElement | null>(null)
  const takenRef = useRef<HTMLElement | null>(null)
  const lNetRef = useRef<HTMLElement | null>(null)
  const lFeeRef = useRef<HTMLElement | null>(null)
  const lShipRef = useRef<HTMLElement | null>(null)
  const lInstRef = useRef<HTMLElement | null>(null)

  const tweens = useRef<{
    net: TweenState
    taken: TweenState
    lNet: TweenState
    lFee: TweenState
    lShip: TweenState
    lInst: TweenState
  }>({
    net: {},
    taken: {},
    lNet: {},
    lFee: {},
    lShip: {},
    lInst: {},
  })

  const renderNums = useCallback((p: number, s: PkgSize, first: boolean) => {
    const c = calc(p, s)
    const dur = first ? 1400 : 500
    tweenValue(netRef.current, tweens.current.net, c.net, dur)
    tweenValue(takenRef.current, tweens.current.taken, c.taken, dur)
    tweenValue(lNetRef.current, tweens.current.lNet, c.net, dur)
    tweenValue(lFeeRef.current, tweens.current.lFee, c.fee, dur)
    tweenValue(lShipRef.current, tweens.current.lShip, c.ship, dur)
    tweenValue(lInstRef.current, tweens.current.lInst, c.inst, dur)
  }, [])

  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setStarted(true)
          renderNums(price, size, true)
          obs.disconnect()
        }
      },
      { threshold: 0.3 },
    )
    obs.observe(el)
    return () => obs.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const c = calc(price, size)
  const pc = (v: number) => (started ? `${(v / price) * 100}%` : '0%')

  return (
    <article className={`landing-card bc ${hlNet ? 'hl-net' : ''}`} id="neto" ref={cardRef}>
      <h2 className="h3">
        Lo que te queda,
        <br />
        no el precio de lista.
      </h2>
      <div className="netbig">
        <div>
          <small>Te queda</small>
          <b id="nNet" ref={netRef}>
            $ 0
          </b>
        </div>
        <div className="taken">
          Mercado Libre se lleva
          <b id="nTaken" ref={takenRef}>
            $ 0
          </b>
        </div>
      </div>

      <div>
        <div className="ctrl-row">
          <span>Precio</span>
          <b id="nPrice">{money(price)}</b>
        </div>
        <RangeSlider
          id="nRange"
          min={20000}
          max={1000000}
          step={5000}
          value={price}
          ariaLabel="Precio de publicación"
          onChange={(nextPrice) => {
            setPrice(nextPrice)
            renderNums(nextPrice, size, false)
          }}
        />
      </div>

      <Segmented
        value={size}
        size="md"
        ariaLabel="Tamaño del paquete"
        className="w-full [&>button]:flex-1 [&>button]:justify-center"
        options={[
          { value: 'S', label: 'Chico' },
          { value: 'M', label: 'Mediano' },
          { value: 'L', label: 'Grande' },
        ]}
        onChange={(nextSize) => {
          setSize(nextSize)
          renderNums(price, nextSize, false)
        }}
      />

      <div className="stack" id="nStack">
        <i className="s-net" style={{ width: pc(c.net) }} />
        <i className="s-fee" style={{ width: pc(c.fee) }} />
        <i className="s-ship" style={{ width: pc(c.ship) }} />
        <i className="s-inst" style={{ width: pc(c.inst) }} />
      </div>

      <div className="leg" id="nLeg">
        <div
          style={{ '--c': 'var(--y-2)' } as React.CSSProperties}
          data-k="net"
          onPointerEnter={() => setHlNet(true)}
          onPointerLeave={() => setHlNet(false)}
        >
          Te queda<b id="lNet" ref={lNetRef} />
        </div>
        <div style={{ '--c': 'var(--ink)' } as React.CSSProperties}>
          Comisión<b id="lFee" ref={lFeeRef} />
        </div>
        <div style={{ '--c': '#8E897E' } as React.CSSProperties}>
          Envío<b id="lShip" ref={lShipRef} />
        </div>
        <div style={{ '--c': '#CFCAC0' } as React.CSSProperties}>
          Cuotas<b id="lInst" ref={lInstRef} />
        </div>
      </div>
      <p className="fine">Estimado con tarifas de Mercado Libre al 10/12/2026.</p>
    </article>
  )
}

function ReplyGuardCard() {
  const [gKey, setGKey] = useState<DraftKey>('phone')
  const [typedText, setTypedText] = useState('')
  const [marked, setMarked] = useState(false)
  const [stat, setStat] = useState<{ kind: 'check' | 'bad' | 'ok'; why?: string }>({ kind: 'check' })
  const [sentMsg, setSentMsg] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [locked, setLocked] = useState(false)
  const [showHintDot, setShowHintDot] = useState(true)

  const cardRef = useRef<HTMLElement | null>(null)
  const tickRef = useRef<number | null>(null)
  const waitRef = useRef<number | null>(null)

  const clearTimers = () => {
    if (tickRef.current) window.clearInterval(tickRef.current)
    if (waitRef.current) window.clearTimeout(waitRef.current)
  }

  const startDraft = useCallback((k: DraftKey) => {
    clearTimers()
    setGKey(k)
    setDone(false)
    setTypedText('')
    setMarked(false)
    setStat({ kind: 'check' })
    const d = DRAFTS[k]
    const reduced = prefersReducedMotion()
    let i = 0
    tickRef.current = window.setInterval(() => {
      i += reduced ? 99 : 2
      setTypedText(d.t.slice(0, i))
      if (i >= d.t.length) {
        if (tickRef.current) window.clearInterval(tickRef.current)
        setMarked(true)
        waitRef.current = window.setTimeout(() => {
          if (d.bad) {
            setStat({ kind: 'bad', why: d.why })
          } else {
            setStat({ kind: 'ok' })
          }
        }, reduced ? 0 : 260)
      }
    }, 18)
  }, [])

  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          startDraft('phone')
          obs.disconnect()
        }
      },
      { threshold: 0.4 },
    )
    obs.observe(el)
    return () => {
      obs.disconnect()
      clearTimers()
    }
  }, [startDraft])

  const d = DRAFTS[gKey]
  const canSend = stat.kind === 'ok' && !locked

  const renderDraftContent = () => {
    if (!marked || !d.bad) return typedText
    const idx = d.t.indexOf(d.bad)
    if (idx === -1) return d.t
    return (
      <>
        {d.t.slice(0, idx)}
        <mark>{d.bad}</mark>
        {d.t.slice(idx + d.bad.length)}
      </>
    )
  }

  const handleSend = () => {
    if (!canSend) return
    setLocked(true)
    setSentMsg(DRAFTS.clean.t)
    setDone(true)
    window.setTimeout(() => {
      setSentMsg(null)
      setLocked(false)
      setDone(false)
      startDraft('phone')
    }, 3000)
  }

  return (
    <article className="landing-card bc" id="conversacion" ref={cardRef}>
      <h2 className="h3">
        La conversación no sale
        <br />
        de Mercado Libre.
      </h2>
      <div className="msgs" id="gMsgs">
        <div className="msg">
          <small>Mariana R.</small>¿Hacés envío a Córdoba? ¿Cuánto tarda?
        </div>
        {sentMsg ? <div className="msg me">{sentMsg}</div> : null}
      </div>

      <div
        className={`compose ${stat.kind === 'bad' ? 'bad' : stat.kind === 'ok' ? 'ok' : ''}`}
        id="gCompose"
      >
        <div className="draft" id="gDraft">
          {renderDraftContent()}
        </div>
      </div>

      <div className="chips" id="gChips" role="group" aria-label="Probar respuestas">
        {(
          [
            { k: 'phone', label: 'Con teléfono' },
            { k: 'wa', label: 'Con WhatsApp' },
            { k: 'link', label: 'Con un link' },
            { k: 'clean', label: 'Sin contacto' },
          ] as const
        ).map((item) => (
          <button
            key={item.k}
            type="button"
            disabled={locked}
            className={`${gKey === item.k ? 'on' : ''} ${
              item.k === 'clean' && showHintDot ? 'hintdot' : ''
            }`}
            onClick={() => {
              if (locked) return
              if (item.k === 'clean') setShowHintDot(false)
              startDraft(item.k)
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        className={`stat ${stat.kind === 'bad' ? 'bad' : stat.kind === 'ok' ? 'ok' : ''}`}
        id="gStat"
      >
        {stat.kind === 'check' ? (
          <>
            <span className="spin" />
            Revisando
          </>
        ) : stat.kind === 'bad' ? (
          <>
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <circle cx="8" cy="8" r="6.2" />
              <path d="M8 4.8V8.4M8 10.9v.1" />
            </svg>
            Bloqueado: {stat.why}. Sacalo para enviar.
          </>
        ) : (
          <>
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
            Listo para enviar
          </>
        )}
      </div>

      <div className={`send-row ${done ? 'done' : ''}`}>
        <button
          className="btn btn-y"
          id="gSend"
          type="button"
          disabled={!canSend}
          onClick={handleSend}
        >
          <span className="swap2">
            <span>Aprobar y enviar</span>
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
              Enviado
            </span>
          </span>
        </button>
      </div>
    </article>
  )
}
