# Instalar el panel en Deska

Runbook para dejar el panel de VendeTodo corriendo en Deska, en los dos modos que
soporta el proyecto. Tiempo estimado: 10 minutos.

## 0. Requisitos

- [Deska](https://deska.dev/download) instalado (desktop, gratis). También sirve `app.deska.dev`.
- Node ≥ 22 y pnpm ≥ 10.
- Repo clonado y `pnpm install` hecho.
- `apps/deska-panel/dist/` generado (`pnpm build:panel`).

## 1. Elegir el modo

| | **A. Demo en vivo** | **B. Panel instalado** |
| --- | --- | --- |
| Cómo se abre | *A page on localhost* → `http://localhost:5173` | *Load a folder* → `apps/deska-panel/dist` |
| Red | Sí (Deska no aplica CSP a localhost) | No (sandbox de paquete) |
| Datos | `GET /api/state` + SSE | `deska.storage` + acciones MCP |
| Acciones MCP | No (no hay `panel.json`) | Sí, las 6 |
| Sirve para | Mostrar el flujo completo con server | Mostrar que es un panel real de Deska |

La demo del sábado usa **A** para el flujo y **B** para probar el MCP. Se pueden tener los dos abiertos a la vez.

## 2. Modo A — página en localhost

```bash
pnpm dev:server     # terminal 1 → API en http://127.0.0.1:3456
pnpm dev:panel      # terminal 2 → Vite en http://localhost:5173
```

1. Abrí Deska.
2. **Marketplace** (o el ícono de la tienda) → **Yours** → **My panels** → **Create a panel**.
3. En *Build a panel*, sección **A page on localhost**, escribí `http://localhost:5173` y Enter.
4. El panel abre en el canvas. El chip del header debe decir **Local · REST + SSE**.
5. Si dice **Deska · sin red**, el server no está arriba o el puerto no es 3456.

Verificación rápida:

```bash
curl http://127.0.0.1:3456/health
curl -N http://127.0.0.1:3456/api/events   # se queda escuchando; Ctrl+C para cortar
```

## 3. Modo B — carpeta cargada (sandbox + MCP)

```bash
pnpm build:panel     # shared → tsc → vite build → copia panel.json + icon.svg a dist/
pnpm check:panel     # valida panel.json con las reglas reales de Deska
```

`dist/` debe contener:

```
dist/
├── panel.json         # obligatorio, en la raíz del paquete
├── icon.svg
├── index.html
└── assets/…
```

1. Deska → **Marketplace** → **Yours** → **My panels** → **Create a panel**.
2. **Load a folder** → elegí `C:\Users\Leo\Documents\bystro\projects\vendetodo\apps\deska-panel\dist`.
3. Deska valida el `panel.json` y lista problemas en *What to fix* si hay.
4. El panel abre con el chip **Deska · sin red**. Muestra el snapshot sembrado en
   `deska.storage` (sala con ítems, tasación y una pregunta).

> [!IMPORTANT]
> Cargá **`dist/`**, no la raíz del app. Deska rechaza carpetas de 5000+ archivos y la raíz tiene `node_modules`.

### Verificar las 6 acciones MCP

En la página del panel cargado, Deska muestra **Try an action**. Probá en este orden:

| Acción | Input | Resultado esperado |
| --- | --- | --- |
| `read_state` | `{}` | JSON con `roomId`, `items[]`, `pendingQuestions[]`, `ml{}`. |
| `focus_item` | `{"itemId":"itm-bici"}` | `{ ok: true, revision: "focus-itm-bici" }` y el ítem queda seleccionado. |
| `apply_evaluation` | `{"itemId":"itm-cafetera","listPrice":95000,"suggestedPrice":88000,"netPerUnit":68000,"totalFees":27000,"currency":"ARS"}` | `{ ok: true }` + precio y neto actualizados. |
| `set_negotiation_policy` | `{"floorPrice":200000,"targetPrice":300000,"autoReply":true}` | `{ ok: true }`. Con `floorPrice > targetPrice` → `{ ok: false, error: "invalid" }`. |
| `push_question` | `{"itemId":"itm-sillon","text":"¿Aceptás $250.000?"}` | `{ ok: true }` + pregunta en la bandeja. |
| `stage_answer` | `{"questionId":"q-1","answer":"Te dejo mi número 11 5555 1234"}` | `{ ok: false, error: "invalid" }` + pregunta marcada `blocked`. |

Repetí `stage_answer` con una respuesta limpia (`"Sí, hacemos envíos a Córdoba."`) → `{ ok: true }`.

**Si el panel está cerrado**, Deska arranca una copia oculta (`place: "connector"`) y la acción igual responde. Eso es parte del contrato: la lógica de acciones es una función pura sobre el snapshot.

### Probar desde un agente

Abrí una task en Deska y pedile:

> Usá `panels_connected` para ver los paneles disponibles, después llamá `vendetodo_room__read_state` y decime cuántos ítems hay y cuántas preguntas pendientes.

Un panel cargado como carpeta no tiene tools propias: el agente usa `panels_connected` + `panel_action` con `panel: "vendetodo-room"`. Una vez instalado y con el MCP permitido, aparecen `vendetodo_room__<accion>`.

## 4. Anatomía de `panel.json`

```json
{
  "schema": 1,
  "id": "vendetodo-room",
  "sdk": 8,
  "permissions": ["agent", "notify"],
  "contributes": { "panel": { "entry": "index.html", "scope": "workspace", "size": { "width": 880, "height": 660 } } },
  "agent": { "summary": "…", "actions": [ … ] }
}
```

| Campo | Regla real de Deska |
| --- | --- |
| `permissions` | `notify`, `open-url`, `clipboard-write`, `account`, `agent`, `rooms`, `sync`. **No existe `notifications`.** |
| `network` | Hosts https, sin scheme/puerto/path. **Ilegal junto a `agent`.** |
| `sdk` | `8` para `agent.summary`. Con menos, Deska rechaza el campo. |
| `agent.actions` | 1..16. `write` no lleva `output`; `read` sí. |
| Campos extra | Deska rechaza el paquete entero. Sin comentarios en el JSON. |

## 5. Fallas típicas

| Síntoma | Causa | Fix |
| --- | --- | --- |
| “A package with `agent` cannot also declare `network`” | Se agregó `network` al manifest | Quitarlo. La regla es permanente para ese `id`. |
| “Unknown permission `notifications`” | Nombre viejo | Usar `notify`. |
| “This package needs a newer Deska” | `sdk: 8` en un Deska viejo | Actualizar Deska (≥ 2.9.0). |
| El panel abre en blanco | `dist/index.html` apunta a assets absolutos | `base: './'` en `vite.config.ts` y rebuild. |
| `deska is not defined` | El SDK se cargó como módulo o después del código | `<script src="/__deska/sdk.js">` clásico, en el `<head>`, antes del módulo. |
| `Failed to fetch` en modo carpeta | El sandbox no permite `localhost` | Es esperado: usar modo localhost o acciones MCP. |
| “The folder is refused as too big” | Se cargó la raíz con `node_modules` | Cargar `dist/`. |
| Las acciones no aparecen | Se cargó un build sin `panel.json` al lado | `pnpm build:panel` (el script lo copia). |
| El panel dice “Sin host” | Se abrió el `index.html` con doble click | Abrirlo desde Deska. |

## 6. Checklist antes de la demo

- [ ] `pnpm typecheck && pnpm test` en verde.
- [ ] `pnpm build:panel && pnpm check:panel` en verde.
- [ ] Server arriba y `/health` responde `contract: "1.0.0"`.
- [ ] Panel en modo A con datos y SSE andando (chip azul).
- [ ] Panel en modo B cargado, 6 acciones probadas al menos una vez.
- [ ] Pregunta simulada: `POST /api/dev/simulate-question` aparece en el panel.
- [ ] Respuesta con teléfono bloqueada en vivo (es el momento “wow” de seguridad).
