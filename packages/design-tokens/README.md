# @solva/design-tokens

La única fuente de verdad visual de Solva: **Web App**, **PWA instalada** y **panel de Deska** toman de acá los colores, la tipografía, las sombras y el movimiento.

## Uso

En el CSS de entrada de la app, después de Tailwind:

```css
@import 'tailwindcss';
@import '@solva/design-tokens/tokens.css';
```

Y declarar la dependencia:

```json
"dependencies": { "@solva/design-tokens": "workspace:*" }
```

Eso expone:

- Tokens en crudo: `var(--solva-paper)`, `var(--solva-ink)`, `var(--solva-accent)`, `var(--solva-shadow)`…
- Utilidades Tailwind: `bg-paper`, `bg-paper-2`, `bg-card`, `bg-raise`, `text-ink`, `text-muted`, `text-faint`, `bg-accent`, `text-accent-ink`, `bg-good-soft`, `text-bad`, `border-line`, `shadow-panel`, `shadow-lift`…
- Base: tipografía del `body`, selección, scrollbars, `:focus-visible`, `prefers-reduced-motion`.
- Clases de producto: `.display`, `.figure`, `.num`, `.label`, `.rise`, `.pop`, `.fade`, `.view-in`, `.live-dot`.

## Tema

`<html data-theme="light">` o `<html data-theme="dark">`. Sin atributo se usa el tema claro.
El panel de Deska lo escribe Deska; la Web App lo resuelve con `matchMedia` y lo persiste.

## Nunca

- Hex, `rgb()`, `hsl()` ni `bg-[#…]` en componentes.
- Utilidades de la paleta cruda de Tailwind (`text-zinc-400`, `bg-amber-300`).
- Un color nuevo sin un rol semántico nuevo documentado acá y en `.agents/skills/design-system/SKILL.md`.
