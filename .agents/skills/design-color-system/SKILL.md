---
name: design-color-system
description: "Generates cohesive, accessible color palettes with 60-30-10 distribution, semantic token scales, dark mode inversions, strict contrast ratios, and truthful state-encoded object surfaces. Use when establishing a brand color palette, configuring dark mode colors, defining semantic feedback colors (success, error, warning, info), or encoding live product state into a core object's appearance."
---

# Design Color System

Establishes accessible, mathematically sound color systems for digital interfaces, ensuring WCAG AA/AAA compliance across light and dark themes.

## When to use this skill

- Generating a complete interface color palette from a single brand hex code.
- Defining semantic status colors (success, error, warning, info) that harmonize with the brand.
- Constructing light and dark theme token ramps with intentional surface luminance steps.
- Fixing contrast failures and unreadable text across surfaces.
- **Do not use** for layout token hierarchies, spacing scales, or packaging a full design system contract as a project skill (use `design-system-tokens` instead).

## Workflow

1. **Establish the Core Roles (60-30-10 Rule)**:
   - **60% Neutral Surface**: Backgrounds, page containers, and card panels (light: `#F8FAFC`-`#FFFFFF`; dark: `#090D16`-`#151C2C`).
   - **30% Structural Secondary**: Borders, dividers, subtle secondary text, and inactive button states.
   - **10% Brand Accent**: Primary call-to-action buttons, active navigation indicators, and key badges.

2. **Generate the Luminance Ramp**:
   - Create a 9-step or 11-step scale (50, 100, 200, ..., 900, 950) for each hue.
   - Anchor steps in perceptual color space (OKLCH or HSL with lightness adjustments) to prevent perceptual hue shift across shades.

3. **Map Semantic Functional Tokens**:
   - **Success**: Green family (e.g. emerald/mint); minimum 4.5:1 contrast against surface.
   - **Warning**: Amber/orange family; avoid low-contrast yellow text on white (use amber-700/800 for text).
   - **Error / Destructive**: Crimson/red family; distinct from brand color even if brand is reddish.
   - **Info / Neutral Alert**: Cyan or slate family.

4. **Construct Dark Mode Inversion**:
   - Never use pure `#000000` for background surfaces; use tinted charcoal/slate (`#0B0F19`) to reduce eye strain and preserve elevation shadows.
   - Invert elevation: higher surfaces in dark mode become *lighter* (adding subtle white opacity `rgba(255,255,255,0.05)` or higher lightness step).
   - Desaturate saturated accent colors by 10-15% in dark mode to prevent visual vibration against dark backgrounds.

5. **Verify Contrast Ratios**:
   - Normal text (<18px / <14pt bold): minimum **4.5:1** contrast against its immediate background.
   - Large text (>=18px or >=14pt bold): minimum **3:1** contrast.
   - Interactive components and borders: minimum **3:1** contrast.

6. **Use Parameterized Derivation for User-Customizable Themes**:
   - When exposing custom themes to users, do not ask them to configure dozens of independent color variables (which breaks hierarchy and produces unreadable palettes).
   - Derive the full semantic palette (surfaces, borders, text tiers, hovers, subtle washes) mathematically from **3 base variables** (`background`, `accent`, `contrast`) in a perceptual space like OKLCH so users get genuine personalization without sacrificing legibility.

7. **Encode State, Not Decoration (Living Artifacts)**:
   - When color represents live product state on a core object (a card, document, or tile), define a deterministic category-to-color map and reuse it everywhere the same data appears. The object's color must update when the data changes and return to its baseline when the state clears (e.g. a paid-off card returning to white).
   - Keep category hues distinguishable in the object's actual material context (glows, gradients, dark surfaces), and never let them collide with success, warning, or error roles. Pair every hue with a label, icon, or pattern so color is not the only carrier.

## Output format

```markdown
### Color Palette Specification

#### 1. Neutral Surface Scale (Slate)
- `neutral-50`: `#F8FAFC` (Page Background)
- `neutral-100`: `#F1F5F9` (Card Surface Light)
- `neutral-200`: `#E2E8F0` (Borders & Dividers)
- `neutral-600`: `#475569` (Muted/Secondary Text - 5.2:1 contrast)
- `neutral-900`: `#0F172A` (Primary Headline Text - 14.8:1 contrast)

#### 2. Primary Accent Scale (Brand Indigo)
- `primary-500`: `#6366F1` (Default interactive fill)
- `primary-600`: `#4F46E5` (Hover state - 4.8:1 contrast on white)
- `primary-700`: `#4338CA` (Active/Pressed state)

#### 3. Semantic Status Roles
- `status-success`: `#10B981` (Surface), `#065F46` (Text on Light - 5.5:1)
- `status-error`: `#EF4444` (Surface), `#991B1B` (Text on Light - 5.8:1)
- `status-warning`: `#F59E0B` (Surface), `#92400E` (Text on Light - 4.9:1)

#### 4. Dark Mode Mappings
- Background Page: `#090D16`
- Card Container: `#131927` (with `border: 1px solid rgba(255,255,255,0.08)`)
- Text Primary: `#F8FAFC` (16.2:1 contrast)
- Text Secondary: `#94A3B8` (7.1:1 contrast)

#### 5. Object State Encoding (Living Artifact)
- Food & drink: `#F59E0B` + utensil icon (unpaid purchases only)
- Travel: `#10B981` + plane icon
- Entertainment: `#EC4899` + ticket icon
- Baseline (zero balance): `#FFFFFF` with no tint
- Detail parity: the same tokens drive the category breakdown.
```

## Examples

**Example 1:**
Input: "Create an accessible dark and light mode color palette for a fintech SaaS with brand blue #2563EB."
Output:
A 9-step neutral slate ramp (`#F8FAFC` to `#0B0F19`), an accent blue ramp with verified 4.5:1 contrast for text buttons (`#1D4ED8` on light, `#60A5FA` on dark), semantic status tokens with dark mode inversions, and surface border tokens using RGBA alpha channels.

## Edge cases

- **Yellow or Bright Green Brand Colors**: Cannot be used for text or icons on white without failing contrast. Derive a darkened shade (`#854D0E` for amber, `#166534` for green) for foreground elements while preserving the bright tint for badges and button fills with dark text.
- **Glassmorphism / Translucent Backgrounds**: Measure contrast against the *worst-case* background underneath the blur, not the average color.
- **Stateful Object Surfaces**: Categorical hues that work in a flat chart may fail once composited into glows, gradients, or dark material. Validate category distinctness and text contrast on the object itself, not on the page background, and ensure color-vision deficiency does not remove the meaning (pair with icons or patterns).
- **Missing Brand Hue**: Default to modern neutral tech slate (`#0F172A`) with sapphire accent (`#3B82F6`).

## Bundled resources

| File | Read it when |
|---|---|
| `references/contrast-and-scales.md` | When calculating exact OKLCH lightness steps, WCAG formulas, or dark mode elevation math |
