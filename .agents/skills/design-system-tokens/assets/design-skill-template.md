---
name: design-system
description: "Use whenever creating, editing, restyling, or reviewing UI in [PROJECT]: components, pages, layouts, styles, colors, typography, spacing, motion, responsive behavior, or accessibility. Trigger on frontend work in [FRONTEND_PATHS]. Not for backend, data, or infrastructure changes."
---

# [PROJECT] Design System

Token source of truth: `[TOKEN_FILE]`. Read it before choosing any value; this skill names tokens and does not restate their values.

## Before writing UI

1. Read the token source above and reuse an existing component where one fits.
2. Use semantic tokens (`[--surface-card]`, `[--text-muted]`, `[--action-primary]`) instead of raw primitives, hex values, or arbitrary Tailwind colors.
3. If a needed token is missing, add it at the correct tier in `[TOKEN_FILE]` (primitive -> semantic -> component), then use the semantic name.
4. Check light and dark mode after the change.

## Rules

- **Dark mode**: semantic tokens flip targets; component token names stay identical.
- **Radii**: nested inner radius = outer radius - padding.
- **Spacing**: use the `[SPACING_SCALE]` scale; no arbitrary values.
- **Typography**: `[TYPE_SCALE_RULES]`.
- **Motion**: use `[MOTION_TOKENS]`; honor `prefers-reduced-motion`.
- **Accessibility**: body text at or above 4.5:1 contrast, visible `focus-visible`, `[TOUCH_TARGET]` minimum touch targets.

## Banned

- `[BANNED_PATTERN_1]`
- `[BANNED_PATTERN_2]`
- `[BANNED_PATTERN_3]`

## Verification

Before finishing a UI change:
- [ ] No hex values, raw primitives, or arbitrary spacing in the diff.
- [ ] Light and dark mode both checked.
- [ ] `[LINT_OR_TEST_COMMAND]` passes.

## References

| File | Read it when |
|---|---|
| `references/[components.md]` | Building or changing a component with project-specific structure |
| `references/[page-patterns.md]` | Assembling a new page or layout |

Create a reference file only when the detail is too long or too situational for this contract.
