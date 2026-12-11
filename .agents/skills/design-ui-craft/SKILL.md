---
name: design-ui-craft
description: "Refines micro-visual and micro-interaction craft: multi-layer box shadows, inner glows, subtle container borders, nested corner radii math, submenu safe-triangles, stable picker ordering, tooltip warm-up/handoff timing, hold-vs-click gestures, and perceived speed. Use when polishing UI surfaces, elevated cards, menus, pickers, tooltips, hover states, or crafting high-trust software aesthetics."
---

# Design UI Craft

Delivers high-precision visual polish: multi-layered elevation shadows, nested corner radius mathematics, subtle inner borders, and tactile micro-details.

## When to use this skill

- Polishing card surfaces, modals, popovers, and elevated containers.
- Replacing harsh single drop shadows with natural, multi-layer diffused ambient shadows.
- Adding subtle specular highlights (`inset 0 1px 0 rgba(255,255,255,0.1)`) to buttons and cards.
- Calculating mathematically harmonious nested corner radiuses.
- **Do not use** for overall layout grids or color palettes (use `design-layout-grid` and `design-color-system`).

## Workflow

1. **Construct Multi-Layer Ambient Shadows**:
   - Never use a single heavy shadow like `box-shadow: 0 4px 10px rgba(0,0,0,0.5)`.
   - Combine two or three layers: a sharp key light shadow for proximity and a soft, diffused ambient shadow for elevation.

2. **Calculate Nested Corner Radii**:
   - When placing a child element inside a padded container, enforce the nested radius law:
     `inner_radius = outer_radius - padding`.
   - If `padding = 12px` and `outer_radius = 16px`, then `inner_radius = 4px`.
   - If `outer_radius <= padding`, set `inner_radius = 0` or keep minimal (`4px`).

3. **Add Crisp Surface Edges (1px Borders)**:
   - On light surfaces: use subtle dark alpha borders (`border: 1px solid rgba(0,0,0,0.06)`).
   - On dark surfaces: use subtle light alpha borders (`border: 1px solid rgba(255,255,255,0.08)`).
   - Top-edge specular highlight: add `box-shadow: inset 0 1px 0 0 rgba(255,255,255,0.08)` to simulate directional overhead light.

4. **Refine Interactive Micro-states & Behavioral Craft**:
   - **Button/card states**: Default resting elevation -> Hover (`transform: translateY(-1px)` + softer ambient blur) -> Active/Pressed (reset `translateY(0)`, tighter blur, stronger border opacity).
   - **Submenu safe-triangle (aiming tolerance)**: Keep a diagonal hover corridor between a parent menu item and its open submenu so moving diagonally toward lower submenu items never prematurely closes the menu.
   - **Stable multi-select / picker ordering (anti-jump rule)**: Auto-focus the filter input on open for immediate type-to-filter and arrow navigation. Group already-selected items at the top on open, **but never reorder an item the moment it is toggled while open** (a misclick must be undoable in place). Re-group only on close/reopen.
   - **Context-aware tooltip timing (warm-up + instant handoff)**: Delay the first tooltip (longer on familiar everyday chrome like sidebar nav; faster on unfamiliar icon-only controls). Once a tooltip is visible, hovering an adjacent control shows the next tooltip **immediately (0 ms)** because the user is actively scanning options.
   - **Hold-vs-click intent**: Differentiate quick-hold gestures from explicit toggle clicks (e.g., holding a push-to-record hotkey while media plays resumes playback on release; clicking the record button returns to paused).
   - **Stateful chrome**: Animate icons to reflect state (e.g., sidebar collapse/expand), pair resize handles with subtle hints that dismiss on click, and surface keyboard shortcuts unobtrusively.
   - **Perceived speed & latency budgets**: For everyday work tools, eliminate blocking loading screens with local-first caches and optimistic updates so interactions feel like ink flowing immediately from a pen. When live partial output would interrupt user flow (e.g., streaming dictation typos), show a minimal active indicator and commit the clean result inside a strict end-to-end latency budget (e.g., ≤700 ms).

5. **Ensure Visual Restraint**:
   - Avoid visual noise: do not apply gradients, shadows, borders, and glows to the same element simultaneously. Pick one dominant visual technique per component.

## Output format

```css
/* Premium Elevated Card */
.craft-card {
  background-color: var(--surface-card);
  border-radius: 12px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  /* Two-layer natural shadow */
  box-shadow:
    0 1px 2px 0 rgba(0, 0, 0, 0.05),
    0 4px 12px -2px rgba(0, 0, 0, 0.08);
  padding: 16px;
  transition: transform 150ms ease, box-shadow 150ms ease;
}

.craft-card:hover {
  transform: translateY(-1px);
  box-shadow:
    0 2px 4px 0 rgba(0, 0, 0, 0.06),
    0 8px 24px -4px rgba(0, 0, 0, 0.12);
}

/* Dark Mode Specular Card */
.dark .craft-card {
  background-color: #131927;
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.06),
    0 4px 20px rgba(0, 0, 0, 0.5);
}
```

## Examples

**Example 1:**
Input: "Make this plain grey dashboard card look polished and high-end."
Output:
Replacement of flat grey border with a refined 1px translucent alpha stroke, a multi-layer ambient shadow, an inset top-edge highlight, and mathematically matched 8px inner button radius inside the 16px container.

## Edge cases

- **Safari Backdrop Filter Glitches**: When combining `backdrop-filter: blur()` with `border-radius`, add `overflow: hidden` and `transform: translateZ(0)` to prevent corner clipping artifacts.
- **Nested Rounded Borders**: Mismatched radii produce an amateur 'squished' appearance; always apply the `outer_radius - padding` formula.

## Bundled resources

| File | Read it when |
|---|---|
| `references/shadow-and-border-recipes.md` | When looking up multi-layer shadow CSS tokens for light and dark themes |
