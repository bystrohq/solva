# @solva/web

Web App + PWA instalable de **Solva**, publicada en <https://app-solva.vercel.app>.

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

Regla: si cambia algo de producto en `src/lib`, `src/components` o `src/views` del panel, se replica acá en el mismo PR. Lo que no cambia nunca es el contrato (`@solva/shared`).

## Comandos

```bash
pnpm --filter @solva/web dev        # http://127.0.0.1:5180
pnpm --filter @solva/web typecheck
pnpm --filter @solva/web build      # incluye scripts/check-build.mjs
pnpm --filter @solva/web icons      # regenera los PNG desde ../../deska-panel/icon.svg
```

## Cuenta cloud (`/cuenta`)

La Web App incluye una cuenta real con Supabase Auth (magic link) y el API cloud
de `apps/cloud`. Se abre en `/cuenta` y no comparte estado con el modo demo/local.

Variables de build (Vercel):

| Variable | Qué es |
| --- | --- |
| `VITE_SUPABASE_URL` | URL del proyecto Supabase |
| `VITE_SUPABASE_ANON_KEY` | publishable/anon key (pública) |
| `VITE_CLOUD_API_BASE` | URL pública del API cloud, sin `/` final |

Sin esas variables, `/cuenta` muestra el setup y la app sigue en demo/local. Nunca
poner `SUPABASE_SERVICE_ROLE_KEY`, `ML_CLIENT_SECRET` ni `TOKEN_ENCRYPTION_KEY` en
variables `VITE_*`. Setup completo en [`docs/CLOUD.md`](../../docs/CLOUD.md).

`callback.html` sigue siendo el puente del OAuth local (`localhost:3456`). El
callback cloud es `https://api-solva.vercel.app/api/ml/callback` (lo sirve
`apps/cloud`, no este archivo).

## PWA y deploy

- `public/manifest.webmanifest`: `display: standalone`, `start_url`/`scope` en `/`.
- `public/sw.js`: app shell y assets en caché. **Nunca** cachea `/api/*` ni `/health`.
- `public/callback.html`: redirect URI de Mercado Libre (issue #16). No se borra.
- `vercel.json`: framework Vite, `dist` como salida y rewrite de SPA a `/index.html`.
  `base: '/'` en `vite.config.ts`: la app vive en la raíz de su dominio.

El deploy corre en Vercel, proyecto **app-solva** con Root Directory `apps/web`.
Si `pnpm` no resuelve `@solva/design-tokens` desde la raíz del monorepo, el
camino que funciona es build local + `--prebuilt`:

```bash
pnpm --filter @solva/web build
pnpm dlx vercel@latest deploy --prebuilt --prod   # desde apps/web
```

`scripts/check-build.mjs` falla si falta el manifest, un ícono, el service worker o el callback.
