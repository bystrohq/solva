# Deploy del backend (Solva API)

Contrato: `docs/CONTRACT.md`. Seguridad: `docs/SECURITY.md`.

## Antes de deployar: leé esto

El servidor guarda **una sola conexión de Mercado Libre** (un refresh token cifrado) y **no
tiene autenticación de usuarios**. Es decir: cualquier persona que llegue a la URL puede leer
`/api/state`, publicar, pausar o responder con la cuenta conectada.

Por eso:

- **Demo**: está bien un contenedor local o una URL privada (túnel/VPN) con la cuenta de la
  persona que presenta.
- **Producción multi-usuario**: todavía **no**. Falta auth por usuario y tokens por cuenta.
  Hasta entonces, no expongas el servicio en una URL pública con una cuenta real conectada.
- Si necesitás demo remota, poné el servicio detrás de un proxy con Basic Auth o una URL no
  indexada y limitá `CORS_ORIGIN`.

## Opción 1 — local (la del demo)

```bash
pnpm install
pnpm dev:server          # http://127.0.0.1:3456
```

`HOST` queda en `127.0.0.1`: sólo escucha en tu máquina. El flujo OAuth actual usa el callback
de Vercel (`https://app-solva.vercel.app/callback.html`), que reenvía `code` + `state` a
`http://localhost:3456/api/ml/callback`. Requiere que el server corra en la máquina del
presentador; no funciona con el server deployado.

## Opción 2 — Docker

Build desde la raíz del monorepo (contexto = repo):

```bash
docker build -f apps/server/Dockerfile -t solva-server .
docker run --rm -p 3456:3456 \
  --env-file .env \
  -e HOST=0.0.0.0 \
  -e PUBLIC_BASE_URL=http://localhost:3456 \
  -v solva-data:/data \
  solva-server
```

- `/data` guarda SQLite (`DATABASE_PATH=/data/solva.db`) y los recortes (`CROPS_DIR=/data/crops`).
  Sin volumen, cada restart pierde la conexión de ML y las fotos.
- La imagen instala sólo `@solva/server` y `@solva/shared` (`pnpm install --filter @solva/server...`).

## Opción 3 — Railway

1. New Project → Deploy from GitHub repo → `bystrohq/solva`.
2. Railway detecta `railway.json` y construye `apps/server/Dockerfile`.
3. Variables (Settings → Variables):

   | Variable | Valor |
   | --- | --- |
   | `PUBLIC_BASE_URL` | `https://<dominio-railway>` |
   | `HOST` | `0.0.0.0` |
   | `ML_CLIENT_ID` / `ML_CLIENT_SECRET` | DevCenter de ML |
   | `ML_SITE_ID` | `MLA` / `MLM` / `MLC` |
   | `ML_REDIRECT_URI` | ver “OAuth en deploy” |
   | `TOKEN_ENCRYPTION_KEY` | 32 bytes base64 (no rotar sin reconectar ML) |
   | `LLM_PROVIDER` / `LLM_MODEL` / `LLM_API_KEY` | Gemini (`gemini-3.5-flash-lite`) |
   | `SEARCH_PROVIDER` / `SEARCH_API_KEY` | Tavily |
   | `CORS_ORIGIN` | dominio del panel/web, no `*` |

4. Agregá un **Volume** montado en `/data` (SQLite + recortes).
5. Healthcheck: `GET /health` (ya configurado en `railway.json`).

Render/Fly funcionan igual: usan el mismo Dockerfile y volumen en `/data`; el healthcheck es
`/health`.

## OAuth en deploy

ML exige una Redirect URI HTTPS registrada. Hay dos caminos y son excluyentes:

- **Local (recomendado para el demo)**: dejar `ML_REDIRECT_URI=https://app-solva.vercel.app/callback.html`.
  El HTML de Vercel reenvía al `localhost:3456` del presentador. El server deployado no recibe nada.
- **Server deployado**: registrar `https://<dominio>/api/ml/callback` en el DevCenter y poner
  esa misma URL en `ML_REDIRECT_URI`. El server renderiza su propio HTML de callback
  (`apps/server/src/ml/callback-page.ts`). Esto **rompe el flujo local** hasta que vuelvas a
  cambiar la Redirect URI en DevCenter.

## Webhooks reales

En el DevCenter de la app (Notifications), configurá:

```
https://<dominio>/api/ml/webhook
```

Topics: `questions`, `orders_v2`, `messages`. Sin URL pública HTTPS, el poller de respaldo
sigue funcionando (preguntas cada 8 s, órdenes cada 30 s, mensajes cada 15 s).

## Verificación post-deploy

```bash
curl https://<dominio>/health
# ml.connected=true y tokenHealth=ok si ya conectaste la cuenta

pnpm --filter @solva/server ml:doctor   # contra el .env local; fuerza refresh real
```

Si `ml.connected=false`, abrí `https://<dominio>/api/ml/auth` (o `/api/ml/auth` local según el
camino OAuth elegido) y autorizá la cuenta.

## Variables que no se pueden olvidar

- `PUBLIC_BASE_URL`: se usa para armar las URLs de `/api/crops/...`. Si queda en localhost, el
  panel no carga los recortes.
- `TOKEN_ENCRYPTION_KEY`: si cambia, los tokens guardados quedan ilegibles y hay que
  reconectar ML.
- `DATABASE_PATH` / `CROPS_DIR`: apuntalos al volumen (`/data`).
