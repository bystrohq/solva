---
name: design-layout-grid
description: "Architects responsive spatial systems: 4/8pt spacing scales, container max-widths, CSS grid/flexbox layouts, and breakpoint rules. Use when creating responsive layouts, organizing page grids, or fixing awkward alignments and whitespace."
---

# Design Layout Grid

Engineers responsive page layouts, 4/8pt spacing scales, container max-widths, and CSS Grid/Flexbox structures.

## When to use this skill

- Setting up page layout containers, sidebars, headers, and footer shells.
- Defining spacing tokens (margins, padding, gap) using an 8pt spatial grid.
- Implementing responsive multi-column layouts across desktop, tablet, and mobile breakpoints.
- Aligning cards, bento grids, and form controls to a cohesive vertical and horizontal rhythm.
- **Do not use** for micro-surface finishes (borders, shadows) — use `design-ui-craft`.

## Workflow

1. **Establish the 8pt Spatial Scale**:
   - Base unit = `8px`. Use `4px` half-steps strictly for compact component internals (icon gaps, tag padding).
   - Core scale: `4px` (0.5), `8px` (1), `12px` (1.5), `16px` (2), `24px` (3), `32px` (4), `48px` (6), `64px` (8), `96px` (12).

2. **Define Standard Breakpoints & Container Widths**:
   - Mobile: `< 640px` (fluid, 16px page margins).
   - Tablet: `640px – 1023px` (fluid, 24px page margins).
   - Desktop / Laptop: `1024px – 1279px` (max-width `1140px`).
   - Wide Desktop: `>= 1280px` (max-width `1280px` or `1440px` centered with `margin-inline: auto`).

3. **Construct the Grid Architecture**:
   - 12-column grid for complex desktop dashboards and marketing layouts (`grid-template-columns: repeat(12, 1fr)`).
   - Column gutters: 16px on mobile, 24px on tablet, 32px on desktop.
   - For content-first cards, use auto-fit grids: `grid-template-columns: repeat(auto-fit, minmax(300px, 1fr))`.

4. **Apply Proximity & Hierarchy Spacing**:
   - Related items inside a card: small gap (`8px`–`12px`).
   - Gap between distinct cards: medium gap (`24px`–`32px`).
   - Gap between page sections: large gap (`64px`–`96px`).
   - Heading to body copy: spacing below heading should be roughly half the spacing above it.

5. **Check Alignment & Optical Centering**:
   - Align left edges of headers, body text, and input controls along a clean vertical axis.
   - Prevent horizontal scrollbars by wrapping child elements with `min-width: 0` in flex/grid parents.

## Output format

```css
:root {
  /* 8pt Spacing Scale */
  --space-1:  0.25rem; /* 4px */
  --space-2:  0.5rem;  /* 8px */
  --space-3:  0.75rem; /* 12px */
  --space-4:  1rem;    /* 16px */
  --space-6:  1.5rem;  /* 24px */
  --space-8:  2rem;    /* 32px */
  --space-12: 3rem;    /* 48px */
  --space-16: 4rem;    /* 64px */
  --space-24: 6rem;    /* 96px */

  /* Containers */
  --container-sm: 640px;
  --container-md: 768px;
  --container-lg: 1024px;
  --container-xl: 1280px;
}

.page-container {
  width: 100%;
  max-width: var(--container-xl);
  margin-inline: auto;
  padding-inline: var(--space-4);
}

@media (min-width: 768px) {
  .page-container {
    padding-inline: var(--space-8);
  }
}
```

## Examples

**Example 1:**
Input: "Design a responsive 3-column feature grid that collapses cleanly on mobile."
Output:
A CSS Grid declaration using `repeat(auto-fit, minmax(280px, 1fr))` with `gap: 24px`, 16px card internal padding, and responsive media query adjustments for full-width mobile viewports.

## Edge cases

- **Nested Flex/Grid Truncation**: When text with `text-overflow: ellipsis` fails to truncate in a flex child, add `min-width: 0` to the flex item container.
- **Scrollbar Layout Shift**: Prevent sudden page jitter when vertical scrollbars appear by declaring `scrollbar-gutter: stable`.
- **Asymmetrical Cards**: When card content heights vary, use `display: flex; flex-direction: column` and set `margin-top: auto` on footer action buttons to keep them horizontally aligned.

## Bundled resources

| File | Read it when |
|---|---|
| `references/grid-formulas.md` | When calculating bento grid layouts, sidebar offsets, or fluid grid margins |
