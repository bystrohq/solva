---
name: deska-panel
description: Construye y depura paneles de Deska (panel.json + SDK + acciones MCP) para apps web empaquetadas como carpeta. Úsala antes de tocar apps/deska-panel/**, panel.json, el SDK /__deska/sdk.js, o cuando un panel no carga, no responde acciones o Deska rechaza el paquete. Incluye la regla agent XOR network y el flujo Load a folder.
---

# Paneles de Deska

Documentación verificada contra `deska.dev/docs` (desktop 2.9.0, SDK 8). Si algo acá
contradice a Deska, gana Deska: corregí esta skill en el mismo PR.

## 0. Cuándo usarla

- Antes de agregar o cambiar una acción en `panel.json`.
- Cuando el panel abre en blanco, dice “needs a newer Deska” o Deska rechaza el paquete.
- Cuando una acción MCP no responde o responde `permission_denied`.
- Cuando hay que decidir entre *Load a folder* y *A page on localhost*.

## 1. Las tres reglas que rompen todo

1. **`agent` y `network` son excluyentes, para siempre.** Un paquete con la permission
   `agent` no puede declarar `network`, `embeds`, `signedInEmbeds`, `account` ni
   `open-url`. La regla vale para todas las versiones futuras de ese `id`: una vez que
   una versión funcionó con agentes, ninguna posterior puede declarar esos campos. Para
   alcanzar un host propio hay que publicar bajo **otro `id`**.
2. **`network` no acepta lo que uno quiere poner.** Sólo nombres de host https:
   `api.ejemplo.com`. Sin scheme, sin puerto, sin path, sin wildcard, sin IP. Exactos:
   `ejemplo.com` no cubre `api.ejemplo.com`. `localhost` no tiene punto → no se puede
   declarar nunca.
3. **Un campo desconocido rechaza el paquete entero.** Sin comentarios en el JSON, sin
   `"_comment"`, sin `permission` en singular. Y la permission es `notify`, **no**
   `notifications`.

Consecuencia para VendeTodo: el panel declara `["agent","notify"]` y **cero** `network`.
La página en localhost sí tiene red (Deska no le aplica el CSP); la carpeta cargada, no.

## 2. Manifest mínimo y válido

```json
{
  "schema": 1,
  "id": "vendetodo-room",
  "name": "VendeTodo",
  "version": "0.1.0",
  "description": "Una línea, máximo 140 caracteres.",
  "author": "Bystro Labs",
  "icon": "icon.svg",
  "color": "#ffe14d",
  "category": "productivity",
  "permissions": ["agent", "notify"],
  "sdk": 8,
  "contributes": {
    "panel": { "entry": "index.html", "scope": "workspace", "size": { "width": 880, "height": 660 } }
  },
  "agent": { "summary": "…", "actions": [ … ] }
}
```

| Campo | Regla |
| --- | --- |
| `schema` | `1`. Otro número → “This package needs a newer Deska”. |
| `id` | 3..40, minúsculas/números/guiones, empieza y termina alfanumérico. Reservados: `con`, `prn`, `aux`, `nul`, `com0-9`, `lpt0-9`, `constructor`; y al publicar: `dev-*`, `deska-*`, `deska`, `dex`, `terminal`, `browser`, `editor`, `sdk`, `api`, `admin`, `extras`, `library`, `community`, `settings`. |
| `name` | ≤ 40. Al publicar, no puede contener “Dex” ni palabras que empiecen con “Deska”. |
| `version` | Semver `x.y.z` (prerelease con `-`). Sin build metadata. |
| `description` | ≤ 140, una línea. |
| `author` | ≤ 40. |
| `permissions` | `notify`, `open-url`, `clipboard-write`, `account`, `agent`, `rooms`, `sync`. |
| `sdk` | `1` base · `2` embeds · `3` keepAlive · `4` account/agent · `5` Extras sizes · `6` files · `8` `agent.summary`. |
| `contributes.panel.entry` | Un `.html` del paquete. `scope`: `workspace` (default) o `global`. `size`: 120..4000. |
| `icon` | `.svg`, `.png` o `.webp` dentro del paquete. |

Límites del paquete: 1 GB zipeado, 2 GB descomprimido, 10.000 archivos, 20 MB de
html/js/css/json/svg. Tipos permitidos: `html js mjs css json svg png jpg jpeg webp gif
woff2 md txt mp3 ogg wav m4a mp4 webm`. `wasm` y `ttf` no.

## 3. Cargar el panel

```bash
pnpm build:panel     # tsc + vite build + copia panel.json e icon.svg a dist/
pnpm check:panel     # valida el manifest con las reglas de Deska + drift de acciones
```

Deska → **Marketplace → Yours → My panels → Create a panel → Load a folder** →
`apps/deska-panel/dist`.

- Cargá `dist/`, **nunca** la raíz del proyecto: `node_modules` supera los 5000 archivos
  y Deska rechaza la carpeta.
- `base: './'` en `vite.config.ts` es obligatorio: sin eso, los assets dan 404.
- Cada guardado recarga el panel (watch). `init.panel.dev === true` y el `id` es
  `dev-<12 hex>`.
- Un panel cargado tiene las mismas reglas de sandbox que uno instalado.

Desarrollo con hot reload: **A page on localhost** → `http://localhost:5173`. Esa página
corre **sin** el CSP del panel (puede hacer fetch a cualquier host), pero **no tiene
`panel.json` ni acciones MCP**. Probá siempre el build como carpeta antes de publicar.

## 4. SDK

```html
<script src="/__deska/sdk.js"></script>   <!-- clásico, en el head, antes del módulo -->
```

- El SDK lo sirve Deska; no es un archivo del paquete. Fuera de Deska `ready()` nunca
  resuelve (nuestro `src/deska.ts` usa un stub para desarrollo).
- Un `<script type="module">` corre después de los clásicos: puede usar `deska` directo.

```js
const init = await deska.ready()
// { panel:{id,name,version,dev}, place:'panel'|'extras'|'connector', theme:{mode,tokens},
//   visibility:{visible,idle}, permissions:[], declined:[], locale, frames:{panel,extras},
//   agent:{tasks:0|1} }
```

| API | Para qué | Límite |
| --- | --- | --- |
| `deska.storage.get/set/remove/keys` | Estado persistente del paquete | 50 MB; 64 KB por valor con `sdk < 7` |
| `deska.files.put/get/list/remove/save` | Imágenes y archivos | 32 MB c/u; 256 MB / 2000 por paquete |
| `deska.setTitle(text)` | Subtítulo en el canvas | 60 chars, 4/s |
| `deska.notify({title,body})` | Aviso en la campana | permission `notify`; 1 cada 10 s |
| `deska.openUrl(url)` | Abrir link en el navegador | `open-url`; https; foco; 1/s |
| `deska.clipboard.write(text)` | Copiar | `clipboard-write`; foco; 64 KB |
| `deska.send(data)` | Mensaje a los otros frames del paquete | JSON ≤ 64 KB |
| `deska.on(event, fn)` | Suscribirse | devuelve `unsubscribe` |

Eventos: `theme`, `visibility`, `frames`, `message`, `storage`, `sync`, `account`,
`agent.action`, `agent.connected`, `extras.control`.

`deska.visible === false` = dejó de verse (otro proyecto, zoom lejano, worktree oculto):
pará timers y polling. El panel se recarga en cualquier momento (dock, split, update,
restart): reconstruí siempre desde `ready()` + storage, nunca desde memoria.

## 5. Responder acciones MCP

```js
// Escuchar ANTES de ready(): Deska puede haber arrancado la página para una llamada
// que ya está esperando (place: 'connector').
deska.on('agent.action', async ({ callId, action, input }) => {
  try {
    const result = action === 'read_state' ? readState(input) : doWrite(action, input)
    await deska.agent.respond(callId, result)
  } catch (error) {
    await deska.agent.respond(callId, { ok: false, error: 'failed' })
  }
})

const init = await deska.ready()
```

| | `read` | `write` |
| --- | --- | --- |
| Respuesta | lo que declare `output` | exactamente `{ ok, revision?, error? }` |
| `revision` | — | 1..64 de `[A-Za-z0-9._-]`, opcional |
| `error` | — | `invalid` \| `conflict` \| `not_found` \| `failed` |
| Qué ve el agente | el JSON, marcado como contenido de terceros | sólo ok/error |

- Deska valida `input` **antes** de entregarlo y valida la respuesta contra `output`.
- 30 segundos por llamada. Sólo la copia que recibió la llamada puede responder.
- Un `read` pausa el turno del agente para aprobaciones: es intencional.
- Sin panel abierto, Deska arranca una copia oculta (`place: 'connector'`, 15 s para
  `ready`, se cierra a los 60 s sin acciones, máximo 2 ocultas).
- El agente ve las acciones como `<package>__<action>` (`vendetodo_room__read_state`), o
  vía `panels_connected` + `panel_action` cuando el paquete es una carpeta cargada.

## 6. Schemas que Deska acepta

Subconjunto propio de JSON Schema. El validador de VendeTodo (`pnpm check:panel`) lo
chequea; esto es la referencia rápida:

- Raíz de `input` y `output`: `object`.
- `string` → `maxLength` obligatorio (1..4000). `enum` opcional (1..50 valores de
  `[A-Za-z0-9 ._-]`, ≤ 64 chars).
- `array` → `maxItems` obligatorio (1..100) + `items`.
- `number`/`integer` → `minimum`/`maximum` opcionales.
- `object` → hasta 32 `properties`, nombres `[A-Za-z][A-Za-z0-9_]{0,39}`,
  `additionalProperties` omitido o `false`.
- Profundidad máxima **4** (raíz = 1; cada propiedad o ítem de array suma 1). Un array
  de objetos con propiedades ya está en el límite: no metas otro objeto adentro.
- Nada de `$ref`, `oneOf`, `pattern`, `minLength` ni listas de tipos.
- Acción: `name` `^[a-z][a-z0-9_]{0,39}$`, `description` 1..300 sin saltos, `kind`
  `read|write`, `output` sólo en `read`. Máximo 16 acciones.

## 7. Fallas y causa

| Síntoma | Causa | Fix |
| --- | --- | --- |
| “Unknown field …” | Campo de más en `panel.json` | Sólo los campos del punto 2. |
| “A package with `agent` cannot also declare `network`” | Se agregó red | Quitar `network` (o cambiar de `id`). |
| “Unknown permission `notifications`” | Nombre viejo | `notify`. |
| “This package needs a newer Deska” | `sdk` alto | Actualizar Deska o bajar `sdk`. |
| Panel en blanco | `base` absoluto | `base: './'` + rebuild. |
| `deska is not defined` | SDK como módulo o después | Script clásico en el `<head>`. |
| `ready()` no resuelve | Abierto fuera de Deska | Abrir desde Deska; en dev usar el stub. |
| `Failed to fetch` | Sandbox: host no declarado, http, o sin `Access-Control-Allow-Origin: *` | Es esperado en modo carpeta; usar localhost o MCP. |
| `permission_denied` | Permission no declarada o rechazada al instalar | Revisar `panel.json` y `init.declined`. |
| La acción no aparece | `output` en un `write`, o nombre inválido, o `panel.json` no está al lado de `index.html` | `pnpm check:panel`; rebuild. |
| `panel_busy` | 2 páginas ocultas ya corriendo | Cerrar paneles / reintentar. |
| Estado perdido al mover el panel | Se recargó la página | Guardar en `deska.storage`. |

## 8. Checklist

- [ ] `pnpm check:panel` en verde.
- [ ] `dist/` contiene `panel.json`, `icon.svg`, `index.html`, `assets/`.
- [ ] Load a folder anda y el panel dibuja con datos.
- [ ] Las 6 acciones responden con `Try an action`, abierto y cerrado.
- [ ] `stage_answer` con teléfono devuelve `{ ok:false, error:"invalid" }`.
- [ ] Sin `network`, sin `notifications`, sin secretos en el bundle.

## 9. Referencias

- Manifest: https://deska.dev/docs/panel-manifest
- SDK: https://deska.dev/docs/panel-sdk
- MCP: https://deska.dev/docs/panel-mcp
- Sandbox: https://deska.dev/docs/panel-sandbox
- Testing: https://deska.dev/docs/panel-debugging
- Ejemplos: https://github.com/0xPasho/deska-panels-examples
