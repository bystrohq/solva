---
name: design-system
description: "Contrato visual de Solva. Cargala antes de crear, editar o revisar cualquier UI en apps/deska-panel (panel de Deska), apps/web (Web App + PWA) o componentes compartidos: layout, componentes, colores, tipografía, espaciado, radios, sombras, movimiento, responsive o accesibilidad. Garantiza que las tres superficies se lean como un solo producto. No aplica a backend, datos, OAuth, MCP ni infraestructura."
---

# Solva · Design System

Una sola UI, tres ventanas: **panel de Deska**, **Web App** y **PWA instalada**. La persona que escanea su cuarto y la que revisa sus ventas ven el mismo producto, no tres.

Fuente de verdad de los valores: [`packages/design-tokens/tokens.css`](../../../packages/design-tokens/tokens.css). Leelo antes de elegir un color, radio o sombra. Esta skill **no** repite los valores: nombra los tokens.

## Contrato

- **Sólo tokens.** Nada de hex, `rgb()`, `hsl()`, `bg-[#…]`, ni utilidades de la paleta cruda de Tailwind (`text-zinc-400`, `bg-amber-300`). Si falta un valor, se agrega al paquete de tokens con un rol semántico nuevo y se documenta acá.
- **Un tema por atributo.** `data-theme="light|dark"` sobre `<html>`. Deska lo escribe; la Web App lo resuelve con `matchMedia` y lo persiste. Nada de `prefers-color-scheme` suelto en componentes.
- **Un solo look.** Superficies en lugar de líneas: el orden lo da el fondo (`paper` → `card` → `raise`), no los bordes. Inter con `-0.006em`, una sola tipografía, sin monoespaciada.
- **Un solo acento.** El amarillo (`accent`) es la marca. Presupuesto por viewport: un relleno principal, un borde o bajo­rayado de estado, un dato vivo. Nunca fondos de tarjeta, títulos ni gráficos completos.
- **Un solo kit.** Las primitivas compartidas viven en [`packages/ui/src/index.tsx`](../../../packages/ui/src/index.tsx) (`Button`, `Card`, `Chip`, `Segmented`, `Switch`, `RangeSlider`, `BrandMark`, `cx`) y se consumen en `apps/web` y `apps/marketing`. `apps/deska-panel` las espeja en [`apps/deska-panel/src/components/ui.tsx`](../../../apps/deska-panel/src/components/ui.tsx) con las mismas clases, sin inventar un segundo lenguaje ni instalar otra librería de UI.
- **Un solo set de iconos.** `lucide-react`. Trazo 2.2–2.4 para iconos de 14–16 px, `strokeWidth` 1.9 sólo en estados vacíos grandes.
- **Español para la persona, inglés para el código.** Sentence case. Sin signos de exclamación, sin voz de marketing dentro de la app.

## Escala

| Rol | Regla |
| --- | --- |
| Texto | `text-[13px]` secundario · `14px` cuerpo denso · `15px` base · `17px` título de modal · `18px` campo de dinero · `22px` cifra · `26px` cifra protagonista |
| Pesos | 550 etiquetas · 600 títulos · 650 `.display` · 680 `.figure` |
| Radios | `20px` tarjetas · `16px` modales · `12px` campos y miniaturas · `rounded-full` botones, chips, dots |
| Elevación | `shadow-panel` (reposo, ultra sutil) y `shadow-lift` (modal, popover). Sin sombras en botones de navegación lateral |
| Espaciado | Grilla de 4 px. Header 56 px (`h-14`). Gaps 8 / 12 / 16. Tarjeta `px-3.5 py-3` |
| Movimiento | 150–220 ms, `ease-out`, una sola vez. Entradas: `.rise`, `.pop`, `.fade`, `.view-in`. Loops sólo para señal de vida (`.live-dot`) y escaneo |

## Colores por rol

| Token | Trabajo |
| --- | --- |
| `paper` / `paper-2` | Fondo de la app / relleno de campos, chips neutros y segmentados |
| `card` / `raise` | Tarjeta y modal / elemento elevado sobre una superficie |
| `ink` / `muted` / `faint` | Texto principal / secundario / terciario y placeholders |
| `accent` / `accent-strong` / `accent-soft` / `accent-ink` | Marca: CTA primario, selección, barra de slider / hover de CTA primario / lavado de acento / texto sobre acento |
| `good` · `bad` · `info` (+ `-soft`) | Veredictos: ganancia, bloqueo/error, información. Siempre con etiqueta o icono, nunca solo color |
| `on-solid` | Texto sobre relleno sólido (`good`, `bad`, `ink`) |

## Componentes

Recetas completas (clases exactas, estados y cuándo usarlos): [`references/components.md`](references/components.md).
Matriz de plataformas (qué puede diferir y qué jamás): [`references/platforms.md`](references/platforms.md).

Cada componente tiene que traer **todos** sus estados: reposo, hover, `focus-visible`, presionado, `disabled`, cargando, vacío y error. Un control que no reacciona al teclado o al toque está incompleto.

## Prohibido

- Un segundo sistema de diseño, un segundo set de iconos o un componente de otra librería copiado sin adaptar.
- Degradados decorativos, glassmorphism, neón, sombras de color, bordes en cada tarjeta.
- Emojis como iconos de interfaz. Precios con símbolo dentro de un `number`. Fechas sin ISO en el contrato.
- Animación perpetua fuera de la señal de vida, o `transition` de más de 340 ms.
- Texto gris claro sobre `paper` (contraste < 4.5:1), iconos sin `aria-label`, `div` con `onClick`.

## Antes de terminar

1. ¿Entraste por el paquete de tokens o escribiste un color a mano?
2. ¿La pantalla se ve igual en `light` y en `dark`?
3. ¿Hay carga, vacío y error?
4. ¿Funciona a 380 px de ancho (ventana de Deska) y a 1440 px?
5. ¿Cada acción tiene hover, foco visible y estado deshabilitado?
6. ¿Se entiende sin leer la leyenda?

## Skills hermanas

| Skill | Cuándo |
| --- | --- |
| `design-system-tokens` | Cambiar la arquitectura de tokens o migrar valores |
| `design-pwa` | Manifest, service worker, instalación, shell de la PWA |
| `design-mobile-viewport-units` | `dvh`/`svh`, safe-area, teclado virtual |
| `design-mobile-patterns` | Zona del pulgar, bottom nav, bottom sheets |
| `design-component-states` | Especificar los estados de un componente nuevo |
| `design-motion` | Curvas, springs, presupuesto de 60 fps |
| `design-layout-grid` | Grillas y ritmo de espaciado |
| `design-typography` | Escala, medida de lectura, alineación óptica |
| `design-accessibility` | WCAG AA, teclado, foco, ARIA |
| `design-ux-writing` | Microcopy, errores, estados vacíos |
| `design-dashboard-dataviz` | Ventas, métricas, gráficos |
| `design-audit-ui-ux-slop` | Auditoría adversarial antes de mergear UI |
| `design-interface-review` | Revisión de un PR de frontend |
| `design-verify-implementation` | Verificar que el código cumple lo prometido |
