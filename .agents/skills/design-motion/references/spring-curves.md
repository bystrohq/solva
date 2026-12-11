# Motion Curves & Spring Configurations

## 1. Natural Cubic-Bezier Easing Values

When CSS transitions are required instead of JavaScript spring libraries:

- **Ease-Out Deceleration (Entering & Exiting UI Elements)**:
  `cubic-bezier(0.16, 1, 0.3, 1)` (fast start, smooth deceleration — feels responsive because most progress happens immediately; avoid `ease-in` for interactive enter/exit because starting slow feels sluggish)
- **Ease-In-Out (On-Screen Repositioning)**:
  `cubic-bezier(0.65, 0, 0.35, 1)` (for elements already on screen moving from point A to point B, or longer editorial transitions)
- **Snappy Popover / Dialog (Playful Bounce)**:
  `cubic-bezier(0.34, 1.56, 0.64, 1)` (subtle overshooting spring — reserve for playful/consumer surfaces, not rigid utility tools)

## 2. Spring Physics Parameter Reference

Prefer springs over fixed durations for gesture-driven or interruptible UI so mid-flight retargeting preserves velocity:

| Motion Type | Stiffness | Damping | Mass | Description |
|---|---|---|---|---|
| **Snappy** | 400 | 32 | 0.8 | Buttons, switches, icons, utility tools (zero perceived lag, no bounce) |
| **Bouncy** | 300 | 18 | 1.0 | Playful reactions, milestones, consumer/habit badges |
| **Smooth** | 220 | 26 | 1.0 | Drawers, dialogs, expanding cards, editorial transitions |

## 3. When to Skip Animation Entirely

| Interaction | Motion Rule |
|---|---|
| Command palette / keyboard launcher (`Cmd+K`, `Cmd+Space`) | **0 ms** — user initiated via keyboard and already expects the result |
| High-frequency context menus & sidebar tab switches | **0 ms on open**; optional brief highlight/fade on selection confirm |
| Unavoidable wait states (file upload, app cold start) | Animate immediately to mask latency and communicate live progress |
| Instant high-stakes commits (transfers, irreversible actions) | Brief confirmation transition to close the trust delta between done and perceived done |
