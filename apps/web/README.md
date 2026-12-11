# @vendetodo/web

Web App + PWA instalable de VendeTodo, publicada en <https://vendetodoo.vercel.app>.

Es la **misma app** que el panel de Deska, sin el sandbox de Deska: pantalla completa, instalable, con cámara en vivo y conexión al backend real.

## De dónde sale el código

`src/lib`, `src/components` y `src/views` son el mismo cliente del panel (`apps/deska-panel/src`). La identidad visual es una sola y no se duplica a mano:

| Archivo | Diferencia con el panel |
| --- | --- |
| `src/index.css` | Idéntico. Los agregados de la Web App van al final, en "shell de la Web App". |
| `src/lib/store.tsx` | El mismo store. Sin acciones MCP (no hay agente acá) y con tema `auto` = sistema operativo. |
| `src/lib/host.ts` | Reemplaza al puente de Deska: `localStorage`, título, notificaciones y portapapeles. |
| `src/lib/actions.ts` | No existe: las 12 acciones MCP viven sólo en el panel. |
| `src/App.tsx` | Shell de pantalla completa (rail en escritorio, tabs abajo en móvil, safe areas). |

Regla: si cambia algo de producto en `src/lib`, `src/components` o `src/views` del panel, se replica acá en el mismo PR. Lo que no cambia nunca es el contrato (`@vendetodo/shared`).

## Comandos

```bash
pnpm --filter @vendetodo/web dev        # http://127.0.0.1:5180
pnpm --filter @vendetodo/web typecheck
pnpm --filter @vendetodo/web build      # incluye scripts/check-build.mjs
pnpm --filter @vendetodo/web icons      # regenera los PNG desde ../../deska-panel/icon.svg
```

## PWA y deploy

- `public/manifest.webmanifest`: `display: standalone`, `start_url`/`scope` en `/`.
- `public/sw.js`: app shell y assets en caché. **Nunca** cachea `/api/*` ni `/health`.
- `public/callback.html`: redirect URI de Mercado Libre (issue #16). No se borra.
- `vercel.json`: framework Vite, `dist` como salida y rewrite de SPA a `/index.html`.
  `base: '/'` en `vite.config.ts`: la app vive en la raíz de su dominio.

El deploy corre en Vercel, proyecto **vendetodoo** con Root Directory `apps/web`.
Si `pnpm` no resuelve `@vendetodo/design-tokens` desde la raíz del monorepo, el
camino que funciona es build local + `--prebuilt`:

```bash
pnpm --filter @vendetodo/web build
pnpm dlx vercel@latest deploy --prebuilt --prod   # desde apps/web
```

`scripts/check-build.mjs` falla si falta el manifest, un ícono, el service worker o el callback.
