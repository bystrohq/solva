# Type Scale Formulas & Fluid Typography

## 1. Modular Scale Ratios

| Scale Name | Ratio | Best For |
|---|---|---|
| **Minor Second** | 1.067 | Mobile compact views |
| **Major Second** | 1.125 | Compact data-dense tables |
| **Minor Third** | 1.200 | SaaS dashboards and utility apps |
| **Major Third** | 1.250 | Default modern web applications |
| **Perfect Fourth** | 1.333 | Marketing pages, blogs |
| **Golden Ratio** | 1.618 | High-drama landing pages, posters |

## 2. CSS clamp() Fluid Sizing Formula

```css
/* Fluid scale from 16px at 375px viewport to 20px at 1280px viewport */
font-size: clamp(1rem, 0.917rem + 0.44vw, 1.25rem);

/* Fluid display heading from 32px to 56px */
font-size: clamp(2rem, 1.337rem + 2.82vw, 3.5rem);
```

## 3. Font Feature Settings Reference

- `cv01` - `cv11`: Alternative glyphs (flat-top '1', curved 'l', alternate 'a' and 'g').
- `tnum`: Tabular figures (monospace numbers in proportional font).
- `zero`: Slashed zero for code readability.
- `ss01` - `ss08`: Stylistic sets (e.g. geometric ampersand).
