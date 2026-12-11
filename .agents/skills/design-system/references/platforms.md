# Plataformas

Tres ventanas del mismo producto. **La marca no cambia; el shell sí.**

| | Panel de Deska (`apps/deska-panel`) | Web App (`apps/web`) | PWA instalada (misma `apps/web`) |
| --- | --- | --- | --- |
| Ancho típico | 380–520 px, ventana de Deska | 360 px a 1440 px | 360–430 px |
| Shell | Header 56 px + vista + franja de aviso abajo | Header 56 px + contenido con scroll | Igual + safe-area insets |
| Tema | Lo escribe Deska (`data-theme` en `<html>`) | `matchMedia` + preferencia persistida | Igual que la Web App |
| Datos | SDK de Deska + `panel.json` (acciones MCP) | `GET /api/state` + SSE | Igual, con cache |
| Red | **Ninguna** (`agent` XOR `network`) | Libre | Libre, con fallback offline |
| Scroll | `body` fijo, columnas con `.scroll-area` | Scroll normal de documento | Shell fijo, `100dvh` |

## Lo que NUNCA puede diferir

Tokens (colores, radios, sombras), tipografía y escala, primitivas de componentes, iconografía, tono del copy, duración del movimiento. Si una pantalla se ve distinta entre plataformas por algo que no sea layout o navegación, es un bug.

## Lo que sí puede diferir

- **Layout**: el panel es una columna angosta; la Web App puede usar dos o tres columnas y una barra lateral.
- **Navegación**: pestañas segmentadas en el panel; en la Web App pueden ser pestañas o una barra lateral; en la PWA, bottom nav.
- **Densidad**: la Web App puede mostrar más filas por pantalla, con los mismos tamaños de texto.

## Panel de Deska

- `body { overflow: hidden }` y cada columna scrollea sola (`.scroll-area`).
- `data-theme` viene de Deska. No hay `prefers-color-scheme`.
- Sin red: nada de `fetch` a APIs externas ni tokens en el cliente.
- El SDK se carga como script clásico (`/__deska/sdk.js`) antes de cualquier módulo.
- `panel.json` declara `agent` o `network`, nunca los dos. Agregar `network` rompe el paquete para siempre.
- Las acciones de `panel.json` espejan `packages/shared/src/deska-actions.ts`; `pnpm check:panel` falla si hay drift.

## Web App

- Mismo header de 56 px con el segmentado y la píldora de estado (sitio de Mercado Libre + conexión).
- El tema se resuelve una sola vez en el arranque, se aplica en `<html data-theme>` y se persiste.
- Un solo CTA `primary` por vista. El resto, `secondary` o `ghost`.
- Cero secretos: el cliente nunca ve tokens de Mercado Libre.

## PWA

- `manifest.webmanifest` con `name`, `short_name`, `start_url`, `display: "standalone"`, iconos 192 y 512 (`purpose: "maskable"`).
- `theme_color` = `paper` del tema activo (`#f4f3ef` claro / `#0c0d10` oscuro); `background_color` = `paper`. Si el tema puede cambiar, se actualiza el `<meta name="theme-color">` en runtime.
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` y `padding-bottom: env(safe-area-inset-bottom)` en la nav inferior.
- Alturas con `100dvh`/`svh` (nunca `100vh` a secas en iOS).
- Cache: estáticos cache-first, `/api/state` network-first, `sw.js` con `Cache-Control: no-store`.
- Offline: una `/offline.html` con los mismos tokens, tipografía y un `EmptyState` que explique qué pasó y qué hacer. Nunca la pantalla del navegador.
- Instalación: botón propio discreto; en iOS, instrucciones de "Compartir → Añadir a pantalla de inicio".
- Título y `theme-color` de la barra: mismo tono que el panel; la PWA no se siente como otro producto.

## Checklist cruzado

Antes de mergear un cambio de UI, abrilo en:

1. Panel de Deska (ventana angosta, tema claro y oscuro).
2. Web App a 390 px y a 1440 px.
3. PWA instalada en un teléfono, con un desplazamiento y sin red.

Las tres tienen que mostrar el mismo botón con el mismo radio, el mismo amarillo y la misma tipografía.
