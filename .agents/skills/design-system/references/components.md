# Componentes

Clases exactas de las primitivas del panel. `apps/web` las replica **igual**: mismos tokens, mismos radios, mismos tamaños, mismos estados. Si un componente necesita algo distinto, primero se cambia acá y después en el código.

Todas las recetas asumen el `@import` del paquete de tokens y Tailwind 4.

## Botón

```tsx
// base
'inline-flex select-none items-center justify-center gap-1.5 rounded-full font-semibold transition-[background-color,color,opacity,transform,filter] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100'
```

| Variante | Clases | Uso |
| --- | --- | --- |
| `primary` | `bg-accent text-accent-ink hover:brightness-95` | Una sola por vista: la acción que hace avanzar |
| `secondary` | `bg-paper-2 text-ink hover:bg-[color-mix(in_srgb,var(--solva-paper-2)_82%,var(--solva-ink))]` | Acción normal |
| `ghost` | `text-muted hover:bg-paper-2 hover:text-ink` | Acción terciaria, toolbar |
| `danger` | `bg-bad text-on-solid hover:brightness-95` | Sólo confirmaciones destructivas |
| `quiet` | igual a `secondary`, sin peso visual | Filas y acciones densas |

| Tamaño | Clases |
| --- | --- |
| `sm` | `h-8 px-2.5 text-[13px]` |
| `md` | `h-9 px-3.5 text-[14px]` |
| `lg` | `h-11 px-4 text-[15px]` |

`IconButton`: `grid size-9 shrink-0 place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-150 hover:bg-paper-2 hover:text-ink active:scale-95 disabled:opacity-40`, con `aria-label` y `title` obligatorios.

## Chip

`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium leading-none`

| Tono | Clases |
| --- | --- |
| neutral | `bg-paper-2 text-muted` |
| accent | `bg-accent-soft text-ink` |
| good | `bg-good-soft text-good` |
| bad | `bg-bad-soft text-bad` |
| info | `bg-info-soft text-info` |

`Dot`: `inline-block size-1.5 rounded-full` + un color de rol (`bg-good`, `bg-bad`, `bg-accent`). Señal de vida: `live-dot bg-good`.

## Segmentado (tabs)

Contenedor: `inline-flex items-center gap-0.5 rounded-full bg-paper-2 p-1` con `role="tablist"`.
Item activo: `bg-raise text-ink shadow-panel`; inactivo: `text-muted hover:text-ink`.
Altura `h-8` (sm) / `h-9` (md), `px-3` / `px-3.5`, `text-[13px]` / `text-[14px]`, `rounded-full font-semibold`.
Badge numérico: `num grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-bold leading-none text-accent-ink`.

## Interruptor

Pista: `relative h-7 w-10 shrink-0 rounded-full transition-colors duration-200`, prendido `bg-ink`, apagado `bg-[color-mix(in_srgb,var(--solva-ink)_16%,transparent)]`.
Perilla: `absolute top-1 size-4 rounded-full shadow-sm transition-[left,background-color] duration-200`, prendida `left-[20px] bg-accent`, apagada `left-1 bg-card`.
Va dentro de un `<label>` con `role="switch"`, `aria-checked` y `aria-label`.

## Campo de texto

Base `.field` (vive en el panel y en el paquete de tokens del panel): `background: paper-2`, `border-radius: 12px`, foco con `box-shadow: inset 0 0 0 2px var(--solva-ring)`.

- `TextInput`: `field h-10 w-full px-3 text-[15px] text-ink outline-none placeholder:text-faint`
- `MoneyInput`: `field flex h-11 items-center overflow-hidden`, input `text-[18px] font-semibold tabular-nums tracking-tight`, código de moneda `text-[13px] font-medium text-muted`
- `Field` (etiqueta + hint): etiqueta `.label` (13 px / 550 / `muted`), hint `mt-1.5 text-[13px] leading-snug text-muted`

## Contenedores

| Pieza | Clases |
| --- | --- |
| `Card` | `rounded-[20px] bg-card shadow-panel` |
| `SectionTitle` | fila `flex items-center gap-2`, icono `size-4 text-muted` (strokeWidth 2.2), título `text-[15px] font-semibold`, hint `text-[13px] text-faint` |
| `Stat` | `rounded-2xl bg-card px-3 py-2.5 shadow-panel`, label `text-[13px] text-muted`, valor `num mt-1 text-[22px] font-semibold leading-none` |
| `EmptyState` | columna centrada `gap-1.5 px-4 py-6`, halo `size-11 rounded-full bg-paper-2 text-muted`, título `text-[15px] font-semibold`, cuerpo `max-w-[30ch] text-[14px] leading-snug text-muted` |
| `Modal` | overlay `fixed inset-0 z-50 bg-ink/35 backdrop-blur-[3px]` + `.fade`; panel `pop max-h-full w-full rounded-2xl bg-card shadow-lift` (16 px), ancho `max-w-[560px]`, título `.display text-[17px]`, cuerpo `.scroll-y px-4 py-2.5`, footer `px-4 pb-3 pt-1` |

## Avisos

- Error de negocio (anti-ban): `flex items-start gap-2 rounded-xl bg-bad-soft px-3 py-2 text-[14px] leading-snug text-bad` con icono `AlertCircle size-4`.
- Toast: píldora `h-8 rounded-full px-4 text-[14px] font-semibold`, `bg-good` / `bg-bad` / `bg-ink text-paper`, entrada `.rise`, `role="status"`.
- Confirmación positiva en línea: `inline-flex items-center gap-1 text-good` con `Check size-3.5` (strokeWidth 3).

## Iconos

`lucide-react`, `size-3.5` (12–13 px de texto), `size-4` (14–16 px), `size-5` (halo de estado vacío). `strokeWidth` 2.2–2.4; 1.9 sólo en el icono grande del estado vacío.

## Estados mínimos por componente

| Estado | Cómo se ve |
| --- | --- |
| hover | Cambio de superficie (`paper-2` → mezcla 82 % con `ink`) o `brightness-95` |
| `focus-visible` | Aro `2px var(--solva-ring)` con `outline-offset: 2px` (los campos lo resuelven con el aro inset) |
| presionado | `active:scale-[0.97]` / `active:scale-95` |
| disabled | `opacity-45`, sin cursor, sin escala |
| cargando | Barra `.scanning`, skeleton con `bg-paper-2`, o spinner sólo si la geometría es desconocida |
| vacío | `EmptyState` con icono, título, cuerpo y acción |
| error | `bg-bad-soft text-bad`, con la causa en texto plano |
