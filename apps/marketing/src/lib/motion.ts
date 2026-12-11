import { useEffect, useRef, useState, type RefObject } from 'react'

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia(REDUCED_QUERY).matches
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion)
  useEffect(() => {
    const query = matchMedia(REDUCED_QUERY)
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/**
 * Fallback de los revelados por scroll. Donde `animation-timeline: view()`
 * existe, el CSS hace todo y esto no corre. Donde no, marca `.is-in` una vez.
 */
export function useRevealFallback() {
  useEffect(() => {
    if (prefersReducedMotion()) return
    if (CSS.supports('animation-timeline: view()')) return
    if (!('IntersectionObserver' in window)) return

    const root = document.documentElement
    root.classList.add('io-reveal')
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('is-in')
          observer.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    )
    const watch = (scope: ParentNode) =>
      scope.querySelectorAll('.scroll-in:not(.is-in)').forEach((element) => observer.observe(element))
    watch(document)
    // Las secciones de abajo se montan después del primer pintado: también se observan.
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return
          if (node.matches('.scroll-in')) observer.observe(node)
          watch(node)
        })
      }
    })
    mutations.observe(document.body, { childList: true, subtree: true })
    return () => {
      mutations.disconnect()
      observer.disconnect()
      root.classList.remove('io-reveal')
    }
  }, [])
}

/** `true` desde la primera vez que el elemento entra en la franja indicada. */
export function useInViewOnce<T extends Element>(
  rootMargin = '0px 0px -20% 0px',
): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || seen) return
    if (!('IntersectionObserver' in window)) {
      setSeen(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setSeen(true)
          observer.disconnect()
        }
      },
      { rootMargin },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [rootMargin, seen])
  return [ref, seen]
}

/** Lleva un número hacia `target` en `duration` ms con ease-out. Sin movimiento: salta. */
export function useTween(target: number, duration = 380): number {
  const [value, setValue] = useState(target)
  const valueRef = useRef(target)

  useEffect(() => {
    if (prefersReducedMotion() || valueRef.current === target) {
      valueRef.current = target
      setValue(target)
      return
    }
    const from = valueRef.current
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - t) ** 3
      const next = from + (target - from) * eased
      valueRef.current = next
      setValue(next)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return value
}

/** Sigue una media query. Sirve para montar sólo la variante de layout que se ve. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches)
  useEffect(() => {
    const list = matchMedia(query)
    const onChange = () => setMatches(list.matches)
    onChange()
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return matches
}
