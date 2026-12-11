---
name: design-deconstruct-ui
description: "Deconstructs a live website, screenshot, or animation into its underlying layout grid, typography scale, CSS techniques, and motion curves. Use when analyzing a reference site, reverse-engineering a visual effect, or understanding how an award-winning interface was built."
---

# Design Deconstruct UI

Reverse-engineers live websites, screenshots, or motion references into their foundational layout systems, CSS techniques, and token structures.

## When to use this skill

- Analyzing an award-winning or reference website to understand how it was built.
- Reverse-engineering complex visual effects (e.g. mesh gradients, dynamic shadows, sticky scroll stories).
- Extracting color palettes, typographic scales, and spacing rhythms from a screenshot or URL.
- Deconstructing smooth spring animations and micro-interactions.
- **Do not use** for converting Figma files into tokenized code (use `design-figma-to-code`).

## Workflow

1. **Start from a real reference, not a recalled average**: Look at how actual products solved the same flow. Mobbin is one source of screens and flows; use its MCP if connected. Never invent a statistic or case study to win a design argument.
2. **Analyze the Layout Skeleton**:
   - What is the container max-width? (e.g. 1200px vs 1440px vs full-width fluid).
   - What grid system is active? (12-column, flex auto-fit, or asymmetrical bento).
   - How is whitespace proportioned? (Measure margin ratios between sections).

3. **Extract Typographic Anatomy**:
   - Identify font families (Display serif vs Sans body vs Mono accents).
   - Determine scale ratio (e.g. Major Third 1.25 vs Perfect Fourth 1.33).
   - Measure line-height and letter-spacing tracking on large display headings.

4. **Decode Surface Materials & Lighting**:
   - Are shadows flat or multi-layered? (Look for key light + ambient light spread).
   - Are borders opaque or translucent alpha channels (`rgba(0,0,0,0.08)`)?
   - Is backdrop blur or noise grain utilized?

5. **Reverse-Engineer Animation Mechanics**:
   - Is motion driven by CSS transitions or spring physics?
   - What properties are animating? (Check transforms vs layout properties).
   - Estimate timing: duration in milliseconds and easing curve profile.

6. **Synthesize Reproducible Code Recipes**:
   - Provide clean, modern HTML/Tailwind/CSS code recreating the deconstructed effect.

## Output format

```markdown
### UI Deconstruction Analysis

#### 1. Layout & Grid Architecture
- **Container**: Max-width `1280px`, centered with `padding-inline: 32px`.
- **Hero Grid**: Asymmetric 12-column grid (Left text = 7 cols, Right visual = 5 cols).

#### 2. Typography Recipe
- **Headline**: Instrument Serif, 64px, `line-height: 1.05`, `letter-spacing: -0.02em`.
- **Body**: Inter, 16px, `line-height: 1.6`, `color: #475569`.

#### 3. Surface & Lighting
- **Card**: `#FFFFFF` surface with `1px solid rgba(0,0,0,0.06)` border.
- **Shadow**: `box-shadow: 0 1px 2px rgba(0,0,0,0.05), 0 8px 24px -4px rgba(0,0,0,0.08)`.

#### 4. Reproducible Code
```css
.deconstructed-card {
  background: #ffffff;
  border: 1px solid rgba(0, 0, 0, 0.06);
  border-radius: 16px;
  box-shadow: 0 1px 2px rgba(0,0,0,0.05), 0 8px 24px -4px rgba(0,0,0,0.08);
}
```
```

## Examples

**Example 1:**
Input: "How does Stripe achieve their glowing interactive button effect?"
Output:
Deconstruction explaining the pseudo-element border gradient trick, CSS `radial-gradient` tracking mouse coordinates, and multi-layer drop shadow with `backdrop-filter: blur()`.

## Edge cases

- **Hidden Complexity in WebGL**: If an effect is rendered inside a WebGL `<canvas>`, identify the shader technique (e.g. Three.js fragment shader) and provide a lightweight pure CSS/SVG approximation.
