# Component State Audit Checklist

## Complete 8-State Verification Matrix

| State | Visual Indicator | Accessibility Attributes | Interactive? |
|---|---|---|---|
| **1. Default** | Base token styling | Role defined (button, input, etc.) | Yes |
| **2. Hover** | +5% surface lightness or -1px translateY | Not applicable (visual only) | Yes |
| **3. Focus-Visible** | 2px offset solid outline | Tab stop enabled | Yes |
| **4. Active (Pressed)**| Inset shadow or scale(0.98) | Not applicable | Yes |
| **5. Loading / Busy** | Skeleton shimmer or spinner | `aria-busy="true"`, disabled | No |
| **6. Disabled** | 45% opacity, slate fill | `aria-disabled="true"` or `disabled` | No |
| **7. Empty** | Icon + descriptive copy + CTA | Accessible description | Yes |
| **8. Error / Invalid** | Red border (4.5:1), inline text | `aria-invalid="true"`, `aria-describedby` | Yes |

## Extended High-Trust States (When Applicable)

| State | Visual Indicator | Copy & Recovery Requirement | Interactive? |
|---|---|---|---|
| **Calibrating / Slow-Start** | Active progress indicator (distinct from empty) | Frame as working for the user (*"Calibrating to your patterns"*), never broken | Optional |
| **On-Hold / Stuck (High-Stakes)** | Warning/info status badge + clear timeline | Plain-language reason + what happens next + 1-tap Support CTA (never silent) | Yes |
| **End-of-List / Zero-Result Search** | Divider or empty state with fallback items | Never a dead end — surface suggested queries, related items, or clear next action | Yes |
