---
name: design-iconography
description: "Establishes a unified iconography system: pixel grids (16/24/32), consistent stroke weights, optical centering, and accessible SVG specs. Use when designing, selecting, or auditing icons in a UI or design system."
---

# Design Iconography

Standardizes icon systems with pixel-grid alignment, consistent stroke weights, optical centering, and accessible SVG wrappers.

## When to use this skill

- Selecting and configuring an icon library (Lucide, Heroicons, Phosphor, Radix Icons).
- Standardizing icon sizes (16px, 20px, 24px, 32px) and bounding box padding.
- Enforcing visual optical balance and matching stroke weights to body typography.
- Ensuring SVG accessibility with `aria-hidden="true"` or accessible SVG titles.
- **Do not use** for complex illustrations or marketing hero graphics.

## Workflow

1. **Establish the Standard Icon Grid**:
   - Primary UI Icon: **24×24px** with a 2px inner padding (live area = 20×20px).
   - Compact / Dense Icon: **16×16px** (input fields, tags, table rows).
   - Navigation / Large Icon: **32×32px** (feature sections, bottom mobile nav).

2. **Match Stroke Weight to Typography**:
   - Pair regular text (400 weight) with `1.5px` or `1.75px` stroke weight.
   - Pair medium/semibold text (500–600 weight) with `2px` stroke weight.
   - Avoid mixing outlined/stroke icons with solid/filled icons in the same component set unless representing active state toggle.

3. **Ensure Optical Centering**:
   - Icons with asymmetric geometry (e.g. Play triangle) must be optically nudged by 1–2px towards their heavier side.
   - Center icons in buttons using `display: inline-flex; align-items: center; justify-content: center`.

4. **Standardize SVG Markup**:
   - Always set `fill="none"`, `stroke="currentColor"`, `stroke-width="2"`, `stroke-linecap="round"`, `stroke-linejoin="round"`.
   - Using `currentColor` ensures the icon automatically inherits the color of its parent text.

5. **Apply Accessibility Rules**:
   - Decorative icons accompanying text: add `aria-hidden="true"`.
   - Standalone icon buttons (e.g. close 'X', search magnifying glass): MUST have `aria-label="Close dialog"` on the button parent.

## Output format

```tsx
// Accessible Icon Component Wrapper
export function AccessibleIcon({
  icon: Icon,
  label,
  size = 20,
  className
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label?: string;
  size?: number;
  className?: string;
}) {
  if (label) {
    return (
      <span className="inline-flex items-center justify-center">
        <Icon size={size} className={className} aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return <Icon size={size} className={className} aria-hidden="true" />;
}
```

## Examples

**Example 1:**
Input: "Specify the icon set and rules for our design system buttons and navigation."
Output:
Standardization on Lucide React with 20px default icons on a 24px bounding box, `currentColor` inheritance, `aria-hidden="true"` by default, and standalone button wrappers with mandatory `aria-label`.

## Edge cases

- **Icon Shrinking in Flex Containers**: In flexbox layouts, icons often get squished if text is long. Always add `flex-shrink: 0` to the icon element.
- **Filled vs Outlined States**: In navigation bars, use outlined icons for inactive tabs and solid/filled icons for the active tab to provide clear affordance.

## Bundled resources

| File | Read it when |
|---|---|
| `references/icon-grid-spec.md` | When reviewing pixel alignment, live area padding, or optical sizing formulas |
