# Solva

Marketplace de consignación asistida por agentes. La persona escanea una habitación, el agente identifica los objetos, los tasa con costos reales de Mercado Libre, responde preguntas de compradores y publica. Corre dentro de **Deska** como panel + MCP.

Entrega: **sábado 12 de diciembre** (Deskathon). Todo lo que no acerque a esa demo, no se hace.

## Lo que no se negocia

- **pnpm, siempre.** Nada de `npm` ni `yarn`. Workspaces: `pnpm-workspace.yaml`.
- **El contrato está congelado.** `packages/shared/**` y `docs/CONTRACT.md` son la verdad. Cambios sólo aditivos y con label `contract-change`.
- **Deska: `agent` XOR `network`.** Un paquete que declara `agent` no puede declarar `network`, `embeds`, `account` ni `open-url` — ni en esa versión ni en ninguna futura con el mismo `id`. Consecuencia práctica: el panel cargado como carpeta **no tiene red**; sólo la página en `localhost` la tiene (Deska no le aplica el CSP). Está explicado en `docs/INSTALL_DESKA.md`.
- **Nunca sacar la conversación de Mercado Libre.** Teléfonos, WhatsApp, emails, URLs y redes se bloquean antes de enviar (`detectContactLeaks`), en el servidor y en el panel.
- **Cero secretos en el panel.** El panel es público y su storage es JSON plano. Tokens sólo en el servidor, cifrados con AES-256-GCM.
- **No romper el otro lado.** Cada orquestador toca sólo sus archivos (abajo). Si necesitás algo del otro, va por issue `agent-sync`.

## Terminología

| Término | Significado |
| --- | --- |
| `room` | Habitación escaneada. Agrupa ítems. |
| `item` | Objeto a vender. Ciclo: `draft → evaluated → published → sold`. |
| `evaluation` | Tasación: precio sugerido, rango, comparables y desglose de costos. |
| `net` | Lo que queda después de comisión, cuotas, envío e impuestos. |
| `question` | Pregunta de comprador de ML. Se responde sólo con aprobación. |
| `policy` | Piso, objetivo, descuento máximo y tono de negociación. |
| `snapshot` | `PanelSnapshot`: todo lo que el panel necesita para dibujar (`GET /api/state`). |
| `action` | Acción MCP que un agente llama sobre el panel (`read_state`, `apply_evaluation`, …). |

## Estructura

```
packages/shared/     contrato v1: zod, fees, eventos SSE, acciones Deska, snapshot demo
apps/server/         Hono + SQLite + OAuth ML + tasación + SSE
apps/deska-panel/    React 19 + Vite + Tailwind 4 + SDK de Deska (panel.json)
apps/web/            Web App + PWA instalable (app-solva.vercel.app)
apps/marketing/      Landing pública (getsolva.vercel.app)
docs/                CONTRACT, INSTALL_DESKA, SECURITY, DEMO_SCRIPT
.agents/skills/      deska-panel · mercadolibre-api · agent-sync · design-system
scripts/             validate-panel.mjs (reglas reales de Deska)
```

## Fronteras de archivos

Nadie edita lo del otro. Un PR que cruza la frontera se rechaza sin revisar.

| Orquestador 1 (panel) | Orquestador 2 (servidor) | Neutral (sólo con issue) |
| --- | --- | --- |
| `apps/deska-panel/**` | `apps/server/**` | `AGENTS.md` |
| `docs/INSTALL_DESKA.md` | `packages/shared/**` | `README.md` |
| `docs/DEMO_SCRIPT.md` | `docs/SECURITY.md` | `docs/CONTRACT.md` |
| | `docs/CONTRACT.md` (aditivo) | `.github/**` |

`apps/deska-panel/panel.json` es de Orq 1, pero su bloque `agent.actions` **espeja** `packages/shared/src/deska-actions.ts` (Orq 2). Si Orq 2 toca una acción: issue `contract-change` → PR → Orq 1 sincroniza `panel.json`. `pnpm check:panel` falla si hay drift.

## Coordinación: Opción 1 (GitHub Agent Bus)

Los dos orquestadores corren en paralelo, en la misma máquina o no, y se hablan **sólo** por GitHub. Sin archivos compartidos de estado: un `handoff.md` es un conflicto de merge esperando a pasar.

Labels: `agent-sync` (normal), `contract-change` (toca contrato), `blocker` (frena al otro o necesita humano).

### Issues fijos de estado

Cada orquestador mantiene **un** issue abierto, creado una vez:

```bash
gh issue create --label agent-sync --title "[Orq 1] Estado del panel" --body "Bitácora. Comentarios = avances."
gh issue create --label agent-sync --title "[Orq 2] Estado del servidor" --body "Bitácora. Comentarios = avances."
```

