# PWA App Shell & Gesture Navigation

A native-feeling Progressive Web App requires responsive, gesture-driven app shell navigation. This reference details how to build TikTok/Instagram/Reels-style swipeable full-screen page navigation paired with a synchronized bottom navigation bar.

## 1. Native CSS Scroll-Snap vs Gesture Libraries

For full-page carousels and mobile tabbed shells, native CSS scroll-snap running on the compositor thread is vastly superior to JavaScript touch libraries (e.g. Swiper, Embla):

- **Compositor Thread Execution**: Native scroll-snap runs directly on the browser compositor thread. It achieves 60fps/120fps motion with zero main-thread gesture lag or garbage collection pauses.
- **Platform Momentum**: Inherits OS-native velocity curves, friction, and rubber-banding natively on iOS and Android.
- **Zero Touch Handler Overhead**: No continuous `touchstart` or `touchmove` listeners fighting with browser scroll gestures.

> **When to use a JS library**: Only reach for a library if you require infinite looping, programmatic autoplay, or multidirectional nested carousels with custom drag thresholds.

---

## 2. Structural CSS Rules

These declarations are strictly required. Removing or modifying any of them causes specific edge-case bugs:

```css
/* Container / Scroller */
.st-scroller {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow-x: auto;
  overflow-y: hidden;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;   /* Stops browser edge-swipes from navigating back/forward in history */
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.st-scroller::-webkit-scrollbar {
  display: none;
}

/* Crucial: Turn off snapping while a nav-tap smooth scroll is running (prevents Safari/Firefox scroll stutter) */
.st-scroller.is-animating {
  scroll-snap-type: none;
}

/* Individual Full-Screen Pages */
.st-page {
  flex: 0 0 100%;
  width: 100%;
  scroll-snap-align: start;
  scroll-snap-stop: always;         /* Hard flings cannot skip past pages */
  overflow-y: auto;                 /* Allows each page to scroll vertically independently */
  overscroll-behavior-y: contain;
}

/* Bottom Nav Items */
.st-tab {
  touch-action: manipulation;       /* Disables double-tap zoom delay */
}
```

---

## 3. Gesture Mechanics & Synchronization

### Clamping iOS Rubber-Banding
iOS Safari and WebKit standalone PWAs report negative `scrollLeft` values (or values beyond max width) when pulling past edges. Always clamp progress to the valid page range:
```javascript
const progress = Math.min(Math.max(el.scrollLeft / el.clientWidth, 0), pages.length - 1);
```

### Ref-Driven Indicator (No 60fps State Churn)
Drive the tab indicator position via `ref.current.style.transform` inside `requestAnimationFrame`. Never set indicator transform via component state or inline JSX `style={{ transform: ... }}` props; React re-renders will reset or flash the inline transform.

### Programmatic Navigation Lock & Smooth Scroll
When tapping a bottom nav tab:
1. Call `markActive(i)` and mount all intermediate pages the animation passes over so none flash blank.
2. Set a navigation lock (`lockRef.current = true`) and add the `is-animating` class (`scroll-snap-type: none`) so mandatory snapping does not fight smooth scrolling.
3. Pass `behavior: prefersReducedMotion ? "auto" : "smooth"` to `scrollTo` (note: CSS `scroll-behavior: auto` does not override an explicit `"smooth"` in JS).
4. Release the lock using a debounced timer (120ms without scroll events) supported everywhere, with a 1500ms fallback safety timer.
5. If the user touches or wheels the scroller mid-animation (`onTouchStart`, `onWheel`), immediately release the lock so the user takes over.

### Single-Subscription ResizeObserver
Never subscribe `ResizeObserver` with `[active]` dependencies. Re-subscribing on every page change causes the observer to fire immediately on mount and reset `scrollLeft`, cancelling user swipes and smooth scrolls in progress. Subscribe once with `[]` and compare against `lastWidth`:
```javascript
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
```

### Safe Event Handling for State & Routing
Never invoke `onChange` or router `navigate()` inside a React `setState` updater function. Doing so triggers React's `"Cannot update a component while rendering a different component"` warning and double-fires in React StrictMode. Call `onChange` directly from event handlers or scroll timers.

---

## 4. Lazy Mounting & Neighborhood Pre-Loading

Mounting all pages immediately wastes DOM nodes and memory; mounting only the active page creates blank flashes during fast swipe transitions:
- Mount the active page and its immediate neighbors (`i - 1`, `i`, `i + 1`) up front.
- Pre-mount any page that scrolls into view (`Math.floor(progress)` and `Math.ceil(progress)`).
- Pre-mount all pages passed over during a nav-tap smooth animation.
- Once mounted, keep pages in the `mounted` set so tab state survives switching away and back.

