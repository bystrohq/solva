<div align="center">

<img src="./.github/readme/logo.png" width="80" height="80" alt="Solva" />

# Solva

Escaneás una habitación, el agente la vende.

[Web App](https://app-solva.vercel.app) · [Landing](https://getsolva.vercel.app) · [Docs](docs/CONTRACT.md) · [Deska](https://deska.dev)

<img src="./.github/readme/hero.png" width="100%" alt="Solva Web App en escritorio junto al panel nativo de Deska" />

</div>

---

## Qué es esto

Solva es un marketplace de consignación asistida por agentes, construido para el **Deskathon** (entrega: sábado 12 de diciembre). Identifica cada objeto de una habitación, lo tasa con costos reales de Mercado Libre, responde preguntas de compradores y publica — siempre con una persona aprobando lo importante.

| Superficie | Qué hace | Dónde corre |
| --- | --- | --- |
| **Deska Panel** | Sala, tasación, bandeja y **12 acciones MCP** para que un agente opere la UI | [Deska](https://deska.dev) (`apps/deska-panel`) |
| **Web App + PWA** | Misma experiencia en pantalla completa con cámara en vivo e instalable | [app-solva.vercel.app](https://app-solva.vercel.app) |
| **Server API** | OAuth 2.0 + PKCE con ML, visión, tasación con comparables, SSE y anti-ban | Hono + SQLite (`apps/server`) |
| **Cloud API** | Cuenta multi-tenant con Supabase Auth, RLS y OAuth ML por usuario | Hono + Postgres (`apps/cloud`) |
| **Landing** | Página pública de producto | [getsolva.vercel.app](https://getsolva.vercel.app) |

### Cómo funciona

1. **Escaneo.** Una foto del cuarto → visión devuelve objetos con bounding boxes y descripción.
2. **Tasación.** Comparables + tabla de costos (comisión ML, cuotas, envío por tamaño, impuestos) → precio sugerido, rango, piso de negociación y **neto real** por unidad.
3. **Publicación.** OAuth 2.0 + PKCE contra Mercado Libre; fotos, categoría, atributos y precio.
4. **Conversación.** Preguntas entrantes por webhook (o polling cada 8 s), borrador del agente, aprobación humana y envío con filtro anti-ban.
5. **Control.** El panel expone `read_state`, `focus_item`, `apply_evaluation`, `set_negotiation_policy`, `push_question` y `stage_answer` para que cualquier agente de Deska —o Dex— opere la sala sin scraping de UI.

---

## Estructura del repositorio

Monorepo con **pnpm workspaces** y TypeScript estricto:

```
apps/
  deska-panel/   Panel nativo de Deska (panel.json + build listo para "Load a folder")
  web/           Web App + PWA instalable (app-solva.vercel.app)
  server/        API Hono (salud, estado, SSE, OAuth ML, tasación, anti-ban)
  cloud/         API cloud multi-tenant (Supabase Auth + RLS + ML por usuario)
  marketing/     Landing pública (getsolva.vercel.app)

packages/
  shared/        Contrato congelado v1 (schemas zod, fees MLA/MLM/MLC, SSE, acciones Deska)
  ui/            Primitivas React compartidas entre superficies
  design-tokens/ Tokens visuales (--solva-*) compartidos

supabase/        Migraciones, políticas RLS y test de aislamiento
docs/            CONTRACT, INSTALL_DESKA, SECURITY, CLOUD, DEMO_SCRIPT
scripts/         validate-panel.mjs (reglas reales de Deska)
```

**Reglas clave**

- **Contrato congelado:** `packages/shared` y [`docs/CONTRACT.md`](docs/CONTRACT.md) son la fuente de verdad. Cambios sólo aditivos.
- **Deska `agent` XOR `network`:** el panel declara `agent` (12 acciones MCP), por lo que Deska no le permite `network`. En `localhost` corre en vivo contra `:3456`; empaquetado con *Load a folder* vive de `deska.storage` y `panel_action`, y **sin un agente conectado es una simulación local**. Ver [`docs/INSTALL_DESKA.md`](docs/INSTALL_DESKA.md).
- **Anti-ban estricto:** teléfonos, WhatsApp, emails, URLs y redes se bloquean antes de responder (`detectContactLeaks`) tanto en servidor como en panel.
- **Cero secretos en el cliente:** tokens OAuth cifrados con AES-256-GCM sólo en servidor / cloud.

### Qué es (y qué no es) el panel de Deska

El panel de Deska **no es el producto standalone**: es la cabina que opera un agente.

- **No tiene red.** No llama a internet, al servidor de Solva ni a Mercado Libre. La regla `agent` XOR `network` es permanente para este paquete.
- **Sin un agente conectado es una simulación local:** no hay visión con IA, ni publicación real, ni preguntas en vivo.
- **Publicar en modo carpeta sólo marca el ítem como listo/simulado.** El agente completa la publicación real desde su lado.
- **El producto completo es la Web App/PWA.** Dentro de Deska, el único modo conectado es **A page on localhost**, que no tiene acciones MCP.
- **Una versión conectada sería otro panel, con otro id.** Este paquete no puede agregar red en el futuro.

---

## Stack

| Capa | Elección | Por qué |
| --- | --- | --- |
| Contrato | `packages/shared` (Zod 4) | Schemas compartidos, cálculo de fees MLA/MLM/MLC y eventos SSE |
| Panel & Web | React 19 · Vite 7 · Tailwind CSS 4 · `lucide-react` | Tokens `--solva-*` idénticos entre Deska, navegador y PWA |
| Visión local | `@tensorflow-models/coco-ssd` + `tfjs` | Detección en diferido en cámara en vivo con respaldo del sistema |
| API local | Node 22 · Hono · SQLite (`better-sqlite3`) · `sharp` | Liviano, rápido para demo local con SSE y recorte de imágenes |
| Cloud | Supabase Auth + Postgres con RLS · Hono | Multi-tenant real con OAuth de Mercado Libre por usuario |
| IA | Vercel AI SDK (`ai`, `@ai-sdk/google` / `@ai-sdk/openai`) | Visión, tasación con comparables y borradores de respuesta |
| Tests | Vitest | Suite unitaria y de integración en `server` y `cloud` |

---

## Quickstart

Requisitos: **Node ≥ 22** y **pnpm ≥ 10**.

```bash
git clone https://github.com/bystrohq/solva.git
cd solva
pnpm install
cp .env.example .env      # completá ML_CLIENT_ID/SECRET y TOKEN_ENCRYPTION_KEY
pnpm dev:server           # API + SSE en http://127.0.0.1:3456
```

Para correr las interfaces en local:

```bash
pnpm dev:web              # Web App / PWA en http://127.0.0.1:5180
pnpm dev:panel            # Panel para Deska en http://localhost:5173
pnpm dev:cloud            # API cloud en http://127.0.0.1:3457
```

Para probar el panel dentro de **Deska**:

- **Modo en vivo:** *Marketplace → Yours → My panels → Create a panel → Build a panel → A page on localhost* → `http://localhost:5173`.
- **Modo empaquetado (sandbox + MCP):**

```bash
pnpm build:panel          # deja apps/deska-panel/dist listo
pnpm check:panel          # valida panel.json y drift de acciones contra shared
```

Luego en Deska: **Build a panel → Load a folder** → `apps/deska-panel/dist` (no cargar la raíz del repo porque incluye `node_modules`).

Otros comandos útiles:

```bash
pnpm build:web            # build + validación de PWA (manifest, íconos, sw.js, callback.html)
pnpm typecheck            # tsc --noEmit en todos los workspaces
pnpm test                 # Vitest (server + cloud)
pnpm build                # shared → server → cloud → panel → web
```

---

## Documentación

| Documento | Qué responde |
| --- | --- |
| [`docs/CONTRACT.md`](docs/CONTRACT.md) | Endpoints, eventos SSE, 6 acciones MCP, fees y reglas de evolución |
| [`docs/INSTALL_DESKA.md`](docs/INSTALL_DESKA.md) | Cómo instalar, validar y depurar el panel en Deska |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Modelo de amenazas, filtro anti-ban y cifrado de tokens |
| [`docs/CLOUD.md`](docs/CLOUD.md) | Setup de Supabase Auth, RLS, API cloud y OAuth por usuario |
| [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) | Guion de 2 minutos para la demo |
| [`supabase/README.md`](supabase/README.md) | Migraciones y pruebas de aislamiento multi-tenant |
| [`AGENTS.md`](AGENTS.md) | Reglas para agentes y protocolo de coordinación |

---

## Estado

**Funcionando**

- Contrato v1 en `packages/shared` (schemas, fees MLA/MLM/MLC, SSE, 6 acciones MCP).
- Panel de Deska y Web App / PWA con sala, tasación, comparación Mercado Libre vs. mano a mano, bandeja, anti-ban local y acciones MCP.
- API local (`/health`, `/api/state`, `/api/events`, `/api/questions/:id/reply`, `/api/dev/simulate-question`) con filtro anti-ban verificado.
- Validación de `panel.json` contra las reglas reales de Deska (`pnpm check:panel`).
- MVP cloud: Supabase Auth, RLS por tenant, OAuth ML por usuario y ruta `/cuenta`.

**En progreso**

- OAuth 2.0 + PKCE y refresh cada 6 h en el flujo completo.
- `POST /api/scan-room` con visión y `POST /api/items/:id/evaluate` con comparables en vivo.
- `POST /api/items/:id/publish`, `delist`, `link-ml` y webhooks `questions` / `orders_v2` con polling fallback.

---

## Licencia

MIT
