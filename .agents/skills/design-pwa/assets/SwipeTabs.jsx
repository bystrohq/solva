import { useRef, useState, useEffect, useLayoutEffect, useCallback } from "react";

/**
 * SwipeTabs — TikTok-style horizontal pages + bottom nav.
 *
 * - Swipe left/right to move between pages (native CSS scroll-snap).
 * - Tap a bottom-nav item to slide to that page.
 * - The indicator under the nav follows your finger in real time.
 *
 * No dependencies. Usage:
 *
 *   <SwipeTabs
 *     pages={[
 *       { id: "home",    label: "Home",    icon: "🏠", content: <Home /> },
 *       { id: "explore", label: "Explore", icon: "🔎", content: <Explore /> },
 *     ]}
 *     onChange={(index, page) => {}}
 *   />
 *
 * Notes:
 * - `initialIndex` is only read on mount.
 * - The active page and its neighbours are mounted up front; other pages mount
 *   the first time they scroll into view. Mounted pages stay mounted.
 */

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
const around = (i, n) => [i - 1, i, i + 1].filter((k) => k >= 0 && k < n);

const SETTLE_MS = 120;     // no scroll events for this long => scrolling has stopped
const MAX_ANIM_MS = 1500;  // fallback if a programmatic scroll never produces events

