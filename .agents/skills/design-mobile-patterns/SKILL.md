---
name: design-mobile-patterns
description: "Optimizes interfaces for mobile screens: thumb-zone reachability, at least 48px touch targets, safe area insets, bottom navigation, and native web feel. Use when adapting web apps for mobile viewports, designing bottom sheets, or building mobile-first navigation."
---

# Design Mobile Patterns

Engineers mobile-first user interfaces with thumb-zone ergonomics, accessible 48px touch targets, bottom sheets, and native web performance.

## When to use this skill

- Adapting a desktop web app or website for mobile screen viewports.
- Designing mobile navigation bars, bottom tab bars, or drawer menus.
- Handling mobile-specific hardware constraints (notch, home indicator, safe area insets).
- Preventing common mobile browser annoyances (300ms tap delay, accidental double-tap zoom, iOS input zoom).
- For mobile viewport units (100svh/lvh/dvh), address bar jumpiness, virtual keyboard resize behavior, or full-screen mobile height sizing, use `design-mobile-viewport-units`.
- **Do not use** for Apple platform HIG specific details (use `design-apple-hig`).

## Workflow

1. **Design for the Thumb Zone & the 1-Step Core Action (The Lazy Thumb)**:
   - Roughly half of mobile users operate with one hand; place primary actions (CTAs, bottom tab navigation, search triggers) in the bottom 40% of the screen.
   - Identify the app's single core action and ruthlessly cut it to **1 step** from launch (one tap, one swipe, or one photo rather than scroll → menu → type). Make its trigger the largest focal element on screen, anchored in the bottom thumb zone.
   - Keep secondary/destructive actions or settings in top corners where accidental thumb presses are unlikely.

2. **Enforce 48×48px Touch Targets**:
   - Minimum interactive touch target size: **48×48px** (WCAG 2.5.5) or **44×44px** (iOS minimum).
   - If the visual icon is 20px, expand its clickable hit area with invisible padding or `::after` pseudo-element.
   - Maintain at least **8px** spacing between adjacent touch targets to eliminate mis-taps.

3. **Respect Safe Area Insets**:
   - Use `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` to prevent fixed navigation from overlapping the notch or iOS home bar.
   - Declare viewport meta tag with `viewport-fit=cover`:
     `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.

4. **Prevent Mobile Browser Quirks**:
   - Form inputs: set font size to at least **16px** to prevent iOS Safari from automatically zooming into the page on focus.
   - Remove touch callout: `-webkit-touch-callout: none`.
   - Prevent horizontal page swaying: `body { overflow-x: hidden; width: 100%; }`.

5. **Standardize Bottom Sheet Modals**:
   - On mobile, replace centered desktop modal dialogs with sliding bottom sheets.
   - Include a visible grab handle (36×4px rounded bar) at the top of the sheet.

## Output format

```css
/* Mobile Ergonomics & Safe Area Utility */
.mobile-bottom-nav {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  height: calc(56px + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  background-color: var(--surface-card);
  border-top: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-around;
  z-index: 40;
}

.touch-target {
  min-width: 48px;
  min-height: 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  touch-action: manipulation;
}

/* Prevent iOS Zoom on Input Focus */
input, select, textarea {
  font-size: 1rem !important; /* 16px prevents zoom */
}
```

## Examples

**Example 1:**
Input: "Convert a desktop dashboard with top nav and small buttons into an ergonomic mobile view."
Output:
Bottom tab bar with 4 primary destinations, safe area padding for iPhone home indicator, full-width thumb-accessible primary action button pinned above the tab bar, and 16px input fields.

## Edge cases

- **Virtual Keyboard Overlap**: When virtual keyboard appears, fixed bottom buttons can obscure text fields. Use the CSS `interactive-widget=resizes-content` viewport tag or listen for window visual viewport resize events.
- **Pull-to-Refresh Conflicts**: If implementing custom touch gestures, disable default browser pull-to-refresh on scrollable sub-containers using `overscroll-behavior-y: contain`.

## Bundled resources

| File | Read it when |
|---|---|
| `references/mobile-touch-guidelines.md` | When checking thumb zone heat maps, gesture mechanics, or safe area rules |
| `../design-mobile-viewport-units/SKILL.md` | When dealing with viewport units (svh/lvh/dvh), safe-area insets, iOS 26 quirks, or virtual-keyboard resizing |
