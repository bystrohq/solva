---
name: design-typography
description: "Constructs typographic scales, font pairings, optimal reading measures (45-75 chars), optical alignment, and fluid responsive type. Use when setting font families, establishing type scales, styling editorial long-form text, or fixing legibility issues."
---

# Design Typography

Builds clean, legible typographic systems with mathematical modular scales, fluid responsive sizing, and optical rhythm.

## When to use this skill

- Choosing font pairings for a product, website, or web app (e.g. geometric sans with editorial serif).
- Defining font sizes, line heights (`line-height`), and letter spacing (`letter-spacing`).
- Establishing reading ergonomics: maximum line measures (45–75 characters per line), paragraph spacing, and list rhythm.
- Configuring tabular numbers (`tabular-nums`) for dashboards, receipts, and numerical grids.
- **Do not use** for overall layout grids or container breakpoints (use `design-layout-grid`).

## Workflow

1. **Select Font Pairings**:
   - Pair an expressive display typeface for headings (h1, h2) with a neutral, highly readable workhorse for body copy.
   - Workhorse Body Fonts: Inter, Geist, SF Pro, Roboto, Plus Jakarta Sans.
   - Editorial / High-End Headings: Playfair Display, Instrument Serif, Fraunces, Newsreader.
   - Monospace / Technical: JetBrains Mono, Geist Mono, Fira Code.

2. **Choose the Modular Scale Ratio**:
   - **Minor Third (1.200)**: Clean, compact; best for dense SaaS dashboards and web applications.
   - **Major Third (1.250)**: Standard, balanced; best for modern marketing sites and consumer apps.
   - **Perfect Fourth (1.333)**: Dramatic contrast; best for editorial layouts and creative portfolios.

3. **Calculate Line Heights & Letter Spacing**:
   - As font size increases, line height must *decrease* (Body 16px -> line-height 1.5; Title 32px -> line-height 1.25; Display 56px -> line-height 1.1).
   - As font size increases, letter spacing must *tighten* (Body 16px -> tracking `0` or `+0.01em`; Display 48px -> tracking `-0.02em` to `-0.03em`).

4. **Enforce Reading Measure**:
   - Set max-width on long-form text containers to `65ch` (45–75 characters per line).
   - Never let body text stretch across full-width desktop monitors.

5. **Enable Modern Font Features**:
   - Numbers in tables and financial data: enforce `font-variant-numeric: tabular-nums` to prevent columns from wobbling when numbers change.
   - Ensure `font-feature-settings: "cv02", "cv03", "cv04", "cv11"` are enabled on fonts like Inter for cleaner glyphs.

## Output format

```css
:root {
  /* Type Families */
  --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-display: 'Instrument Serif', Georgia, serif;
  --font-mono: 'JetBrains Mono', monospace;

  /* Type Scale (Major Third - 1.250) */
  --text-xs:   0.75rem;   /* 12px | line-height: 1.4  | tracking: +0.02em */
  --text-sm:   0.875rem;  /* 14px | line-height: 1.45 | tracking: 0 */
  --text-base: 1rem;      /* 16px | line-height: 1.5  | tracking: 0 */
  --text-lg:   1.25rem;   /* 20px | line-height: 1.4  | tracking: -0.01em */
  --text-xl:   1.563rem;  /* 25px | line-height: 1.3  | tracking: -0.015em */
  --text-2xl:  1.953rem;  /* 31px | line-height: 1.25 | tracking: -0.02em */
  --text-3xl:  2.441rem;  /* 39px | line-height: 1.2  | tracking: -0.025em */
  --text-4xl:  3.052rem;  /* 49px | line-height: 1.15 | tracking: -0.03em */

  /* Reading Measure */
  --measure-prose: 65ch;
}
```

## Examples

**Example 1:**
Input: "Define the typography system for an editorial tech publication with code snippets."
Output:
A paired hierarchy using Instrument Serif for headlines, Inter for body text constrained to `65ch` with 1.6 line height, and JetBrains Mono with `tabular-nums` for code and metadata tables.

## Edge cases

- **Missing Web Fonts / Flash of Unstyled Text**: Always declare a matching system font fallback chain with similar x-height (e.g., `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto`).
- **All-Caps Text**: When styling labels or badges in uppercase (`text-transform: uppercase`), always add letter spacing (`letter-spacing: 0.05em` to `0.08em`) to preserve legibility.
- **Multilingual Support**: Ensure chosen fonts include full Unicode glyph sets for accented characters, Cyrillic, and CJK if global localization is required.

## Bundled resources

| File | Read it when |
|---|---|
| `references/type-scale-formulas.md` | When calculating fluid clamp() typography or looking up modular ratio multipliers |
