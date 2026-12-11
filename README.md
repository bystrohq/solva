# Solva

**Escaneás una habitación, el agente la vende.** Identifica cada objeto, lo tasa con los costos reales de Mercado Libre, responde a los compradores y publica — con una persona aprobando lo importante.

Proyecto para el **Deskathon** (entrega: sábado 12 de diciembre). Corre dentro de [Deska](https://deska.dev) como panel nativo con su propio MCP.

---

## Cómo funciona

1. **Escaneo.** Una foto del cuarto → un modelo de visión devuelve objetos con bounding boxes y una descripción.
2. **Tasación.** Comparables + tabla de costos (comisión ML, cuotas, envío por tamaño, impuestos) → precio sugerido, rango, piso de negociación y **neto real** por unidad.
3. **Publicación.** OAuth 2.0 + PKCE contra Mercado Libre; fotos, categoría, atributos y precio. Sin reventar la cuenta.
4. **Conversación.** Preguntas de compradores entrantes por webhook (o polling cada 8 s), borrador del agente, aprobación humana y envío con filtro anti-ban.
5. **Control.** Todo se ve y se opera desde el panel de Deska: sala, tasación, preguntas, estado de la conexión ML.

El panel expone **6 acciones MCP** (`read_state`, `focus_item`, `apply_evaluation`, `set_negotiation_policy`, `push_question`, `stage_answer`) para que cualquier agente de Deska —o Dex— pueda leer y mover la sala sin scraping de UI.

## Stack

| Capa | Tecnología |
| --- | --- |
| Monorepo | pnpm workspaces + TypeScript estricto |
| Contrato | `packages/shared`: zod 4, fees, eventos SSE, acciones Deska |
| Panel | React 19 · Vite 7 (`base: './'`) · Tailwind CSS 4 · lucide-react · SDK de Deska (`sdk: 8`) |
| Servidor | Node 22 · Hono · `@hono/node-server` · SQLite (`better-sqlite3`) · `sharp` |
| Cloud | Supabase Auth + Postgres con RLS · Hono (`apps/cloud`) · OAuth ML por usuario |
| IA | Vercel AI SDK (`ai`, `@ai-sdk/google` / `@ai-sdk/openai`) |
| Tests | Vitest |

## Estructura

```
solva/
├── packages/shared/        CONTRATO CONGELADO v1 (tipos, zod, fees, SSE, acciones)
├── apps/server/            API Hono (salud, estado, SSE, OAuth ML, tasación)
├── apps/cloud/             API cloud multi-tenant (Supabase Auth + RLS + ML por usuario)
├── supabase/               migraciones, RLS y test de aislamiento
├── apps/deska-panel/       Panel (panel.json + build listo para "Load a folder")
├── apps/web/               Web App + PWA instalable → app-solva.vercel.app
├── apps/marketing/         Landing pública → getsolva.vercel.app
├── docs/                   CONTRACT · INSTALL_DESKA · SECURITY · DEMO_SCRIPT
├── .agents/skills/         deska-panel · mercadolibre-api · agent-sync · design-system
└── scripts/validate-panel.mjs
```

## Quickstart

Requisitos: **Node ≥ 22** y **pnpm ≥ 10**.

```bash
git clone https://github.com/bystrohq/solva.git
cd solva
pnpm install
cp .env.example .env      # completá ML_CLIENT_ID/SECRET y TOKEN_ENCRYPTION_KEY
pnpm dev:server           # API en http://127.0.0.1:3456
```

Para verlo en Deska:

```bash
pnpm dev:panel            # Vite en http://localhost:5173
```

En Deska: **Marketplace → Yours → My panels → Create a panel → Build a panel → A page on localhost** → `http://localhost:5173`.
Ahí el panel tiene red (Deska no aplica el CSP a localhost) y la demo es en vivo: REST + SSE.

Para probar el panel **como se instala** (sandbox + acciones MCP):

```bash
pnpm build:panel          # deja apps/deska-panel/dist listo
pnpm check:panel          # valida panel.json con las reglas de Deska
```

En Deska: **Build a panel → Load a folder** → `apps/deska-panel/dist`.

> [!IMPORTANT]
> La carpeta del proyecto **no** se carga en Deska: tiene `node_modules` y supera el límite de 5000 archivos. Se carga `dist/`.

## Web App + PWA

`apps/web` (`@solva/web`) es la misma app en pantalla completa, instalable en móvil y escritorio, y se publica en **<https://app-solva.vercel.app>** (proyecto Vercel `app-solva`, Root Directory `apps/web`; ver `apps/web/vercel.json`).

```bash
pnpm dev:web              # Vite en http://127.0.0.1:5180
pnpm build:web            # build + validación de PWA (manifest, íconos, sw.js, callback.html)
```

- **Mismos tokens y mismos componentes** que el panel: la identidad no cambia entre panel, navegador y PWA instalada. Los colores son los `--solva-*` de `index.css`; el texto es el mismo.
- **Cámara en vivo** con detección automática (TFJS COCO-SSD, cargado en diferido) y cámara del sistema como respaldo.
- **Backend real** contra `VITE_API_BASE` (default `http://localhost:3456`); si no hay servidor, degrada a simulación sin romper nada.
- **Instalable**: `manifest.webmanifest`, íconos 192/512 (`any` y `maskable`) generados desde `apps/deska-panel/icon.svg`, `apple-touch-icon` y service worker con app shell en caché. `/api/*` y `/health` nunca se cachean.
- **`callback.html`** (redirect URI de Mercado Libre, issue #16) viaja en `apps/web/public/` y forma parte del deploy.

Los íconos se regeneran con `pnpm --filter @solva/web icons` cuando cambia el logo.

## Cuenta cloud (multi-tenant)

La Web App tiene una cuenta real en **`/cuenta`**: Supabase Auth con magic link,
Postgres multi-tenant con RLS y OAuth de Mercado Libre **por usuario**. El modo
demo/local y el panel de Deska siguen funcionando sin sesión.

```bash
pnpm dev:cloud            # API cloud en http://127.0.0.1:3457 (o PORT)
```

Variables de la Web App (Vercel): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
y `VITE_CLOUD_API_BASE`. El service role, el secreto de ML y
`TOKEN_ENCRYPTION_KEY` viven **sólo** en el API cloud. Setup completo:
[`docs/CLOUD.md`](docs/CLOUD.md) y [`supabase/README.md`](supabase/README.md).

## El detalle que define la arquitectura

Deska no permite que un paquete declare `agent` **y** `network` a la vez (y `network` exige hosts https, sin puerto ni `localhost`). Como las 6 acciones MCP son el corazón del proyecto, el panel no declara `network`. Consecuencia:

- **Página en localhost** → sin CSP de panel → `fetch` a `:3456` y SSE funcionando. Es el modo demo en vivo.
- **Carpeta cargada / instalada** → sandbox, sin red → el panel vive de `deska.storage` y de lo que el agente le empuja con `panel_action`.

El panel detecta el modo solo y muestra un chip. Ver [`docs/INSTALL_DESKA.md`](docs/INSTALL_DESKA.md).

## Scripts

| Comando | Qué hace |
| --- | --- |
| `pnpm dev:server` | API + SSE con watch |
| `pnpm dev:panel` | Vite para la página en localhost |
| `pnpm dev:web` | Vite de la Web App/PWA en `http://127.0.0.1:5180` |
| `pnpm dev:cloud` | API cloud en `http://127.0.0.1:3457` (Hono + Supabase) |
| `pnpm build:panel` | Build del panel + copia `panel.json`/`icon.svg` a `dist/` |
| `pnpm build:web` | Build de `apps/web` + validación de PWA para Vercel |
| `pnpm --filter @solva/cloud test` | Tests de OAuth, cifrado y health cloud |
| `pnpm check:panel` | Valida `panel.json` contra las reglas reales de Deska (incluye drift de acciones) |
| `pnpm typecheck` | `tsc --noEmit` en todos los workspaces |
| `pnpm test` | Vitest (servidor + cloud) |
| `pnpm build` | shared → server → panel → web |

## Estado

Funcionando:

- [x] Contrato v1 en `packages/shared` (schemas, fees MLA/MLM/MLC, SSE, 6 acciones MCP).
- [x] Panel con sala, tasación, preguntas, anti-ban local y acciones MCP.
- [x] API: `/health`, `/api/state`, `/api/events` (SSE con heartbeat), `/api/questions/:id/reply`, `/api/dev/simulate-question`.
- [x] Filtro anti-ban probado (bloquea teléfono, email, URL, redes).
- [x] `panel.json` validado con las reglas de Deska.
- [x] MVP cloud: Supabase Auth, RLS por tenant, OAuth ML por usuario y `/cuenta`.

Pendiente (Orquestador 2):

- [ ] OAuth 2.0 + PKCE y refresh cada 6 h.
- [ ] `POST /api/scan-room` con visión.
- [ ] `POST /api/items/:id/evaluate` con comparables (ML + búsqueda web).
- [ ] `POST /api/items/:id/publish` / `delist` / `link-ml`.
- [ ] Webhooks `questions` y `orders_v2` + polling fallback.

## Documentación

- [`docs/CONTRACT.md`](docs/CONTRACT.md) — endpoints, SSE, acciones, costos y reglas de evolución.
- [`docs/INSTALL_DESKA.md`](docs/INSTALL_DESKA.md) — instalar y verificar el panel.
- [`docs/SECURITY.md`](docs/SECURITY.md) — modelo de amenazas y controles (incluye cloud).
- [`docs/CLOUD.md`](docs/CLOUD.md) — Supabase, RLS, deploy del API cloud y OAuth por usuario.
- [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) — guion de 2 minutos.
- [`AGENTS.md`](AGENTS.md) — reglas para agentes y protocolo de coordinación.

## Licencia

MIT.