export function SwipeTabs({ pages, initialIndex = 0, onChange }) {
  const count = pages.length;
  const start = clamp(initialIndex, 0, Math.max(count - 1, 0));

  const scrollerRef = useRef(null);
  const indicatorRef = useRef(null);
  const tabRefs = useRef([]);
  const panelRefs = useRef([]);

  const activeRef = useRef(start);     // source of truth between renders
  const lockRef = useRef(false);       // true while a nav-tap scroll is animating
  const settleTimer = useRef(0);
  const rafRef = useRef(0);
  const lastWidth = useRef(0);
  const latest = useRef({ pages, onChange });

  const mountedRef = useRef(null);
  if (!mountedRef.current) mountedRef.current = new Set(around(start, count));

  const [active, setActive] = useState(start);
  const [mounted, setMounted] = useState(mountedRef.current);

  // Keep handlers pointed at the newest props without re-creating them.
  useEffect(() => {
    latest.current = { pages, onChange };
  });

  const reveal = useCallback((...indices) => {
    const cur = mountedRef.current;
    const fresh = indices.filter((i) => !cur.has(i));
    if (!fresh.length) return; // no setState at 60fps while scrolling
    const next = new Set(cur);
    fresh.forEach((i) => next.add(i));
    mountedRef.current = next;
    setMounted(next);
  }, []);

  // Called from event handlers / timers only, never during render, so it is
  // safe for `onChange` to navigate or set parent state.
  const markActive = useCallback(
    (i) => {
      if (i === activeRef.current) return;
      activeRef.current = i;
      setActive(i);
      const { pages: ps, onChange: cb } = latest.current;
      reveal(...around(i, ps.length));
      cb?.(i, ps[i]);
    },
    [reveal]
  );

  // Reads the scroll position: moves the indicator, mounts pages coming into
  // view, and (when the user is in control) updates the active tab.
  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || !el.clientWidth) return;
    const last = latest.current.pages.length - 1;
    // Clamp: iOS rubber-banding reports values below 0 / above the last page.
    const progress = clamp(el.scrollLeft / el.clientWidth, 0, last);
    if (indicatorRef.current) {
      indicatorRef.current.style.transform = `translateX(${progress * 100}%)`;
    }
    reveal(Math.floor(progress), Math.ceil(progress));
    if (!lockRef.current) markActive(Math.round(progress));
  }, [markActive, reveal]);

  // Scrolling has stopped (or the user took over): release the nav-tap lock.
  const settle = useCallback(() => {
    clearTimeout(settleTimer.current);
    lockRef.current = false;
    scrollerRef.current?.classList.remove("is-animating");
    update();
  }, [update]);

  const handleScroll = () => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(update);
    // Debounced "scrollend" that works in every browser.
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, SETTLE_MS);
  };

  // If the user touches the scroller mid-animation, they take over.
  const handleUserTakeover = () => {
    if (lockRef.current) settle();
  };

  const goTo = (i) => {
    const el = scrollerRef.current;
    if (!el) return;
    const from = Math.round(el.scrollLeft / (el.clientWidth || 1));
    const left = i * el.clientWidth;

    markActive(i);
    // Mount every page the animation will pass over so none flash blank.
    const lo = Math.min(from, i);
    const hi = Math.max(from, i);
    for (let k = lo; k <= hi; k++) reveal(k);

    if (Math.abs(el.scrollLeft - left) < 1) return; // already there: nothing to lock

    lockRef.current = true;
    // Mandatory snapping can fight a smooth programmatic scroll (Safari/Firefox).
    el.classList.add("is-animating");
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, MAX_ANIM_MS);

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  };

  const onNavKeyDown = (e) => {
    const cur = activeRef.current;
    let next = null;
    if (e.key === "ArrowRight") next = Math.min(cur + 1, count - 1);
    else if (e.key === "ArrowLeft") next = Math.max(cur - 1, 0);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = count - 1;
    if (next === null) return;
    e.preventDefault();
    goTo(next);
    tabRefs.current[next]?.focus({ preventScroll: true });
  };

  // Jump to the initial page before first paint (no flash of page 0).
  useIsoLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    lastWidth.current = el.clientWidth;
    el.scrollLeft = start * el.clientWidth;
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the current page aligned when the width changes (rotation, resize).
  // Subscribed once and driven by refs, so it never re-fires on page changes
  // (which would cancel in-flight swipes and smooth scrolls).
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (lastWidth.current && w && w !== lastWidth.current) {
        el.scrollLeft = activeRef.current * w;
      }
      lastWidth.current = w;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Off-screen pages are inert: no focus, no taps, hidden from assistive tech.
  useEffect(() => {
    panelRefs.current.forEach((node, i) => node?.toggleAttribute("inert", i !== active));
  }, [active, count]);

  useEffect(
    () => () => {
      cancelAnimationFrame(rafRef.current);
      clearTimeout(settleTimer.current);
    },
    []
  );

  return (
    <div className="st-root">
      <style>{CSS}</style>

      <div
        className="st-scroller"
        ref={scrollerRef}
        onScroll={handleScroll}
        onTouchStart={handleUserTakeover}
        onWheel={handleUserTakeover}
      >
        {pages.map((p, i) => (
          <section
            key={p.id}
            ref={(n) => (panelRefs.current[i] = n)}
            id={`st-panel-${p.id}`}
            role="tabpanel"
            aria-labelledby={`st-tab-${p.id}`}
            className="st-page"
          >
            {mounted.has(i) ? p.content : null}
          </section>
        ))}
      </div>

      <nav className="st-nav" role="tablist" onKeyDown={onNavKeyDown}>
        <span
          className="st-indicator"
          ref={indicatorRef}
          style={{ width: `${100 / count}%` }}
        />
        {pages.map((p, i) => (
          <button
            key={p.id}
            ref={(n) => (tabRefs.current[i] = n)}
            id={`st-tab-${p.id}`}
            role="tab"
            aria-selected={i === active}
            aria-controls={`st-panel-${p.id}`}
            tabIndex={i === active ? 0 : -1}
            className={`st-tab ${i === active ? "is-active" : ""}`}
            onClick={() => goTo(i)}
          >
            <span className="st-icon" aria-hidden="true">{p.icon}</span>
            <span className="st-label">{p.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

const CSS = `
.st-root {
  position: fixed; inset: 0;
  display: flex; flex-direction: column;
  background: #0f1115; color: #f2f2f2;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}

/* The magic: horizontal scroller that snaps one full page at a time */
.st-scroller {
  flex: 1; min-height: 0;
  display: flex;
  overflow-x: auto; overflow-y: hidden;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;   /* stops the browser's back/forward swipe */
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.st-scroller::-webkit-scrollbar { display: none; }
/* Added by JS while a nav tap is animating, so snapping can't fight it */
.st-scroller.is-animating { scroll-snap-type: none; }

.st-page {
  flex: 0 0 100%; width: 100%;
  scroll-snap-align: start;
  scroll-snap-stop: always;         /* can't skip pages with a hard fling */
  overflow-y: auto;                 /* each page scrolls vertically on its own */
  overscroll-behavior-y: contain;
}

/* Bottom nav — respects the iPhone home-indicator area in standalone PWAs */
.st-nav {
  position: relative;
  display: flex;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background: #151821;
  border-top: 1px solid #262a36;
}
.st-tab {
  flex: 1;
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 10px 0 8px;
  background: none; border: 0; color: #8a90a2;
  font: inherit; cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition: color .2s;
}
.st-tab.is-active { color: #fff; }
.st-tab:focus-visible { outline: 2px solid #7aa2ff; outline-offset: -4px; border-radius: 8px; }
.st-icon { font-size: 22px; line-height: 1; }
.st-label { font-size: 11px; }

/* Follows the scroll position live (transform is set from JS) */
.st-indicator {
  position: absolute; top: -1px; left: 0; height: 3px;
  display: flex; justify-content: center; pointer-events: none;
  will-change: transform;
}
.st-indicator::after {
  content: ""; width: 36px; height: 3px; border-radius: 0 0 3px 3px; background: #fff;
}
`;

/* ---------- Demo ---------- */

const Demo = ({ title, hue }) => (
  <div
    style={{
      minHeight: "100%",
      padding: "32px 20px",
      background: `linear-gradient(160deg, hsl(${hue} 45% 18%), hsl(${hue} 40% 8%))`,
    }}
  >
    <h1 style={{ margin: 0, fontSize: 28 }}>{title}</h1>
    <p style={{ opacity: 0.7 }}>
      Swipe sideways, or tap the nav. This page scrolls vertically on its own.
    </p>
    {Array.from({ length: 20 }, (_, i) => (
      <div
        key={i}
        style={{
          margin: "12px 0", padding: 16, borderRadius: 12,
          background: "rgba(255,255,255,.06)",
        }}
      >
        Item {i + 1}
      </div>
    ))}
  </div>
);

export default function App() {
  return (
    <SwipeTabs
      pages={[
        { id: "home", label: "Home", icon: "🏠", content: <Demo title="Home" hue={220} /> },
        { id: "explore", label: "Explore", icon: "🔎", content: <Demo title="Explore" hue={280} /> },
        { id: "inbox", label: "Inbox", icon: "💬", content: <Demo title="Inbox" hue={160} /> },
        { id: "profile", label: "Profile", icon: "👤", content: <Demo title="Profile" hue={20} /> },
      ]}
    />
  );
}
