# Contrato Solva v1

**Versión:** 1.0.0 · **Estado:** congelado (sólo cambios aditivos) · **Última revisión:** 2026-12-10

Este documento y `packages/shared/src/**` son la misma cosa: si el código y este texto
difieren, el código gana y este archivo se corrige en el mismo PR.

- Tipos y validación: [`packages/shared/src/schemas.ts`](../packages/shared/src/schemas.ts)
- Costos: [`packages/shared/src/fees.ts`](../packages/shared/src/fees.ts)
- SSE: [`packages/shared/src/events.ts`](../packages/shared/src/events.ts)
- Acciones del panel: [`packages/shared/src/deska-actions.ts`](../packages/shared/src/deska-actions.ts)
- Anti-ban (detección y redacción): [`packages/shared/src/anti-ban.ts`](../packages/shared/src/anti-ban.ts)

## 1. Reglas de evolución

1. **Aditivo o nada.** Un campo nuevo es opcional y con default. Cambiar el tipo de un campo existente, renombrarlo o borrarlo es v2.
2. Todo PR que toque `packages/shared/**` o este archivo lleva label `contract-change` y un issue previo.
3. El servidor puede aceptar campos extra (los ignora), pero **el panel nunca depende de un campo que no esté acá**.
4. `CONTRACT_VERSION` (`packages/shared/src/index.ts`) se sube con cada cambio visible en el wire y se expone en `/health` y en el evento `hello`.

## 2. Transporte y convenciones

| Tema | Regla |
| --- | --- |
| Base URL | `http://127.0.0.1:3456` en desarrollo (`PORT` configurable). |
| Formato | JSON UTF-8. `content-type: application/json` en requests con body. |
| Dinero | `number` en la moneda del sitio: `ARS` (MLA), `MXN` (MLM), `CLP` (MLC). Nunca strings con símbolo. La UI formatea. |
| Fechas | ISO 8601 con `Z` (`2026-12-10T18:04:00.000Z`). |
| IDs | `[A-Za-z0-9._:-]{1,64}`. Los de ML (`MLA1234567890`) van en `mlItemId`. |
| CORS | `Access-Control-Allow-Origin: *`. **El panel de Deska corre con origen opaco (`Origin: null`)**: cualquier lista blanca de orígenes rompe el panel. |
| Caché | `/api/state` y `/api/events` con `cache-control: no-store`. |
| Auth | Todavía no hay auth de usuario: es local. No exponer el server a la LAN (`hostname: 127.0.0.1`). |
| Errores | `{ "error": { "code": string, "message": string, "details"?: unknown } }`. `code` estable, `message` humano. |

## 3. La restricción de Deska que define la arquitectura

