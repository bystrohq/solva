---
name: design-pwa
description: "Architects Progressive Web Apps (PWAs): Web App Manifests, service workers, offline caching strategies, install prompts, app-like window features, and gesture-driven mobile app shell navigation (swipeable tabs, bottom nav, scroll-snap). Use when configuring a PWA, adding offline support, designing install banners, setting up service worker cache strategies, or building mobile PWA app shells with swipeable page navigation."
---

# Design PWA

Engineers Progressive Web Apps (PWAs) that work offline, install like native applications, deliver fast, reliable experiences across all devices, and provide smooth gesture-driven app shell navigation.

## When to use this skill

- Making a web application installable on mobile and desktop operating systems.
- Configuring the Web App Manifest (`manifest.webmanifest` / `manifest.json`).
- Registering service workers and implementing offline caching strategies (Cache-First, Network-First, Stale-While-Revalidate).
- Designing non-intrusive custom installation prompts (`beforeinstallprompt` and iOS instructions).
- Handling offline fallback states and background network synchronization.
- Building native-feeling mobile PWA app shells with full-screen page navigation, bottom navigation bars, or TikTok/Instagram-style swipeable tab carousels.
- Implementing high-performance swipe gestures using compositor-thread CSS scroll-snap (`scroll-snap-type`, `overscroll-behavior-x`) instead of heavy JS touch libraries.
- **Do not use** for standard mobile touch layouts without offline/install needs or PWA app shell requirements (use `design-mobile-patterns`).

## Workflow

1. **Verify Core Installability Criteria**:
   - Served over secure **HTTPS** (or `localhost` for development).
   - Valid **Web App Manifest** with `name`, `short_name`, `start_url`, `display` (`standalone` or `fullscreen`), and icons (192×192px and 512×512px maskable).
   - Registered **Service Worker** with active `fetch` handler.

2. **Configure the Web App Manifest**:
   - Link in HTML `<head>`: `<link rel="manifest" href="/manifest.webmanifest">`.
   - Set `theme_color` (controls browser chrome/notch color) and `background_color` (controls splash screen canvas).
   - Provide standard 192px and 512px PNG icons, plus a 512px icon with `"purpose": "maskable"` for Android adaptive icons.

3. **Select Cache Strategies by Asset Type**:
   - **Static Assets (CSS, JS, Fonts, App Icons)**: Use **Cache-First** (instant load from local cache, fallback to network).
   - **Dynamic User Data (API calls, Dashboards)**: Use **Network-First** with cached fallback for offline access.
   - **Content Feeds & Documentation**: Use **Stale-While-Revalidate** (returns cached version immediately, updates cache in background).

4. **Implement Custom Install Prompt UX**:
   - Intercept the `beforeinstallprompt` event and suppress default mini-infobars.
   - Show a contextual in-app button or banner (e.g. 'Install App for Offline Access') in an unobtrusive spot.
   - For iOS Safari: Provide lightweight visual instructions pointing to the Share icon and 'Add to Home Screen'.

5. **Provide a Polished Offline Experience**:
   - Always serve a styled `/offline.html` fallback page when network fails and no cached response exists.
   - Inform the user gracefully with a non-blocking toast banner ('You are currently offline. Changes will sync when reconnected').

6. **Engineer Native App Shell & Gesture Navigation**:
   - Set `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` so `env(safe-area-inset-bottom)` is populated on notched devices.
   - Lock root container with `position: fixed; inset: 0` or `100dvh` to prevent mobile browser URL-bar collapsing and rubber-band jumpiness.
   - Implement horizontal page navigation via compositor-thread CSS scroll-snap (`display: flex; overflow-x: auto; scroll-snap-type: x mandatory; overscroll-behavior-x: contain`) to achieve 60fps momentum without gesture library overhead.
   - Disable snap during programmatic smooth scrolls via `.is-animating { scroll-snap-type: none; }` to prevent Safari/Firefox scroll stutter.
   - Clamp progress against iOS rubber-banding, sync active indicator using `requestAnimationFrame` via refs, isolate off-screen panels with `inert`, and mount adjacent neighbor pages to prevent blank visual flashes.

## Output format