---

## 5. Viewport & PWA Mobile Safe Areas

1. **HTML Viewport Meta**:
   ```html
   <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
   ```
   `viewport-fit=cover` ensures `env(safe-area-inset-bottom)` is populated in standalone mode.

2. **Root Container Fixed Positioning**:
   Avoid `height: 100vh` due to mobile URL bar collapsing. Use `position: fixed; inset: 0` or `100dvh`.

3. **Bottom Navigation Safe Area Padding**:
   ```css
   .st-nav {
     position: relative;
     display: flex;
     padding-bottom: env(safe-area-inset-bottom, 0px);
   }
   ```

---

## 6. Accessibility (WAI-ARIA & `inert`)

1. **Off-Screen Page Isolation via `inert`**:
   `aria-hidden="true"` alone is insufficient because off-screen buttons and inputs remain focusable via keyboard Tab navigation. Apply the HTML `inert` attribute to non-active tab panels:
   ```javascript
   useEffect(() => {
     panelRefs.current.forEach((node, i) => node?.toggleAttribute("inert", i !== active));
   }, [active, count]);
   ```
2. **Tablist & Tab Semantics**:
   - Navigation container uses `role="tablist"`.
   - Nav items use `role="tab"`, `aria-selected={i === active}`, `aria-controls={`st-panel-${id}`}`, and `tabIndex={i === active ? 0 : -1}`.
   - Page containers use `role="tabpanel"`.
3. **Keyboard Navigation**:
   Support `ArrowLeft`, `ArrowRight`, `Home`, and `End` keys on the tab list, moving focus programmatically with `.focus({ preventScroll: true })`.

---

## 7. Router Integration (React Router)

Synchronize horizontal swipe pages with client-side routing using `replace: true`:

```jsx
import { useLocation, useNavigate } from "react-router-dom";
import { SwipeTabs } from "../assets/SwipeTabs";

const PAGES = [
  { id: "feed",    label: "Feed",    icon: "📰", content: <FeedView /> },
  { id: "explore", label: "Explore", icon: "🔍", content: <ExploreView /> },
  { id: "messages",label: "Messages",icon: "💬", content: <MessagesView /> },
  { id: "profile", label: "Profile", icon: "👤", content: <ProfileView /> },
];

export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const activeIndex = Math.max(0, PAGES.findIndex((p) => `/${p.id}` === pathname));

  return (
    <SwipeTabs
      pages={PAGES}
      initialIndex={activeIndex}
      onChange={(_, page) => navigate(`/${page.id}`, { replace: true })}
    />
  );
}
```

*Note*: `initialIndex` is read only on mount. If you need external URL changes (e.g., browser back button) to shift the pager, remount with a `key` or expose a controlled index.

---

## 8. Common Problems & Troubleshooting

| Symptom | Cause | Solution |
|---|---|---|
| Swiping right at the first page navigates back | Missing overscroll containment | Add `overscroll-behavior-x: contain` to `.st-scroller`. |
| Tab highlight flickers during nav tap | Lock logic missing or premature release | Retain `lockRef` and debounced settle timer during programmatic scrolling. |
| Nav tap jumps instead of sliding, or swipes snap back mid-gesture | `ResizeObserver` effect depends on `[active]` | Subscribe `ResizeObserver` once (`[]` deps) and only trigger on real width changes. |
| Smooth scroll stutters or stalls on Safari/Firefox | Mandatory scroll-snap fighting smooth scroll | Add `.is-animating { scroll-snap-type: none; }` to scroller during programmatic scroll. |
| Pages blank momentarily while swiping or jumping | Only active page mounted | Mount immediate neighbors (`i ± 1`) and all intermediary pages in nav jump path. |
| Router error "Cannot update a component while rendering a different component" | `onChange` called inside a `setState` updater | Call `onChange` from event handlers / settle timers, never from state updaters. |
| Indicator jumps when a parent re-renders | Indicator transform set in JSX `style` prop | Set transform exclusively via ref inside `requestAnimationFrame`. |
| Animates even with reduced motion enabled | Programmatic `scrollTo` has explicit `"smooth"` | Pass `behavior: "auto"` to `scrollTo` when `prefers-reduced-motion` matches. |
| Off-screen inputs still receive keyboard focus | Using only `aria-hidden` | Set the HTML `inert` attribute on off-screen panels. |