Verificado contra la documentación real ([panel-manifest](https://deska.dev/docs/panel-manifest#agent), [MCP for panels](https://deska.dev/docs/panel-mcp#no-network)):

- Un paquete con `agent` **no puede** declarar `network`, `embeds`, `signedInEmbeds`, la permission `account` ni `open-url`. La regla es **permanente** para ese `id`.
- `network` sólo acepta nombres de host https (sin scheme, puerto, path, wildcard ni IP), y `localhost` no tiene punto → no se puede declarar.
- Las páginas en `localhost` abiertas con *A page on localhost* corren **sin** el CSP del panel: ahí sí hay `fetch` y SSE.

Por eso el panel tiene dos modos:

| Modo | Cómo se abre | Red | Datos |
| --- | --- | --- | --- |
| `local` | `pnpm dev:panel` → *A page on localhost* | Sí (`http://localhost:3456`) | `GET /api/state` + SSE |
| `deska` | `Load a folder` sobre `dist/` o instalado | No | `deska.storage` + acciones MCP (`panel_action`) |

El panel detecta el modo con un `GET /health` de 1,2 s de timeout y lo muestra en el header. **No agregar `network` a `panel.json`.**

## 4. Endpoints

> **Cloud (aditivo):** `apps/cloud` expone `/health`, `/api/state`, `/api/items`,
> `/api/questions`, `/api/ml/auth`, `/api/ml/callback` y `/api/events` con
> Supabase Auth + RLS por tenant. Reusa los mismos tipos de este contrato y no
> cambia ningún endpoint local. `CloudSyncResult` (`packages/shared/src/cloud.ts`)
> admite además los campos opcionales `partial?: boolean` y `errors?: number` para
> reportar sincronizaciones parciales con errores. Ver [`docs/CLOUD.md`](CLOUD.md).

| Método | Ruta | Estado | Descripción |
| --- | --- | --- | --- |
| `GET` | `/health` | ✅ | Salud + versión de contrato + estado ML. |
| `GET` | `/api/state` | ✅ | Snapshot que dibuja el panel. |
| `GET` | `/api/events` | ✅ | Stream SSE. |
| `GET` | `/api/crops/:filename` | ✅ | Sirve recortes reales generados con `sharp` (aditivo). |
| `POST` | `/api/scan-room` | ✅ | Foto → objetos detectados + recortes reales con `sharp`. |
| `POST` | `/api/items/:id/evaluate` | ✅ | Tasación con comparables web, neto real, canal recomendado y kit FB/WA. |
| `GET` | `/api/ml/auth` | ✅ | Inicia OAuth 2.0 + PKCE (S256). |
| `GET` | `/api/ml/callback` | ✅ | Código → tokens cifrados con AES-256-GCM. |
| `POST` | `/api/ml/webhook` | ✅ | Webhook ML (`questions`, `orders_v2`, `messages`) con deduplicación (aditivo). |
| `POST` | `/api/items/:id/publish` | ✅ | Publica en ML (upload foto, atributos requeridos, `POST /items`). |
| `POST` | `/api/items/:id/delist` | ✅ | Pausa/cierra la publicación (`PUT /items/{ID}`). |
| `POST` | `/api/items/:id/link-ml` | ✅ | Vincula un ítem ya publicado. |
| `GET` | `/api/items/:id/reviews` | ✅ | Reseñas de producto desde ML (`GET /reviews/item/{ITEM_ID}`), **solo lectura** (`readOnly: true`, cache SQLite, aditivo). |
| `PUT` | `/api/policy` | ✅ | Configura política de negociación (`floorPrice`, `targetPrice`, `autoReply`, tono) (aditivo). |
| `POST` | `/api/questions/:id/negotiate` | ✅ | Genera borrador o auto-responde con agente negociador + guardrails (aditivo). |
| `POST` | `/api/questions/:id/reply` | ✅ | Responde con filtro anti-ban y guardrails deterministas. |
| `GET` | `/api/messages` | ✅ | Lista hilos y mensajes post-venta (`?packId=&itemId=`, aditivo). |
| `GET` | `/api/messages/:packId` | ✅ | Sincroniza y devuelve un hilo post-venta (`mark_as_read=false`, aditivo). |
| `POST` | `/api/messages/:packId/reply` | ✅ | Envía respuesta post-venta (`tag=post_sale`, máx. 350 caracteres + filtro anti-ban, aditivo). |
| `POST` | `/api/dev/simulate-question` | ✅ | Simula pregunta entrante (demo/test). |

✅ implementado · ⬜ pendiente (Orquestador 2)

### `GET /health`

```json
{
  "ok": true,
  "service": "solva-server",
  "contract": "1.0.0",
  "uptimeSec": 42,
  "ml": {
    "connected": false,
    "siteId": "MLA",
    "scopes": [],
    "tokenHealth": "expired"
  },
  "now": "2026-12-10T18:04:00.000Z"
}
```

`tokenHealth`: `ok` (token válido > 30 min), `expiring` (< 30 min), `expired` (hay app configurada, no hay token válido), `missing` (no hay `ML_CLIENT_ID/SECRET`).

### `GET /api/state`

Devuelve `PanelSnapshot` completo. Es la única fuente de verdad del panel: los eventos SSE sólo le avisan que algo cambió.

```json
{
  "roomId": "room-living",
  "roomName": "Living · Casa Palermo",
  "items": [
    {
      "id": "itm-sillon",
      "roomId": "room-living",
      "name": "Sillón 3 cuerpos de pana verde",
      "brand": "Renzo",
      "condition": "used",
      "quantity": 1,
      "status": "evaluated",
      "price": 320000,
      "bbox": { "x": 0.12, "y": 0.44, "w": 0.31, "h": 0.3, "label": "sillón", "confidence": 0.81 },
      "createdAt": "2026-12-07T18:04:00.000Z",
      "updatedAt": "2026-12-10T17:34:00.000Z"
    }
  ],
  "questions": [],
  "activeItemId": "itm-sillon",
  "evaluation": {
    "itemId": "itm-sillon",
    "listPrice": 320000,
    "suggestedPrice": 262400,
    "netPerUnit": 246700,
    "totalFees": 73300,
    "currency": "ARS",
    "confidence": 0.72,
    "rationale": "14 comparables usados en la misma categoría…",
    "comparableCount": 14,
    "priceRange": { "low": 240000, "high": 285000 },
    "fees": [
      { "id": "commission", "label": "Comisión Mercado Libre (13%)", "kind": "commission", "channel": "ml", "amount": 41600, "currency": "ARS" }
    ],
    "updatedAt": "2026-12-10T17:34:00.000Z"
  },
  "policy": null,
  "ml": { "connected": true, "siteId": "MLA", "nickname": "SOLVA.DEMO", "scopes": [], "tokenHealth": "ok" },
  "updatedAt": "2026-12-10T18:04:00.000Z"
}
```

### `GET /api/events` (SSE)

- `content-type: text/event-stream`, `cache-control: no-cache, no-transform`, `x-accel-buffering: no`.
- Primer evento: `hello`. Después: `ml:status` y luego `ping` cada **15 s**.
- `retry: 3000` en el `hello`.
- `id:` monótono por proceso. `Last-Event-ID` se acepta pero no se reproduce historial: el cliente refresca con `GET /api/state`.

```
event: hello
data: {"serverTime":"2026-12-10T18:04:00.000Z","protocol":1,"contract":"1.0.0"}
retry: 3000

id: 12
event: question:received
data: {"question":{"id":"q-1","itemId":"itm-sillon","text":"¿Hacés envío a Córdoba?","status":"pending","receivedAt":"2026-12-10T18:00:00.000Z","blockReasons":[]}}
```

| Evento | Payload |
| --- | --- |
| `hello` | `{ serverTime, protocol: 1, contract }` |
| `item:updated` | `{ item: RoomItem }` |
| `question:received` | `{ question: BuyerQuestion }` |
| `question:answered` | `{ question: BuyerQuestion }` (incluye `blocked`) |
| `item:sold` | `{ itemId, mlItemId?, price, currency, soldAt, totalFees?, netPerUnit? }` |
| `ml:status` | `{ status: MlConnectionStatus }` |
| `message:received` | `{ message: PostSaleMessage }` (mensaje post-venta entrante del comprador, aditivo) |
| `message:sent` | `{ message: PostSaleMessage }` (respuesta post-venta enviada o `blocked`, aditivo) |
| `ping` | `{ t: number }` |

### `POST /api/scan-room` ⬜

```json
{ "roomId": "room-living", "roomName": "Living", "imageBase64": "...", "mimeType": "image/jpeg" }
```

→ `201` `RoomScanResult` (`roomId`, `capturedAt`, `items[]` con `bbox` normalizado 0..1, `warnings[]`).
Errores: `400 invalid_image`, `413 image_too_large` (máx. 8 MB), `422 vision_failed`.
Invariante: `x + w ≤ 1` y `y + h ≤ 1` (`isBoundingBoxInsideFrame`).

### `POST /api/items/:id/evaluate` ⬜

```json
{ "price": 320000, "costBasis": 160000, "size": "large", "channel": "ml", "condition": "used" }
```

→ `200` `EvaluationResult` (`suggestedPrice`, `priceRange`, `comps[]`, `net`, `confidence`, `rationale`, `source`).
Regla: `net` sale de `computeNetBreakdown` (sección 6), nunca de una cuenta ad-hoc. Si no hay comparables: `409 no_comparables`.

### `GET /api/ml/auth` ⬜

Genera `state` + `code_verifier`/`code_challenge` (S256), guarda el verifier con TTL 10 min y responde `302` a
`https://auth.mercadolibre.com.{ar|com.mx|cl}/authorization?response_type=code&client_id=…&redirect_uri=…&state=…&code_challenge=…&code_challenge_method=S256`.
Scopes: `offline_access read write`.

### `GET /api/ml/callback` ⬜

Valida `state` (un solo uso, timing-safe), canjea el código en `POST https://api.mercadolibre.com/oauth/token`
(`grant_type=authorization_code`, `code_verifier`, `redirect_uri` exacta) y guarda **cifrados** access y refresh token.
→ `200` `{ ok: true, siteId, nickname, expiresAt }`. Errores: `400 invalid_state`, `502 ml_token_exchange`.

### `POST /api/items/:id/publish` ✅

```json
{ "price": 320000, "categoryId": "MLA1051", "pictures": ["https://…"], "attributes": [{ "id": "BRAND", "value_name": "Renzo" }] }
```

→ `200` `RoomItem` con `status: "published"`, `mlItemId` y `mlPermalink` (aditivo, opcional).
Antes de publicar, el servidor resuelve la categoría hoja oficial (`/sites/{SITE_ID}/categories` + `/categories/{ID}`), confirma comisiones y envío reales vía `GET /sites/{SITE_ID}/listing_prices` y `GET /users/{USER_ID}/shipping_preferences` (actualizando la evaluación persistida con el neto real), comprime recortes `sharp` a `<= 1200px` y `<= 1 MB`, completa atributos requeridos (`ITEM_CONDITION`, `EMPTY_GTIN_REASON`) y garantiza idempotencia (`PUT /items/{ID}` si estaba pausado o recuperación por `seller_custom_field`).
Precondición: `status ∈ {draft, evaluated, paused, delisted, error}` (`PUBLISHABLE_STATUSES`).
Errores: `409 invalid_status`, `422 ml_validation` / `ml_picture_unresolvable`, `429 ml_rate_limited`.

### `POST /api/items/:id/delist` ⬜

Body `{ "reason": "sold_elsewhere" | "pause" | "error" }` → `200` `RoomItem` (`paused` o `delisted`).

### `POST /api/items/:id/link-ml` ⬜

Body `{ "mlItemId": "MLA1234567890" }` → `200` `RoomItem` (`published`). Sirve para ítems publicados antes del hackatón.

### `POST /api/questions/:id/reply` ✅

```json
{ "answer": "Sí, hacemos envío a Córdoba. Llega en 3 días hábiles." }
```

→ `200` `BuyerQuestion` con `status: "answered"`, `answer` y `answeredAt`. Emite `question:answered`.

**Filtro anti-ban (obligatorio antes de llamar a ML):**

| Motivo (`code`) | Detecta |
| --- | --- |
| `email` | `algo@dominio.com` |
| `url` | `http://`, `https://`, `www.` |
| `whatsapp` | `whatsapp`, `wsp`, `wa.me` |
| `phone` | 8+ dígitos con separadores (incluye `+54 11 …`) |
| `social` | `instagram`, `ig`, `facebook`, `fb`, `tiktok`, `telegram`, `twitter`, `x.com` |

Si hay match: `422` `{ error.code: "contact_leak", details: { reasons: ["phone"] } }`, la pregunta queda `blocked`
y **no se llama a ML**. El panel avisa antes de mandar, pero el servidor **siempre** revalida.

> **Adición v1 (`@solva/shared`):** [`packages/shared/src/anti-ban.ts`](../packages/shared/src/anti-ban.ts)
> exporta `normalizeForInspection`, `detectAllContactLeaks`, `isAnswerSafeStrict` y
> `redactContactLeaks` como fuente compartida de endurecimiento anti-ban (normalización
> Unicode/NFKC, remoción de caracteres zero-width, homóglifos cirílicos, evasiones y
> detección de teléfonos sin falsos positivos en precios formateados como `$12.500.000`).

### `GET /api/messages` · `GET /api/messages/:packId` · `POST /api/messages/:packId/reply` ✅

Mensajería post-venta de Mercado Libre (`tag=post_sale`, lectura siempre con `mark_as_read=false`).

- `GET /api/messages?packId=…&itemId=…` → `200` `{ threads: PostSaleThread[], messages: PostSaleMessage[] }` (`cache-control: no-store`).
- `GET /api/messages/:packId` → `200` `PostSaleThread` (sincroniza desde ML si hay conexión activa).
- `POST /api/messages/:packId/reply` con `{ "text": "Hola, ya despachamos tu pedido.", "toUserId"?: "12345" }` → `200` `PostSaleMessage` (`status: "sent"`) y emite `message:sent`.
  - **Límite de 350 caracteres** (`POST_SALE_MAX_LENGTH`): si supera 350 caracteres sin otros bloqueos devuelve `400 message_too_long`.
  - **Filtro anti-ban y guardrails obligatorios antes de llamar a ML**: si incluye datos de contacto (incluso ofuscados) o términos bloqueados, persiste `status: "blocked"`, emite `message:sent`, devuelve `422 contact_leak` / `422 guardrail_blocked` y **nunca llama a ML**.
  - Si no se conoce el comprador del pack: `409 missing_buyer`.

### `GET /api/items/:id/reviews` ✅

Reseñas de producto de Mercado Libre (`GET /reviews/item/{ITEM_ID}`). **Estrictamente solo lectura** (`readOnly: true`): Mercado Libre no provee un endpoint público para responder reseñas de producto.

- Query opcional: `?refresh=true` fuerza refresco ignorando la caché SQLite.
- → `200` `ItemReviewsResponse` (`itemId`, `mlItemId`, `ratingAverage`, `total`, `ratingLevels`, `reviews[]`, `readOnly: true`, `fetchedAt`, `source`).
- Errores: `404 not_found` si no existe el ítem, `409 not_published` si el ítem todavía no tiene `mlItemId`. Si ML devuelve `404`, responde `200` con `reviews: []`.

### `POST /api/dev/simulate-question` ✅

Sólo fuera de producción. Body `{ itemId?, text?, asker? }` → `201` `BuyerQuestion` y emite `question:received`.
Es el botón de pánico de la demo si el webhook de ML no llega.

## 5. Acciones MCP del panel (Deska)

Definidas en `packages/shared/src/deska-actions.ts` y espejadas en `apps/deska-panel/panel.json`.
`pnpm check:panel` falla si hay drift.

| Acción | Kind | Qué hace |
| --- | --- | --- |
| `read_state` | read | Devuelve sala, ítems, preguntas pendientes y estado ML. |
| `focus_item` | write | Selecciona un ítem en el panel. |
| `apply_evaluation` | write | Aplica precio, costos y neto a un ítem. |
| `set_negotiation_policy` | write | Piso, objetivo, descuento máximo, auto-reply, tono. |
| `push_question` | write | Agrega una pregunta a la bandeja. |
| `stage_answer` | write | Prepara una respuesta; bloquea si hay contacto. |
| `scan_room` | write | Carga los objetos detectados de una foto como borradores (aditivo, issue #3). |
| `price_and_evaluate_item` | read | Calcula neto ML vs mano a mano y recomienda canal (aditivo, issue #3). |
| `publish_listing` | write | Publica un ítem en Mercado Libre desde el panel (aditivo, issue #3). |
| `list_inventory_status` | read | Devuelve inventario, etapas y recomendación de canal (aditivo, issue #3). |
| `answer_buyer_question` | write | Prepara o envía una respuesta aplicando filtro anti-ban (aditivo, issue #3). |
| `delist_item` | write | Pausa o cierra publicación y marca vendido/despublicado (aditivo, issue #3). |

**Respuestas.** Un `write` devuelve exactamente `{ ok: boolean, revision?: string, error?: "invalid"|"conflict"|"not_found"|"failed" }`. Nada más: el agente nunca ve texto del panel en un write. Un `read` devuelve lo que declara su `output`.

**Límites de Deska** (el validador los chequea): 1..16 acciones, nombre `^[a-z][a-z0-9_]{0,39}$`, descripción 1..300 sin saltos, strings con `maxLength`, arrays con `maxItems`, profundidad de schema ≤ 4, `additionalProperties` omitido o `false`, `output` sólo en `read`.

**El panel también responde con la página oculta** (`place: "connector"`) cuando no está abierto: la lógica de las acciones es una función pura sobre el snapshot, no depende de React. Escuchar `agent.action` **antes** de `deska.ready()`.

## 6. Costos (`computeNetBreakdown`)

```
neto = precio − (comisión + cargo fijo + envío + cuotas + impuestos)
breakEven = (costo + fijo + envío) / (1 − comisión − cuotas − impuestos)
recommended = (costo × (1 + margenObjetivo) + fijo + envío) / (1 − comisión − cuotas − impuestos)
```

| Sitio | Moneda | Comisión ML | Cuotas | Envío S/M/L | Fuente |
| --- | --- | --- | --- | --- | --- |
| `MLA` | ARS | 13 % | 6 % | 4.200 / 7.800 / 12.500 | estimación demo |
| `MLM` | MXN | 13,5 % | 5 % | 90 / 150 / 240 | estimación demo |
| `MLC` | CLP | 13 % | 4 % | 3.500 / 5.900 / 8.900 | estimación demo |

> [!WARNING]
> Son **estimaciones configurables**, no verdad fiscal. Antes de publicar, confirmar con
> `GET /sites/{SITE_ID}/listing_prices?price=…&category_id=…` y `GET /users/{id}/shipping_preferences`.
> ML cambia comisiones por categoría, reputación y campaña. La tabla vive en un solo lugar: `DEFAULT_FEE_TABLES`.

Redondeo: ARS/CLP al siguiente múltiplo de 100; MXN a 2 decimales (`roundPrice`).

## 7. Máquinas de estado

**Item**

```
draft ──evaluate──▶ evaluated ──publish──▶ publishing ──ok──▶ published
  ▲                    │                                        │
  │                    └──────────────┐                   sold ─┘
  └── error ◀── falla ────────────────┴──▶ paused ◀──delist──┘
```

- `published → paused → published` es válido (pausar y reactivar).
- `sold` y `delisted` son terminales para la UI; se puede republicar creando otro ítem.
- Sólo el servidor aplica transiciones. El panel sólo dibuja.

**Question**

```
pending ──draft──▶ drafted ──reply──▶ answered
   │                  │
   └──────blocked ◀───┘  (contact leak)
```

## 8. Fuera de alcance de v1

- Multiusuario, auth y cuentas. El server es local y de una sola persona.
- Publicación en Facebook Marketplace / WhatsApp (los costos ya están modelados como canal `fb`/`wa`, pero no hay integración).
- Historial de precios y renegociación automática multi-turno.
- Deploy a la nube: la demo corre en la máquina del presentador.
