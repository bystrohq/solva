# Instalar el panel en Deska

Cómo cargar el panel de Solva en Deska y probar sus acciones. No hace falta saber
programar: copiá cada comando tal cual. Tiempo estimado: 10 minutos.

Si sólo querés ver el panel dentro de Deska, hacé las secciones **1**, **3** y **4**.

## 1. Requisitos y build

Necesitás:

- [Deska](https://deska.dev/download) de escritorio, versión 2.9.0 o más nueva.
- [Node.js](https://nodejs.org) 22 o más nuevo.
- La carpeta del proyecto `solva` en tu computadora.

Abrí una terminal dentro de la carpeta del proyecto (en Windows: clic derecho sobre la
carpeta → **Abrir en Terminal**) y corré, de a un comando:

```bash
corepack enable      # activa pnpm; una sola vez
pnpm install         # descarga dependencias; una sola vez
pnpm build:panel     # arma el panel en apps/deska-panel/dist
pnpm check:panel     # lo revisa con las reglas de Deska
```

Salió bien si los dos últimos terminan con líneas como estas:

```
[panel] dist listo para Deska: panel.json (19 KB), index.html (1 KB), 12 agent.actions, id "solva-room"
[check:panel] OK — id "solva-room" · sdk 8 · 12 acciones · permissions [agent, notify]
```

## 2. Los dos modos

Deska no permite que un mismo paquete tenga **acciones para agentes** y **acceso a la
red**. Por eso el panel se puede abrir de dos formas, y cada una sirve para algo distinto:

| | **A. Página en localhost** | **B. Load a folder** |
| --- | --- | --- |
| Qué abrís | `http://localhost:5173` | La carpeta `apps/deska-panel/dist` |
| Red y servidor | Sí (REST + eventos en vivo) | **No** |
| Acciones MCP para agentes | **No** (no se lee `panel.json`) | Sí, las 12 |
| Dónde viven los datos | En el servidor | En `deska.storage` |
| Sirve para | Mostrar el flujo completo con backend | Que un agente maneje el panel |

En **Ajustes → Datos** el panel tiene el interruptor **Simulación / Backend real**.
En el modo B no hay red, así que siempre trabaja en simulación y guarda todo en
`deska.storage`: no intenta hablar con el servidor ni con Mercado Libre.

Se pueden tener los dos abiertos a la vez, pero **no comparten datos**.

### Límites del panel en carpeta

- **No tiene red.** No habla con el servidor de Solva ni con Mercado Libre.
- **Sin un agente conectado es una simulación local:** no hay visión IA, ni publicación real, ni preguntas en vivo.
- **Publicar sólo marca el ítem como listo/simulado.** El agente completa la publicación real desde su lado.
- **Es la cabina del agente, no el producto completo.** El producto completo es la Web App/PWA. El único modo conectado dentro de Deska es **A page on localhost**, que no tiene acciones MCP.
- **Este paquete no puede agregar red en el futuro.** Una versión conectada sería otro panel, con otro id.

### Modo A: página en localhost

El puerto canónico del servidor es **`3456`** (`http://localhost:3456`). En dos terminales distintas, dejando las dos abiertas:

```bash
pnpm dev:server      # terminal 1: servidor en http://127.0.0.1:3456
pnpm dev:panel       # terminal 2: panel en http://localhost:5173
```

> [!NOTE]
> **Windows / Hyper-V:** si Windows reserva el puerto `3456` en un rango excluido (`EACCES` / `EADDRINUSE`), levantá el servidor en el puerto `3999` y apuntá el panel al mismo puerto:
>
> ```powershell
> $env:PORT=3999; pnpm dev:server                              # terminal 1
> $env:VITE_API_BASE="http://localhost:3999"; pnpm dev:panel   # terminal 2
> ```

1. En Deska: **Marketplace → Yours → My panels → Create a panel**.
2. En **A page on localhost** escribí `http://localhost:5173` y apretá Enter.
3. Arriba a la derecha tiene que decir **En vivo**. Si dice **Simulación**, abrí
   **Ajustes → Datos → Backend real**. Si te avisa que no hay servidor, revisá la terminal 1.

## 3. Modo B: cargar la carpeta

1. Corré `pnpm build:panel` (sección 1).
2. En Deska: **Marketplace → Yours → My panels → Create a panel**.
3. Elegí **Load a folder**.
4. Seleccioná la carpeta **`dist`**, que está en `solva` → `apps` → `deska-panel` → `dist`.
5. El panel se abre en la portada para subir una foto. El chip de arriba dice **Simulación** y
   hay un enlace **Ver la lista de 4 objetos sin foto** para recorrer los datos de ejemplo
   sin subir nada.

Sin un agente conectado, la carpeta es una **simulación local**: no hay visión ni
publicación real. Sirve para ver la UI y para que un agente llame las acciones MCP.

Si Deska muestra **What to fix**, copiá ese texto y buscalo en la sección 7.

> [!IMPORTANT]
> Elegí siempre `dist`. **Nunca** la carpeta `solva` ni `deska-panel`: tienen
> `node_modules` (miles de archivos) y Deska las rechaza.

Adentro de `dist` tiene que haber: `panel.json`, `index.html`, `icon.svg`,
`demo-room.svg` y la carpeta `assets`.

Cuando cambie el código, volvé a correr `pnpm build:panel`: Deska recarga el panel solo.

## 4. Probar las 12 acciones

En la página del panel cargado, Deska muestra **Try an action**. Elegí la acción, pegá el
input y ejecutala. Hacelo **en este orden** y partiendo de los datos de ejemplo.

| # | Acción | Input | Resultado esperado |
| --- | --- | --- | --- |
| 1 | `read_state` | `{}` | Un JSON con `roomName`, 4 `items`, 1 pregunta en `pendingQuestions`, `ml` y `photo` si hay una foto cargada. |
| 2 | `focus_item` | `{"itemId":"itm-bici"}` | `{"ok":true,"revision":"focus-itm-bici"}`. La bicicleta queda seleccionada. |
| 3 | `apply_evaluation` | `{"itemId":"itm-cafetera","listPrice":95000,"suggestedPrice":88000,"netPerUnit":68000,"totalFees":27000,"currency":"ARS"}` | `{"ok":true,"revision":"eval-88000-itm-cafetera"}`. La cafetera pasa a $ 88.000. |
| 4 | `set_negotiation_policy` | `{"floorPrice":200000,"targetPrice":300000}` | `{"ok":true,"revision":"policy-200000-300000"}`. |
| 5 | `push_question` | `{"itemId":"itm-sillon","questionId":"q-prueba","text":"¿Aceptás $250.000?"}` | `{"ok":true,"revision":"question-q-prueba"}`. Aparece en la **Bandeja**. |
| 6 | `stage_answer` | `{"questionId":"q-1","answer":"Te dejo mi número 11 5555 1234"}` | `{"ok":false,"error":"invalid"}`. La pregunta `q-1` queda **bloqueada**. |
| 7 | `stage_answer` | `{"questionId":"q-1","answer":"Sí, hacemos envíos a Córdoba."}` | `{"ok":true,"revision":"answer-draft-q-1"}`. Queda como borrador para que la apruebes. |
| 8 | `price_and_evaluate_item` | `{"itemId":"itm-sillon","price":320000}` | JSON con `netMl: 245200`, `netDirect: 294400`, `totalFeesMl: 73300` y `recommendation: "mano_a_mano"`. |
| 9 | `list_inventory_status` | `{}` | JSON con los 4 ítems, su `stage`, `netMl`, `netDirect` y `recommendation`. |
| 10 | `publish_listing` | `{"itemId":"itm-cafetera","price":90000}` | `{"ok":true,"revision":"publish-sim-itm-cafetera"}`. La cafetera queda publicada (simulación, sin `mlItemId` ni URL falsa). |
| 11 | `answer_buyer_question` | `{"questionId":"q-1","text":"Sí, hacemos envíos a Córdoba."}` | `{"ok":true,"revision":"answer-draft-q-1"}`. Deja borrador; no envía. |
| 12 | `delist_item` | `{"itemId":"itm-bici","reason":"pause"}` | `{"ok":true,"revision":"delist-pause-itm-bici"}`. La bicicleta queda pausada. |
| 13 | `scan_room` | `{"roomName":"Prueba","items":[{"name":"Mesa ratona","condition":"used","price":45000,"x":0.1,"y":0.5,"w":0.3,"h":0.2}]}` | `{"ok":true,"revision":"scan-1-…"}`. Reemplaza la sala con el objeto recibido. |

El campo opcional `photo` de `scan_room` **no se puede llenar con Try an action**: usa
`format: "deska-image"` y Deska lo completa desde una **task**. Ver la sección 5.

El paso 6 es el filtro anti-ban: Mercado Libre sanciona a quien saca la conversación del
sitio, así que el panel bloquea teléfonos, emails, links, WhatsApp y redes sociales. La
acción `answer_buyer_question` aplica exactamente el mismo filtro.

Las acciones que escriben sólo responden `ok` y `revision`, o `ok: false` con un `error`:

| `error` | Significa | Ejemplo |
| --- | --- | --- |
| `invalid` | El input está mal o tiene datos de contacto. | `floorPrice` mayor que `targetPrice`. |
| `not_found` | Ese ítem o pregunta no existe. | `{"itemId":"nada"}` |
| `conflict` | El estado actual no lo permite. | Repetir el paso 5 con el mismo `questionId`. |
| `failed` | No se pudo ejecutar. | Un error que no es culpa del input. |

**Con el panel cerrado también funciona.** Cerralo y volvé a correr `read_state`: Deska
abre una copia oculta del panel (`place: "connector"`), que lee los mismos datos
guardados, responde y se cierra sola. La copia oculta **espera a terminar de cargar
`deska.storage`** antes de responder: la primera llamada puede tardar un segundo, pero
nunca devuelve los datos de ejemplo.

**Para volver a los datos de ejemplo** (si no subiste una foto propia): **Ajustes →
Mercado Libre**, tocá **México** y después **Argentina**.

## 5. Verbos de producto

Las 6 acciones de producto ya están declaradas en `panel.json` (issue #3, mergeado con el
contrato v1). Son aditivas: no reemplazan a las otras seis.

| Acción | Qué hace |
| --- | --- |
| `scan_room` | Recibe la foto real y los objetos detectados en ella, con sus cajas, y los carga como borradores. Reemplaza la sala y limpia las preguntas anteriores. |
| `price_and_evaluate_item` | Calcula neto ML y mano a mano con la tabla del contrato. No cambia el estado. |
| `publish_listing` | Publica en modo real o simula en modo carpeta. No publica ítems vendidos ni dados de baja. |
| `list_inventory_status` | Devuelve etapa, precio, netos y recomendación por ítem. |
| `answer_buyer_question` | Deja un borrador con anti-ban. Con `"autoSend": true` sólo envía si el **Piloto automático** está prendido. |
| `delist_item` | `pause` pausa, `sold` y `sold_elsewhere` marcan vendido, `error` marca error. |

### La foto en las dos direcciones (`deska-file` y `deska-image`)

El panel no corre visión: no tiene red. La detección la hace el agente, que sí puede ver la
imagen. Hay dos caminos y conviene probar los dos:

**A. La persona sube la foto en el panel → el agente la ve.** Al subir o capturar una foto,
el panel guarda el original en `deska.files` y recuerda su id. `read_state` devuelve ese id
en `photo` con `format: "deska-file"`, y Deska le entrega la imagen al agente como parte de
la respuesta. El agente corre visión y devuelve los objetos con `scan_room`.

1. Modo B: subí una foto real en el panel (arrastrar o selector de archivo).
2. En una task, pedile al agente:

   > Llamá `read_state` del panel `solva-room`, mirá la foto que devuelve `photo`, detectá
   > los objetos y cargalos con `scan_room` usando sus cajas.

3. Resultado esperado: el agente ve la foto y `scan_room` devuelve
   `{"ok":true,"revision":"scan-1-…"}` con los ítems dibujados sobre la foto.

**B. El agente ya tiene la foto → la entrega al panel.** `scan_room` acepta `photo` con
`"format": "deska-image"`: el agente pasa el path de una foto dentro de su task folder
(PNG, JPEG o WebP hasta 10 MB) y Deska la entrega al panel como Blob. **Try an action no
puede llenar este campo**: hay que probarlo desde una task.

1. En Deska, abrí una task y agregá una foto del objeto al proyecto (arrastrala al chat o
   al file tree del task).
2. Pedile al agente:

   > Llamá `panel_action` sobre `solva-room` con `scan_room` y este input, pasando la foto
   > como path dentro de tu task folder:
   >
   > `{"roomName":"Publicación","photo":"./foto.jpg","items":[{"name":"Mesa ratona","condition":"used","price":45000,"x":0.1,"y":0.5,"w":0.3,"h":0.2}]}`

3. Resultado esperado: `{"ok":true,"revision":"scan-1-…"}`. El panel muestra la foto con
   la caja del ítem, no la ilustración de ejemplo.
4. Cerrá y reabrí el panel: la foto tiene que seguir ahí (el panel la guarda como data URL
   JPEG en `deska.storage`, no como `blob:`).
5. Si la imagen no se puede leer, `scan_room` igual responde `ok` y carga los ítems sin
   foto: la foto nunca bloquea la acción.

La detección sigue siendo parte del producto: la hace el agente (multimodal) o el servidor
en modo localhost. El panel muestra y edita. En una carpeta **sin agente conectado**, el
panel es una **simulación local** de la UI y las acciones MCP.

Las 12 las atiende el mismo puente (`runAgentAction`, en
`apps/deska-panel/src/lib/actions.ts`). `panel.json` no se edita a mano en el bloque
`agent`: lo genera `sync:actions` desde `packages/shared`; `check:actions` avisa si quedó
desactualizado. Después de cualquier cambio en shared:

```bash
pnpm --filter @solva/panel sync:actions
pnpm build:panel
pnpm check:panel
```

## 6. Que lo use otro agente

Con el panel cargado como carpeta (modo B), abrí una task en Deska. El agente usa
`panels_connected` para ver los paneles y `panel_action` con el panel `solva-room`
para llamar una acción. Si el panel está **instalado** (no sólo cargado) y permitiste su
MCP, las acciones aparecen como herramientas propias: `solva_room__read_state`,
`solva_room__stage_answer`, etc.

Prompt de ejemplo:

> Usá `panels_connected` para encontrar el panel `solva-room`. Con `panel_action`
> llamá `read_state` y decime cuántos ítems hay y qué preguntas están sin responder.
> Para la primera, prepará una respuesta con `stage_answer`, sin teléfonos, emails, links
> ni redes sociales. No la envíes: la apruebo yo.

## 7. Problemas comunes

| Qué ves | Por qué pasa | Qué hacer |
| --- | --- | --- |
| `Unknown field …` | `panel.json` tiene un campo que Deska no conoce. Rechaza el paquete entero. | Quitar el campo. Tampoco se permiten comentarios en el JSON. |
| `A package with agent cannot also declare network` | Alguien agregó `network` al manifiesto. | Quitarlo. La regla es permanente para ese `id`. |
| `Unknown permission notifications` | El permiso se llama distinto. | Usar `notify`. |
| `This package needs a newer Deska` | Tu Deska es vieja para `sdk: 8`. | Actualizar Deska. |
| El panel abre en blanco / assets con error 404 | El build usa rutas absolutas. | `base: './'` en `vite.config.ts` y `pnpm build:panel`. |
| `deska is not defined` | El SDK se cargó tarde o como módulo. | En `index.html`, `<script src="/__deska/sdk.js">` clásico, en el `<head>`. |
| `Failed to fetch` en modo carpeta | El paquete no tiene red. | Es lo esperado. Para usar el servidor, modo A. |
| La carpeta es demasiado grande | Elegiste la carpeta equivocada. | Elegir `apps/deska-panel/dist`. |
| Las acciones no aparecen | Estás en modo A, o `dist` no tiene `panel.json`. | Usar modo B y correr `pnpm build:panel`. |
| `panel_busy` | Deska ya tiene el máximo de 2 paneles ocultos corriendo. | Esperar un minuto o cerrar paneles y reintentar. |
| Desaparecieron los datos | El panel guarda en `deska.storage`, que es propio de cada paquete cargado. El modo A guarda aparte. | Verificar que abriste la misma carpeta y el mismo modo. |
| Con el panel cerrado, la primera llamada tarda un segundo | La copia oculta espera a cargar lo guardado antes de responder. | Es intencional: así nunca lee datos de ejemplo. Esperar la respuesta. |
| `pnpm` no se reconoce como comando | Falta activar pnpm. | `corepack enable` y abrir una terminal nueva. |

## 8. Checklist antes de la demo

- [ ] `pnpm typecheck && pnpm test` sin errores.
- [ ] `pnpm build:panel && pnpm check:panel` sin errores.
- [ ] Modo B: **Load a folder** sobre `dist` abre el panel con datos.
- [ ] Las 12 acciones de la sección 4 probadas, con el panel abierto.
- [ ] `scan_room` con `photo` probado desde una task (sección 5): la foto queda y sobrevive a recargar.
- [ ] `read_state` devuelve `photo` (`deska-file`) cuando hay foto cargada y el agente la ve.
- [ ] `read_state` probado también con el panel cerrado.
- [ ] Anti-ban: la respuesta con teléfono devuelve `invalid` y la pregunta queda bloqueada.
- [ ] Sin secretos en el paquete. En PowerShell, este comando no debe imprimir nada:

  ```powershell
  Select-String -Path apps\deska-panel\dist\assets\* -Pattern "ML_CLIENT_SECRET|APP_USR-|refresh_token"
  ```

- [ ] Modo A: servidor arriba, el panel dice **En vivo** y una pregunta simulada aparece
      en la Bandeja.
