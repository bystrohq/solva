# Color Contrast & Ramp Formulas

## 1. Contrast Ratio Standards (WCAG 2.2)

- **Level AA Body Text**: 4.5:1 minimum for text under 18pt (or 14pt bold).
- **Level AA Large Text**: 3:0:1 minimum for text >= 18pt or >= 14pt bold.
- **Level AAA Body Text**: 7:0:1 minimum for enhanced contrast.
- **UI Components & Graphical Objects**: 3:0:1 minimum against adjacent surface colors.

## 2. 60-30-10 Color Allocation Guide

| Proportion | Role | Light Theme Example | Dark Theme Example |
|---|---|---|---|
| **60% Dominant** | Canvas, app container, main background | `#FFFFFF` / `#F8FAFC` | `#090D16` / `#0F172A` |
| **30% Secondary** | Cards, sidebars, borders, muted copy | `#F1F5F9`, `#E2E8F0`, `#64748B` | `#1E293B`, `#334155`, `#94A3B8` |
| **10% Accent** | Primary buttons, focus rings, badges | `#2563EB` / `#4F46E5` | `#3B82F6` / `#6366F1` |

## 3. Dark Theme Elevation Ramp

In dark mode, elevated surfaces do not rely solely on drop shadows because dark surfaces absorb shadows. Use step-wise luminance lightening:

1. `elevation-0` (Canvas Background): `#090D16`
2. `elevation-1` (Sidebar / Flat Card): `#111827`
3. `elevation-2` (Raised Card / Popover): `#1F2937`
4. `elevation-3` (Modal / Dropdown Menu): `#374151`
5. `elevation-overlay`: Subtle top border (`border-top: 1px solid rgba(255,255,255,0.12)`).
