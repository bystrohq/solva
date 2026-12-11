# Design Token Naming Specification

## W3C DTCG Format (Design Tokens Community Group)

Use structured kebab-case token naming:
`{namespace}-{category}-{concept}-{property}-{variant}-{state}`

### Examples:
- `app-color-feedback-error-bg-hover`
- `app-space-inset-card-sm`
- `app-radius-surface-default`

## Tailwind CSS Theme Integration

```css
@theme {
  --color-surface-canvas: var(--surface-canvas);
  --color-surface-card: var(--surface-card);
  --color-primary: var(--action-primary-default);
  --radius-card: var(--radius-lg);
}
```
