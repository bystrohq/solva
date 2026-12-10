---
name: mercadolibre-api
description: Integra Mercado Libre desde el servidor de VendeTodo (OAuth 2.0 + PKCE, refresh cada 6 h, publicar ítems, responder preguntas, webhooks y polling). Úsala antes de tocar apps/server/** en todo lo que hable con api.mercadolibre.com, cuando un endpoint devuelva 401/403/429, o al tasar usados con comparables.
---

# Mercado Libre API

Base: `https://api.mercadolibre.com` · Auth: `https://auth.mercadolibre.com.{ar|com.mx|cl}`
Sitios: `MLA` (AR), `MLM` (MX), `MLC` (CL). Moneda por sitio: ARS, MXN, CLP.

## 0. Regla de oro

**Todo lo que sale hacia un comprador pasa por el filtro anti-ban.** Un mensaje con
teléfono, WhatsApp, email, URL o red social puede costar la cuenta. El filtro corre en el
servidor, antes de `POST /answers`, siempre.

## 1. OAuth 2.0 + PKCE

### Autorización

```
https://auth.mercadolibre.com.ar/authorization
  ?response_type=code
  &client_id=$ML_CLIENT_ID
  &redirect_uri=$ML_REDIRECT_URI          # exactamente la registrada, sin variantes
  &state=$STATE                            # 32 bytes random, un solo uso, TTL 10 min
  &code_challenge=$S256(verifier)
  &code_challenge_method=S256
```

- `code_verifier`: 43..128 chars `[A-Za-z0-9-._~]` (usar `base64url(randomBytes(32))`).
- `code_challenge`: `base64url(sha256(verifier))`. Nunca `plain`.
- Guardar `state` + `verifier` en `ml_oauth_states` (o memoria con TTL). Un solo uso.

### Canje del código

```bash
curl -X POST https://api.mercadolibre.com/oauth/token \
  -H 'content-type: application/x-www-form-urlencoded' \
  -d grant_type=authorization_code \
  -d client_id=$ML_CLIENT_ID \
  -d client_secret=$ML_CLIENT_SECRET \
  -d code=$CODE \
  -d redirect_uri=$ML_REDIRECT_URI \
  -d code_verifier=$VERIFIER
```

Respuesta:

```json
{
  "access_token": "APP_USR-…",
  "token_type": "bearer",
  "expires_in": 21600,
  "scope": "offline_access read write",
  "user_id": 123456789,
  "refresh_token": "TG-…"
}
```

### Ciclo de vida

| Token | Duración | Regla |
| --- | --- | --- |
| Access | **6 h** (`expires_in: 21600`) | Refrescar proactivamente cuando falten < 30 min. |
| Refresh | **6 meses**, **un solo uso** | Cada refresh devuelve uno nuevo. Guardar el nuevo **antes** de responder. Si el guardado falla, descartar la sesión y pedir reconexión. |

```ts
async function refresh(): Promise<Tokens> {
  const res = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: env.ML_CLIENT_ID,
      client_secret: env.ML_CLIENT_SECRET,
      refresh_token: decryptToken(row.refresh_token_enc, env.TOKEN_ENCRYPTION_KEY),
    }),
  })
  if (!res.ok) throw new Error(`refresh falló: HTTP ${res.status}`)
  const next = await res.json()          // nuevo access + nuevo refresh
  db.saveEncrypted(next)                 // antes de usar el access
  return next
}
```

- Guardar `access_token` y `refresh_token` **cifrados** (AES-256-GCM). Nunca en `.env`, logs ni en el panel.
- `401` → refresh y reintentar una vez. Si el refresh da `400 invalid_grant`, marcar
  `tokenHealth: "expired"` y publicar `ml:status`.
- Errores de OAuth nunca se reintentan en loop: pueden quemar el refresh token.

## 2. Endpoints que usamos

| Método | Ruta | Para qué | Notas |
| --- | --- | --- | --- |
| `GET` | `/users/me` | `id`, `nickname`, `site_id` | Después del callback. |
| `POST` | `/pictures/items/upload` | Subir fotos | `multipart/form-data`, campo `file`. Devolver `{ id, url }`. |
| `GET` | `/sites/{SITE_ID}/categories` | Árbol raíz de categorías | Cachear. |
| `GET` | `/categories/{CATEGORY_ID}` | Hijos de una categoría | `children_categories`. |
| `GET` | `/categories/{CATEGORY_ID}/attributes` | Atributos y valores | `tags.required`, `catalog_required`, `value_type`, `values`. |
| `POST` | `/items` | Publicar | `listing_type_id`, `condition`, `attributes`, `pictures`. |
| `PUT` | `/items/{ITEM_ID}` | Precio, stock, pausar/cerrar | `status: "paused" \| "closed"`. |
| `GET` | `/questions/search` | Preguntas | `?item_id=…&status=UNANSWERED` (requiere token del vendedor). |
| `POST` | `/answers` | Responder | Body `{ question_id, text }`. **Filtro anti-ban antes.** |
| `GET` | `/sites/{SITE_ID}/listing_prices` | Costo real por tipo de publicación | `?price=…&category_id=…`. Verificar antes de publicar. |
| `GET` | `/users/{USER_ID}/shipping_preferences` | Quién paga el envío | Ajusta la tabla de costos. |

### Subir fotos

```bash
curl -X POST https://api.mercadolibre.com/pictures/items/upload \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F "file=@sillon.jpg;type=image/jpeg"
```

Optimizar antes con `sharp`: JPEG, lado mayor ≤ 1200 px, ≤ 1 MB. ML rechaza imágenes
enormes o con formato raro; subir de a una y guardar los `id`.

### Publicar

```json
{
  "title": "Sillón 3 cuerpos de pana verde",
  "category_id": "MLA1051",
  "price": 320000,
  "currency_id": "ARS",
  "available_quantity": 1,
  "buying_mode": "buy_it_now",
  "condition": "used",
  "listing_type_id": "gold_special",
  "pictures": [{ "source": "https://http2.mlstatic.com/D_…-O.jpg" }],
  "attributes": [
    { "id": "BRAND", "value_name": "Renzo" },
    { "id": "ITEM_CONDITION", "value_name": "Usado" }
  ]
}
```

- Los atributos obligatorios salen de `/categories/{id}/attributes` con
  `tags` que incluyan `required` o `catalog_required`. Faltar uno = `400` con `cause`.
- `title` ≤ 60 chars, sin precios ni envío.
- Descripción: `POST /items/{ITEM_ID}/description` con `{ "plain_text": "…" }`.
- `listing_type_id` define la comisión. `gold_special` es el estándar; `free` no tiene
  exposición. Confirmar con `listing_prices`.

### Responder

```bash
curl -X POST https://api.mercadolibre.com/answers \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"question_id": 123456789, "text": "Sí, hacemos envíos a Córdoba."}'
```

- Responder dentro de 24 h: afecta reputación.
- Una respuesta por pregunta; ML no permite editar.
- Nunca incluir datos de contacto (sección 4).

## 3. La trampa: búsqueda y domain discovery devuelven 403

`GET /sites/{SITE_ID}/search?q=…` y `GET /sites/{SITE_ID}/domain_discovery/search?q=…`
responden **`403 Forbidden` desde CloudFront**, incluso con token válido: ML cerró la
búsqueda pública a apps de terceros.

**No pierdas horas con esto.** Para tasar usados:

1. Búsqueda web estructurada (Tavily / Brave / Serper) con
   `site:mercadolibre.com.ar "<producto>" usado` (+ variantes del sitio).
2. Extraer título, precio y URL de los resultados; descartar outliers (> 3σ o precio 0).
3. Guardar `PriceComp` con `source: "web"` y `retrievedAt`.
4. Si no hay ≥ 3 comparables, devolver `409 no_comparables` en vez de inventar un precio.

Alternativas que a veces responden: `GET /products/search?status=active&site_id=MLA&q=…`
(catálogo, no usados) y `/suggestions`. Verificar antes de depender de ellas.

Las categorías **sí** funcionan y son la fuente de verdad para publicar:
`/sites/{SITE_ID}/categories` → `/categories/{id}` → `/categories/{id}/attributes`.

## 4. Anti-ban (bloqueante)

| Motivo | Detecta |
| --- | --- |
| `phone` | 8+ dígitos con separadores (`+54 11 5555-1234`, `1155551234`) |
| `whatsapp` | `whatsapp`, `wsp`, `wa.me` |
| `email` | `algo@dominio.com` |
| `url` | `http://`, `https://`, `www.` |
| `social` | `instagram`, `ig`, `facebook`, `fb`, `tiktok`, `telegram`, `twitter`, `x.com` |

Implementación: `detectContactLeaks()` en `@vendetodo/shared`. Si hay match:

- La pregunta queda `blocked`, se guardan los motivos y **no se llama a ML**.
- Se devuelve `422 { error: { code: "contact_leak", details: { reasons } } }`.
- Nunca “suavizar” el filtro para que pase una respuesta: se reescribe la respuesta.

## 5. Webhooks + polling

### Webhooks

- Se configuran en el devcenter de la app (Notifications) con una URL **https pública**.
  En local no hay webhook: usar un túnel (Cloudflare Tunnel / ngrok) o el fallback.
- Topics: `questions`, `orders_v2` (y opcional `items`, `messages`).
- Payload:

```json
{
  "_id": "…",
  "resource": "/questions/123456789",
  "user_id": 123456789,
  "topic": "questions",
  "application_id": 1234,
  "attempts": 1,
  "sent": "2026-12-10T18:00:00.000Z",
  "received": "2026-12-10T18:00:00.100Z"
}
```

- Responder `200` rápido y procesar después. ML reintenta si tardás o fallás.
- `resource` es relativo: hay que hacer `GET` con el access token para traer el objeto.
  Deduplicar por `_id` (los reintentos repiten).

### Polling fallback (cada 8 s)

```ts
setInterval(async () => {
  const res = await ml.get(`/questions/search?item_id=${itemId}&status=UNANSWERED`)
  for (const question of res.questions ?? []) await upsertQuestion(question)
}, 8000)
```

- Sólo para la demo y para ítems activos. Backoff exponencial si `429`.
- Órdenes: `GET /orders/search?seller={USER_ID}&order.date_created.from=…` (más caro:
  cada 30 s, no cada 8).
- Respetar `429` + `Retry-After`. Un loop agresivo también puede quemar la cuenta.

## 6. Errores y límites

Forma típica:

```json
{
  "message": "Validation error",
  "error": "validation_error",
  "status": 400,
  "cause": [{ "code": "item.attributes.missing_required", "description": "…" }]
}
```

| Código | Qué hacer |
| --- | --- |
| `400` | Leer `cause`, corregir el payload. No reintentar igual. |
| `401` | Refresh y reintentar **una** vez. |
| `403` | ¿Búsqueda/domain_discovery? Es la trampa: cambiar de estrategia. Si no, permisos del token. |
| `404` | Ítem/pregunta inexistente o de otra cuenta. |
| `429` | Backoff exponencial + `Retry-After`. |
| `500/502/503` | Reintentar con backoff (máx. 3), después marcar `error`. |

- Timeout en cada request (8 s) con `AbortController`.
- Loguear método, path, status y `cause`; **nunca** el `Authorization` ni tokens.
- Una publicación por ítem: si `POST /items` da timeout, consultar antes de reintentar
  para no duplicar (`GET /users/{id}/items/search?sku=…` o guardar idempotencia local).

## 7. Checklist antes de publicar

- [ ] `ML_SITE_ID` correcto y `currency_id` coincide con el sitio.
- [ ] `category_id` existe y los atributos `required` están completos.
- [ ] `listing_prices` consultado: la comisión usada en el neto es la real.
- [ ] `shipping_preferences` consultado: se sabe quién paga el envío.
- [ ] Fotos subidas con `id` guardado (no re-subir en cada reintento).
- [ ] `condition` es `used`/`new` (no el texto en español).
- [ ] Respuestas pasaron el filtro anti-ban.