Cada hito, comentario con este formato (corto, sin novela):

```bash
gh issue comment <N> --body "Estado: <verde/amarillo/rojo>
Hecho: <1-3 bullets>
Siguiente: <1-3 bullets>
Bloqueos: <ninguno | issue #N>
Archivos: <rutas tocadas>"
```

### Antes de empezar y al terminar

```bash
gh issue list --label agent-sync --state open          # leer el estado del otro
gh issue list --label blocker --state open             # ver si hay algo que me frena
gh pr list --state open                                # ver qué está en vuelo
```

### Bloqueos y cambios de contrato

```bash
# Bloqueo: nuevo issue, corto, con lo que necesitás y para cuándo
gh issue create --label blocker --title "Bloqueo: <qué>" --body "<contexto, qué probaste, qué necesitás>"

# Cambio de contrato: propuesta primero, código después
gh issue create --label contract-change --title "Cambio: <campo/endpoint>" --body "<por qué, forma nueva, compatibilidad>"
```

Regla: **el contrato se cambia por adición** (campo opcional nuevo). Renombrar o borrar es v2 y necesita OK del otro orquestador en el issue.

### Ramas y PRs

```bash
# Orq 1                      # Orq 2
feat/panel-<slug>            feat/server-<slug>
fix/panel-<slug>             fix/server-<slug>
```

```bash
git switch main && git pull --ff-only origin main
git switch -c feat/panel-scan-upload
# ... trabajo ...
pnpm typecheck && pnpm test && pnpm build:panel && pnpm check:panel
git add -A && git commit -m "feat(panel): muestra el desglose de costos"
git push -u origin feat/panel-scan-upload
gh pr create --base main --title "feat(panel): desglose de costos" --body "Qué, por qué, cómo lo probé."
gh pr merge --squash --delete-branch
```

- Un PR = un entregable. Nada de PRs de 30 archivos.
- Nunca push directo a `main` (salvo el bootstrap inicial, ya hecho).
- Antes de mergear: `git pull --rebase origin main` si el otro ya mergeó.
- Si el PR toca `packages/shared` o `docs/CONTRACT.md`: label `contract-change` y aviso en el issue.

## Comandos

```bash
pnpm install                 # una vez
pnpm dev:server              # API en http://127.0.0.1:3456 (SSE incluido)
pnpm dev:panel               # Vite en http://localhost:5173 (para "A page on localhost")
pnpm build:panel             # build + copia panel.json/icon.svg a dist/
pnpm check:panel             # valida panel.json con las reglas reales de Deska
pnpm typecheck               # shared + todos los workspaces
pnpm test                    # vitest del servidor
pnpm build                   # shared + server + panel
```

Antes de cada push: `pnpm typecheck && pnpm test`. Si tocaste el panel: además `pnpm build:panel && pnpm check:panel`.

## Convenciones

- TypeScript estricto. `any` es el enemigo; en el borde se valida con zod, no con casts.
- **UI en español, código en inglés.** Nombres de archivos, variables y comentarios: inglés. Textos que ve la persona: español.
- Dinero: `number` en la moneda del sitio (`ARS`/`MXN`/`CLP`). Nunca strings con símbolo dentro del contrato; se formatea en la UI.
- Fechas: ISO 8601 UTC (`new Date().toISOString()`).
- Errores HTTP: `{ error: { code, message, details? } }`. `code` es estable; `message` es para humanos.
- Comentarios: sólo para restricciones que el código no puede mostrar (la trampa de Deska, el anti-ban, por qué un 403 de ML). Nada de narrar lo obvio.
- Nada de datos mock en caminos de producción. `createDemoSnapshot()` es demo y está marcado como tal.

## Skills

| Skill | Cuándo cargarla |
| --- | --- |
| `.agents/skills/deska-panel/SKILL.md` | Antes de tocar `apps/deska-panel/**`, `panel.json` o cualquier cosa de Deska. |
| `.agents/skills/mercadolibre-api/SKILL.md` | Antes de tocar OAuth, publicación, preguntas, webhooks o tasación con ML. |
| `.agents/skills/agent-sync/SKILL.md` | Al empezar la sesión, antes de un PR y cuando hay un bloqueo. |

## Qué NO hacer

- No agregar `network` a `panel.json` (rompe `agent` para siempre en ese `id`).
- No commitear `.env`, `*.db`, `dist/` ni `.deska-local/`.
- No llamar a la API de ML desde el panel ni exponer tokens al cliente.
- No enviar una respuesta a ML sin pasar por el filtro anti-ban.
- No crear un tercer orquestador, ni un archivo de estado compartido, ni tocar archivos del otro lado "porque era una línea".
