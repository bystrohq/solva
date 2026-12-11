---
name: design-mobile-viewport-units
description: Use this skill whenever building or fixing any web UI, PWA, or HTML artifact that needs to fill the screen height on mobile (hero sections, full-screen app shells, modals, bottom sheets, sticky headers/footers, chat or tipping inputs pinned to the bottom, onboarding screens). Trigger it any time 100vh, viewport height, "full screen on mobile", layout jumping/shifting while scrolling on a phone, content hidden behind the browser address bar, notch, Dynamic Island, keyboard pushing the layout, or safe-area-inset comes up — even if the user just says a page "looks cut off" or "jumps around" on their phone. Covers svh/lvh/dvh units, safe-area-insets for iOS notch/Dynamic Island, Android Chrome's virtual-keyboard resize behavior and the interactive-widget meta tag, and PWA/standalone-mode quirks. Do NOT use for desktop-only layouts or non-height responsive issues (use frontend-design for general visual design instead).
---

# Mobile Viewport Height Handbook

Mobile browsers do not report a fixed "screen height" — the visible area changes as the address bar, tab bar, virtual keyboard, and on-screen navigation appear and disappear. `100vh` on mobile is defined as if all that browser UI were hidden, so it is routinely *taller* than what the user can actually see. This is the #1 cause of "my hero section is cut off on phones" / "the CTA button is below the fold" / "the layout jumps when I scroll" bugs. This skill is the fix.

## Decision table (read this first)

| Element | Use | Why |
|---|---|---|
| Hero section, full-screen onboarding step, anything that MUST be fully visible on load | `min-height: 100svh` | Guaranteed to fit even with address bar/tab bar showing |
| Full-bleed background, decorative gradient, immersive full-screen experience | `height: 100lvh` | Fills max space; OK if briefly hidden by chrome before scroll |
| App shell / single-page layout that should truly track the live visible area | `height: 100dvh` + `min-height`/`max-height` guardrails + a `transition` | Reactive, but expensive — use sparingly, not on every element |
| Fallback for the ~2% of traffic on old browsers (<2022-era) or embedded webviews | `height: 100vh` written *before* the modern rule | Gets overridden by `svh`/`lvh`/`dvh` where supported, used otherwise |
| Padding/margins near the top or bottom edge of the screen | `env(safe-area-inset-*)` | Keeps content clear of the notch, Dynamic Island, and home-indicator/gesture bar |
| A text input or send button pinned to the bottom of the screen (chat, forms, tipping UI) | `100svh` for the container + the `interactive-widget` viewport meta value (see Android section) | Prevents the keyboard from covering it or the page double-resizing |

Default to `svh` for layout. Reach for `lvh` only for backgrounds. Reach for `dvh` only when you've actually tested it and it doesn't jank.

## Why `100vh` breaks on mobile

1vh = 1% of the viewport height — simple on desktop, where the viewport is the window. On mobile, browsers historically picked **one fixed number** for `vh` so that layouts wouldn't violently reflow every time the address bar slid in and out. The number they picked is the height **as if the browser UI were completely hidden** — the largest the visible area ever gets. So on page load, with the address bar visible, `100vh` is taller than what's actually on screen, and anything pinned to the bottom of a `100vh` container (a CTA, a nav bar) ends up partly or fully off-screen until the user scrolls and the chrome retracts.

This is also why old hacks don't fully work:
- `height: 100%` — just inherits the same broken `vh` chain from `html`/`body`.
- JS `window.innerHeight` + a CSS variable — works, but refires on every scroll/resize, causing jank, and breaks with JS disabled.
- `-webkit-fill-available` — WebKit-only, non-standard, inconsistent across devices.

## The three modern viewport unit families

All have `-h`, `-w`, `-min`, `-max` variants (e.g. `svh`, `svw`, `svmin`, `svmax`). Height is the one that matters 95% of the time on mobile.

**Small viewport (`svh`)** — the size when *all* browser UI is showing (address bar, tab bar). The minimum guaranteed visible space. `100svh` always fits on load; never cuts off content. This is the safe default for anything load-bearing.

