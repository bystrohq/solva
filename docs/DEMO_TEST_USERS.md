# Demo con test users de Mercado Libre

ML no tiene sandbox: las pruebas se hacen con **test users**. La app de Solva tiene
bloqueados por PolicyAgent varios endpoints (ver abajo), así que el demo usa test users +
un fallback de imágenes.

## Estado actual de la app (diciembre 2026)

Funciona:
- `POST /items` (publicar)
- `GET /categories/{id}` y `/categories/{id}/attributes`
- `GET /users/me`

Bloqueado con 403 `PA_UNAUTHORIZED_RESULT_FROM_POLICIES`:
- `POST /pictures/items/upload`
- `GET` y `PUT /items/{id}` (leer, pausar, precio)
- `POST /items/{id}/description`
- `GET /questions/search`, `POST /questions`, `POST /answers`
- `GET /orders/search`
- `/sites/{site}/listing_prices` y `/users/{id}/shipping_preferences`
- `/users/{id}/items/search`

Los permisos funcionales están en “Lectura y escritura”, el token se re-autorizó y la
cuenta tiene `list.allow=true`; el bloqueo persiste y la pantalla de autorización advierte
que la app **no está certificada**. Es una restricción de la app, no del código.

## Setup del demo

`.env`:

```env
PORT=3999
PUBLIC_BASE_URL=http://127.0.0.1:3999
DATABASE_PATH=.deska-local/solva.db
DEMO_IMAGE_HOST=catbox
```

`apps/deska-panel/.env.local`:

```env
VITE_API_BASE=http://localhost:3999
```

```bash
pnpm dev:server     # API en 3999 con la conexión del test user
pnpm dev:panel      # panel en localhost:5173 apuntando a 3999
```

El puerto 3456 está dentro del rango reservado por Windows/Hyper-V después de Docker
(3390–3489); por eso 3999.

## Flujo del demo

1. Escanear una foto: Gemini Vision real + recortes Sharp reales.
2. Tasar: Tavily real, comparables de Mercado Libre.
3. Publicar: `POST /items` real. Como `pictures/items/upload` está bloqueado, con
   `DEMO_IMAGE_HOST=catbox` el servidor sube el recorte optimizado a un host público y ML
   lo descarga desde esa URL.
4. Preguntas/negociación: el poller real no puede leer preguntas (403). Usar
   `POST /api/dev/simulate-question` para mostrar Gemini + guardrails + anti-ban.
5. Pausar/cerrar: bloqueado por API; hacerlo desde la web de ML con la cuenta del test user
   o dejarlo (los ítems de test se limpian solos).

## Seguridad

- `DEMO_IMAGE_HOST=catbox` publica los recortes en un host externo: **solo demo**, nunca
  producción.
- El servidor guarda una sola conexión y no tiene auth de usuarios: no exponerlo en una URL
  pública con una cuenta real.
- Los test users y sus ítems son aislados y no aparecen en el marketplace real.