```html
<!-- HTML Head PWA Setup -->
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#4F46E5">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">

<script>
  // Service Worker Registration
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js')
        .then(reg => console.log('SW registered:', reg.scope))
        .catch(err => console.error('SW registration failed:', err));
    });
  }
</script>
```

```javascript
// Service Worker (sw.js)
const CACHE_NAME = 'app-v1';
const STATIC_ASSETS = ['/', '/index.html', '/offline.html', '/css/styles.css', '/js/app.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(() => caches.match('/offline.html'))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
```

```css
/* PWA App Shell Layout & Scroll-Snap Scroller */
.pwa-shell {
  position: fixed; inset: 0;
  display: flex; flex-direction: column;
}
.pwa-scroller {
  flex: 1; min-height: 0; display: flex;
  overflow-x: auto; overflow-y: hidden;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.pwa-scroller.is-animating { scroll-snap-type: none; }
.pwa-page {
  flex: 0 0 100%; width: 100%;
  scroll-snap-align: start; scroll-snap-stop: always;
  overflow-y: auto; overscroll-behavior-y: contain;
}
.pwa-nav {
  position: relative; display: flex;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
```

## Examples

**Example 1:**
Input: "Convert our React SaaS dashboard into an installable PWA that works offline."
Output:
A complete `manifest.webmanifest` with standalone display and maskable icons, a registration script with update notification, a Service Worker using Network-First for API and Cache-First for static assets, and a branded `/offline.html` fallback.

**Example 2:**
Input: "Build a TikTok/Reels-style mobile PWA app shell with swipeable full-screen tabs and a synced bottom nav bar."
Output:
A standalone PWA shell utilizing `assets/SwipeTabs.jsx` with safe-area insets, fixed viewport, CSS scroll-snap scroller with `overscroll-behavior-x: contain`, lazy neighbor pre-mounting, off-screen `inert` isolation, and an active indicator synced via `requestAnimationFrame`.

## Edge cases

- **Service Worker Updates & Caching Traps**: Never cache `sw.js` itself (serve `sw.js` with HTTP header `Cache-Control: no-cache, no-store, must-revalidate`).
- **iOS Viewport / Navigation Bars**: iOS standalone PWAs do not show browser navigation controls. Ensure your in-app UI provides its own Back button or top navigation bar.
- **Browser Back/Forward Gesture Collisions**: Swiping right on the first page can trigger browser back navigation. Always set `overscroll-behavior-x: contain` on horizontal scrollers.
- **Scroll-Snap Fighting Programmatic Smooth Scroll**: Mandatory scroll-snap causes Safari and Firefox to stutter or stall during smooth nav taps. Temporarily remove snap (`scroll-snap-type: none` via `.is-animating`) while the programmatic scroll runs.
- **Viewport Resizing & Rotation in Standalone Mode**: Keep a single-subscription `ResizeObserver` on the pager to re-align `scrollLeft = active * clientWidth` on real container width changes.
- **Off-Screen Focus Leaks**: `aria-hidden` alone allows Tab keyboard navigation to land in invisible tabs. Apply the HTML `inert` attribute to inactive tab panels.
- **Nested Horizontal Carousels**: Inner horizontal scrollers inside a swipe tab page fight parent swipe gestures; isolate them with `overscroll-behavior-x: contain` or disable page snapping while inner gestures are active.

## Bundled resources

| File | Read it when |
|---|---|
| `references/manifest-spec.md` | When configuring full Web App Manifest fields, app shortcuts, and icon schemas |
| `references/caching-strategies.md` | When implementing Workbox, Cache-First, Network-First, or Stale-While-Revalidate |
| `references/offline-and-install.md` | When building in-app install buttons, iOS prompt dialogs, or offline fallback pages |
| `references/app-shell-navigation.md` | When building swipeable tab navigation, gesture app shells, router sync, or scroll-snap layouts |
| `assets/SwipeTabs.jsx` | Production-ready React component for swipeable full-screen tabs with synced bottom navigation |
| `../design-mobile-viewport-units/SKILL.md` | When handling mobile viewport height (svh/lvh/dvh), safe-area insets, Dynamic Island, or virtual keyboard resize behavior |