**Large viewport (`lvh`)** — the size when *all* browser UI is hidden (after scrolling). The maximum possible space. Equivalent to the old (buggy) `100vh` behavior, but now opt-in and explicit. Good for backgrounds that can afford to be partly hidden until the user scrolls.

**Dynamic viewport (`dvh`)** — recalculates live as chrome shows/hides. Looks ideal but the address bar on iOS *animates* as you scroll, so `dvh` recalculates constantly, which means layout thrash and visible jank — worse on older/slower phones. Only use it with explicit `min-height`/`max-height` clamps and a CSS `transition`, and only after testing on a real device, not just DevTools (DevTools' mobile emulator does not simulate address-bar show/hide at all).

```css
/* Safe default for anything that must be visible immediately */
.hero { min-height: 100svh; }

/* Backgrounds / decorative full-bleed elements */
.hero::before { height: 100lvh; }

/* Only for elements that genuinely need to track the live viewport,
   and only with guardrails: */
.adaptive-bar {
  height: 12dvh;
  min-height: 56px;
  max-height: 96px;
  transition: height 0.2s ease-out;
}
```

## Browser support & fallback

`svh`/`lvh`/`dvh` have shipped since 2022 (Safari 15.4+, Chrome/Edge 108+, Firefox 101+, Samsung Internet 20+) and have near-universal support today. The one place they routinely still fail is **embedded in-app webviews** — Instagram, TikTok, and Discord's built-in browser are often based on older WebView builds and can lag behind the OS browser. If the product might be opened from a share link inside one of those apps, keep the fallback:

```css
.hero {
  min-height: 100vh;   /* fallback, old/embedded browsers */
  min-height: 100svh;  /* modern browsers override this */
}
```

Don't nest `@supports` more than one level deep for this — the plain cascade above (old rule, then new rule) is simpler and does the same job. Only add a JS polyfill (`CSS.supports('height','100svh')` → `window.innerHeight` → a `--vh` custom property) if you've actually seen it fail in your analytics; it's rarely needed anymore.

## Safe areas: notch, Dynamic Island, gesture bars

Required first step — without this, `env(safe-area-inset-*)` resolves to `0` everywhere:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
```

Then inset anything near an edge:

```css
.header {
  padding-top: max(1rem, env(safe-area-inset-top));
}
.bottom-bar {
  padding-bottom: max(1rem, env(safe-area-inset-bottom));
}
```

Use `max()`, not the raw `env()` value alone — on devices/browsers with no inset (older Android, desktop) the env value is `0`, and you still want your normal padding.

### iOS: notch, Dynamic Island, and iOS 26 "Liquid Glass"

- The Dynamic Island (iPhone 14 Pro and later) is treated by Apple as permanent system infrastructure, same tier as the home indicator — app/web content must never be hidden under it or cover it.
- iOS 26 shipped a new system-wide look ("Liquid Glass") that changed how system chrome sits relative to safe areas — tab bars and toolbars are now inset from the edges rather than flush, and floating glass elements add more protected zones than just "avoid the top notch." Don't assume the safe area is a single rectangle at the top; bottom and side insets matter more than they used to.
- **Known current bug**: iOS 26 (reported on iPhone 15 Pro and other Dynamic Island models) has an active WebKit regression where Safari's visual viewport shifts upward by a few pixels after the keyboard closes or on re-render, pushing fixed/sticky headers under the Dynamic Island even with `safe-area-inset-top` applied correctly ([WebKit bug 300523](https://bugs.webkit.org/show_bug.cgi?id=300523)). Neither `viewport-fit=cover`/`contain` nor recalculating from `window.visualViewport` fixes it from the page side — it's reportedly addressed in iOS 26.1, so if a sticky header looks misaligned specifically on Dynamic Island phones on iOS 26, check the device's exact iOS point release before assuming your CSS is wrong.

### Android: keyboard resize behavior and edge-to-edge

- Since **Chrome 108** (Dec 2022), Chrome on Android resizes only the *visual* viewport when the on-screen keyboard appears, not the *layout* viewport — this matches iOS Safari's long-standing behavior. Before that, Chrome resized the layout viewport, which is why older guides describe different Android behavior.
- You can explicitly control this with the `interactive-widget` viewport meta value:
  ```html
  <meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
  ```
  - `resizes-visual` (default) — only the visual viewport shrinks; a `100svh`/`100dvh` element does *not* shrink to dodge the keyboard, so it can get covered.
  - `resizes-content` — the layout viewport (and `dvh`/`svh` units) shrinks to the space above the keyboard. Use this for chat inputs, tipping/payment forms, or any screen with a bottom-pinned text field, so the input stays visible above the keyboard instead of being covered.
  - `overlays-content` — nothing resizes; the keyboard just overlays the page (pairs with the JS `VirtualKeyboard` API if you want to handle positioning yourself).
- **Edge-to-edge enforcement**: starting with apps targeting Android 15 (API 35) and mandatory on Android 16 (API 36), native Android apps draw edge-to-edge by default, under the status/navigation bars. This is a native-app (not raw web) concern, but it matters directly if the site is wrapped as a Trusted Web Activity / installed PWA shell — the wrapper may now extend under the system bars by default, so the same `env(safe-area-inset-*)` padding used for iOS becomes necessary on Android too, where it previously wasn't.

## PWA / standalone mode

Once a page is installed and launched in `display: standalone` (or `fullscreen`), there's no browser chrome at all — but the safe-area insets (notch, Dynamic Island, home indicator, Android gesture bar) still apply and now matter even more, since there's no address bar separating your content from the edge of the glass. Keep `viewport-fit=cover` and the `env(safe-area-inset-*)` padding in place regardless of display mode — don't assume standalone means you can skip safe-area handling.

## Common patterns

**Full-screen app shell:**
```css
html, body { height: 100%; }
.app-shell {
  min-height: 100svh;
  display: flex;
  flex-direction: column;
}
```

**Modal / bottom sheet (never taller than the visible area):**
```css
.modal-overlay {
  position: fixed;
  inset: 0;
  height: 100svh;
}
.modal-content {
  max-height: 90svh;
  overflow-y: auto;
  padding: max(1.5rem, env(safe-area-inset-top))
           max(1.5rem, env(safe-area-inset-right))
           max(1.5rem, env(safe-area-inset-bottom))
           max(1.5rem, env(safe-area-inset-left));
}
```

**Sticky bottom bar (nav, "send", "tip" button) that must clear the home indicator and the keyboard:**
```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
```
```css
.bottom-bar {
  position: sticky;
  bottom: 0;
  padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
}
```

**Landscape phones (very short viewport — easy to forget):**
```css
@media (max-height: 500px) and (orientation: landscape) {
  .hero { min-height: 100lvh; padding: 1.5rem; }
  .hero-subtitle { display: none; } /* trim non-essential content */
}
```

## Testing checklist

- [ ] Real device, not just DevTools emulation (DevTools does not simulate address-bar show/hide)
- [ ] At least one current iPhone with Dynamic Island + one older notch/non-Island iPhone
- [ ] At least one Android phone on Chrome, ideally also Samsung Internet
- [ ] Load with chrome visible, then scroll so it retracts, then scroll back up
- [ ] Rotate to landscape and back
- [ ] Focus a text input and confirm the keyboard doesn't cover it (check `interactive-widget` behavior)
- [ ] If relevant: open the page from a share link inside Instagram/TikTok/Discord's in-app browser
- [ ] If it's a PWA: test in both browser tab and installed/standalone mode

## Common mistakes

- **Using `dvh` for everything** — causes visible layout thrash as the address bar animates. Default to `svh`; reserve `dvh` for small, guarded elements.
- **Testing only in DevTools** — it does not reproduce address-bar or keyboard resize behavior; always confirm on a real phone before shipping.
- **Forgetting landscape** — a `100svh` hero can become comically short and cramped in landscape; add an orientation media query.
- **Skipping `viewport-fit=cover`** — without it, every `env(safe-area-inset-*)` silently resolves to `0`, so the padding rules appear to do nothing.
- **Assuming standalone/PWA mode means no safe-area work needed** — it's the opposite; there's no chrome to protect content from the edges, so insets matter more.
- **Ignoring in-app webviews** — a page that works perfectly in Safari/Chrome can still break when opened from a Discord or Instagram link, because their embedded browsers can run older engine versions.
