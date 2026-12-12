# Solva cloud multi-tenant

Este documento cubre el **MVP cloud**: Supabase Auth + Postgres con RLS + OAuth de
Mercado Libre por usuario. El modo local/Deska (`apps/server` + SQLite) sigue
igual y no depende de nada de esto.

- Web App: <https://app-solva.vercel.app> → `/cuenta`
- API cloud: `apps/cloud` (Hono + Supabase)
- Migraciones: `supabase/migrations/`
- Proyecto Supabase: **Solva** (`xrcpnglnvkhhmkqaekwo`, org Solva,
  `bystrolabsdevs@gmail.com`, `sa-east-1`), schema dedicado **`solva`**.

> [!IMPORTANT]
> El proyecto dedicado ya existe y es el primario. Antes de tenerlo, el MVP usó
> el schema `solva` del proyecto Bystro como fallback; quedó **vacío** y no se
> borró nada. Las migraciones son las mismas: sólo cambian `SUPABASE_URL`, las
> claves y el proyecto al que se aplican.

## 1. Arquitectura

```
  Navegador (app-solva.vercel.app/cuenta)
    │  Supabase Auth (magic link) → JWT
    │  Authorization: Bearer <JWT>
    ▼
  API cloud (apps/cloud, Hono)
    │  auth.getUser(JWT)          ← valida la sesión contra GoTrue
    │  cliente Supabase con JWT   ← RLS por tenant
    │  service role (sólo server) ← tokens ML, OAuth states, eventos
    ▼
  Postgres (schema solva)
    profiles · tenants · tenant_members · rooms · items · evaluations
    questions · policies · ml_connections · ml_oauth_states · events
```

Reglas:

- **Un tenant por persona** en el MVP (`tenant_members.role = owner`), pero el
  modelo ya acepta varios miembros.
- **RLS en todas las tablas de negocio.** El API no confía en el filtro
  `tenant_id`: usa el cliente con JWT del usuario para que Postgres lo aplique.
- **`ml_connections` y `ml_oauth_states` no tienen grants** para `anon` ni
  `authenticated`. Sólo el service role las toca.
- **Tokens ML cifrados** con AES-256-GCM y AAD que incluye tenant + propósito
  (`access` / `refresh`).
- **Refresh token rotado y persistido antes de responder.** El update es
  compare-and-swap por el ciphertext anterior para tolerar dos instancias.

## 2. Migraciones

Orden (todas en `supabase/migrations/`):

| Archivo | Qué hace |
| --- | --- |
| `20261211000000_solva_exposure.sql` | Agrega `solva` a `pgrst.db_schemas` y recarga PostgREST. |
| `20261211000100_solva_schema.sql` | Tablas, constraints, índices y triggers `updated_at`. |
| `20261211000200_solva_rls.sql` | Helpers `current_tenant_ids` / `is_tenant_member`, policies y grants. |
| `20261211000300_solva_auth_trigger.sql` | Al crear un usuario de Auth: profile + tenant + membership + cuarto. |
| `20261211000400_solva_ensure_tenant.sql` | Bootstrap idempotente para usuarios existentes (RPC `ensure_tenant`). |
| `20261211000500_solva_tenant_cleanup.sql` | Borra el tenant cuando se va el último miembro. |
| `20261211000600_solva_hardening.sql` | Endurecimiento: índice único parcial de `ml_user_id` activo en `ml_connections`, `search_path = ''` en `set_updated_at()`, índice `events(created_at)` y revocación de escrituras directas en `tenant_members` para `authenticated`. |

**Compatibilidad antes y después de `20261211000600_solva_hardening.sql`:** el código de `apps/cloud` funciona sin romperse tanto antes como después de aplicar esta migración. Las invariantes nuevas (como rechazar con `409 ml_account_in_use` una cuenta activa de Mercado Libre ya vinculada a otro tenant y exigir rol `owner` en acciones sensibles) se verifican primero en la capa de aplicación, mientras que la migración cierra carreras concurrentes y endurece privilegios en Postgres sin requerir corte de servicio.

Las migraciones se aplicaron al proyecto dedicado con la **Management API**
(`POST /v1/projects/{ref}/database/query`) usando un PAT con acceso a la org
Solva. La conexión directa `db.xrcpnglnvkhhmkqaekwo.supabase.co` es IPv6-only y
el CLI no la resuelve en este equipo; el SQL Editor del dashboard también sirve.
Para cambios futuros, aplicá el SQL por Management API o en el SQL Editor.

En un proyecto con conexión directa o pooler disponible, el flujo CLI también
funciona:

```bash
supabase link --project-ref xrcpnglnvkhhmkqaekwo
supabase db push
supabase gen types typescript --project-id xrcpnglnvkhhmkqaekwo --schema solva \
  > apps/cloud/src/supabase-types.gen.ts
```

Alternativa sin CLI: pegar cada archivo en el SQL Editor del dashboard, en orden
(los archivos son idempotentes). El schema `solva` tiene que estar en
**Settings → API → Exposed schemas** (la migración de exposure lo hace por SQL;
si el dashboard lo pisa, agregalo a mano).

### Verificar RLS

```bash
psql "$DATABASE_URL" -f supabase/tests/rls_isolation.sql
```

El script crea dos usuarios/tenants de prueba dentro de una transacción, cambia
al rol `authenticated` con los claims de cada uno y verifica que:

1. cada usuario ve sólo su tenant;
2. no puede insertar en el tenant del otro;
3. `ml_connections` es inaccesible para `authenticated`.

Termina con `ROLLBACK`: no deja datos. En el proyecto actual se corrió y devolvió
`RLS isolation OK`.

## 3. Variables de entorno

### API cloud (`apps/cloud`, Vercel/Railway/Render)

| Variable | Obligatoria | Qué es |
| --- | --- | --- |
| `SUPABASE_URL` | sí | `https://xrcpnglnvkhhmkqaekwo.supabase.co` |
| `SUPABASE_ANON_KEY` | sí | publishable/anon key (pública) |
| `SUPABASE_SERVICE_ROLE_KEY` | sí | **secreto**, sólo server |
| `ML_CLIENT_ID` | sí | `8136415021963615` (app Solva) |
| `ML_CLIENT_SECRET` | sí | **secreto** |
| `ML_REDIRECT_URI` | sí | exactamente el redirect de DevCenter |
| `TOKEN_ENCRYPTION_KEY` | sí | 32 bytes base64/hex |
| `PUBLIC_BASE_URL` | sí | `https://api-solva.vercel.app` |
| `APP_BASE_URL` | sí | `https://app-solva.vercel.app` |
| `CORS_ORIGINS` | sí | `https://app-solva.vercel.app` (+ localhost en dev) |
| `PORT` / `HOST` | no | `3457` / `127.0.0.1` local, `0.0.0.0` en contenedor |

### Web App (`apps/web`, Vercel)

| Variable | Qué es |
| --- | --- |
| `VITE_SUPABASE_URL` | igual que la del API |
| `VITE_SUPABASE_ANON_KEY` | publishable/anon key (pública) |
| `VITE_CLOUD_API_BASE` | URL pública del API cloud, sin `/` final |

Nunca pongas `SUPABASE_SERVICE_ROLE_KEY`, `ML_CLIENT_SECRET` ni
`TOKEN_ENCRYPTION_KEY` en Vercel con prefijo `VITE_`: todo lo `VITE_*` se
empaqueta en el navegador.

## 4. Supabase Auth (magic link)

1. **Authentication → URL Configuration**:
   - Site URL: `https://app-solva.vercel.app`
   - Redirect URLs:
     - `https://app-solva.vercel.app/cuenta`
     - `http://localhost:5180/cuenta`
2. **Authentication → Providers → Email**: habilitado. El magic link usa
   `signInWithOtp` con `shouldCreateUser: true`.
3. El trigger `solva.handle_new_user` crea el tenant y el cuarto en el primer
   login. Si un usuario ya existía, el API llama `ensure_tenant()`.

## 5. Mercado Libre por usuario

1. En [DevCenter](https://developers.mercadolibre.com.ar/devcenter), app **Solva**
   (Client ID `8136415021963615`):
   - Agregar el redirect **exacto**:
     `https://api-solva.vercel.app/api/ml/callback`
   - Para desarrollo local se puede usar un túnel HTTPS y registrar esa URL, o
     probar el callback con `format=json` y un mock.
2. `GET /api/ml/auth?format=json` (con JWT y rol `owner` en el tenant) genera
   `state` + `code_verifier` (PKCE S256) y devuelve la URL de autorización. Sin
   `format=json` redirige 302.
3. `GET /api/ml/callback` (sin JWT, lo llama ML) valida `state` (single-use, TTL
   10 min), canjea el código con el `code_verifier` guardado, pide `/users/me`,
   verifica que ese `ml_user_id` no esté vinculado a otro tenant
   (`ml_account_in_use`) y que el sitio sea soportado (`MLA`/`MLM`/`MLC`), cifra
   los tokens con AAD del tenant y redirige a `APP_BASE_URL/cuenta?ml=connected`.
4. `POST /api/ml/sync` trae las publicaciones (`/users/{id}/items/search` +
   `/items/{id}`) y las preguntas sin responder (`/questions/search`) del
   usuario. Devuelve `{ items, questions, syncedAt, partial?, errors? }`: si
   Mercado Libre falla en ítems o preguntas puntuales durante el lote, conserva
   lo sincronizado e informa `partial: true` y `errors: <cantidad>` para que
   `/cuenta` muestre un aviso de sincronización parcial. El MVP no corre un
   worker 24/7: sincroniza on-demand.
5. `POST /api/ml/disconnect` (sólo `owner`) borra los tokens cifrados del tenant.
6. **Permisos funcionales**: ML sólo incluye los permisos de publicación y
   comunicación si el `scope` se omite (se piden todos los de la app) o se
   nombran sus URN. Pedir sólo `read write` devuelve un token sin
   `publish-sync`/`comunication` y los endpoints responden
   `403 PA_UNAUTHORIZED_RESULT_FROM_POLICIES`; el API lo traduce a
   `502 ml_forbidden`. Si cambiás permisos en DevCenter, reconectá ML para
   renovar el token.

Cada persona conecta **su** cuenta: `ml_connections.tenant_id` es único, una
misma cuenta `ml_user_id` no puede compartirse entre dos tenants distintos y el
callback usa el `tenant_id` guardado en el `state`, no un header del navegador.

## 6. Endpoints del API cloud

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/health` | opcional | Salud + `ml.connected` del tenant si hay JWT. |
| `GET` | `/api/me` | sí | Usuario, tenant y estado ML. |
| `GET` | `/api/state` | sí | `PanelSnapshot` del tenant. |
| `GET` | `/api/items` | sí | `{ items, rooms }`. |
| `POST` | `/api/items` | sí | Crea un ítem. |
| `PATCH` | `/api/items/:id` | sí | Edita un ítem. |
| `POST` | `/api/items/:id/evaluate` | sí | Tasación base con fees reales del contrato. |
| `POST` | `/api/items/:id/publish` | sí | Publica en ML (requiere foto pública https). |
| `GET` | `/api/questions` | sí | Preguntas del tenant. |
| `POST` | `/api/questions/:id/reply` | sí | Anti-ban (`detectAllContactLeaks`) + `POST /answers` en ML. |
| `GET` | `/api/policy` | sí | Política global o por ítem. |
| `PUT` | `/api/policy` | sí | Guarda política de negociación. |
| `GET` | `/api/ml/auth` | sí (`owner`) | `302` a ML o `{ url }` con `format=json`. |
| `GET` | `/api/ml/callback` | no | Callback OAuth (state + code). |
| `POST` | `/api/ml/sync` | sí | Sincroniza publicaciones y preguntas (`partial?`, `errors?`). |
| `POST` | `/api/ml/disconnect` | sí (`owner`) | Borra tokens del tenant. |
| `POST` | `/api/events/ticket` | sí | Ticket HMAC sin estado de 60 s atado al tenant para SSE. |
| `GET` | `/api/events?ticket=…` | ticket / JWT | SSE con `hello`, `ml:status`, eventos y `ping`. |

Errores: `{ error: { code, message, details? } }`, igual que el contrato v1.

### Actualización en vivo: ticket SSE vs polling en `/cuenta`

- **Ticket SSE (`POST /api/events/ticket`):** emite un token **HMAC-SHA256 sin
  estado (stateless) válido por 60 s**, atado criptográficamente a `userId`
  (`sub`) y `tenantId` (`tid`). Evita exponer el JWT de sesión en la URL de
  `EventSource`, pero **no es single-use en base de datos**: no se persiste ni se
  marca como consumido en Postgres, por lo que sigue siendo válido para leer el
  stream de ese mismo tenant hasta que vence su TTL de 60 s.
- **Cliente web (`/cuenta` en `apps/web`):** no abre `EventSource` contra
  `/api/events`. En su lugar, refresca `GET /api/state` y `GET /api/questions`
  mediante **polling HTTP automático cada 30 s únicamente mientras la pestaña
  está visible** (`document.visibilityState === 'visible'`) y hay sesión +
  conexión de Mercado Libre activas, pausando el timer al ocultar la pestaña y
  evitando solapar requests en vuelo.

## 7. Deploy

### Estado en producción (11 dic 2026)

| Proyecto Vercel | Root | URL | Estado |
| --- | --- | --- | --- |
| `api-solva` | `apps/cloud` | <https://api-solva.vercel.app> | ✅ `/health` 200 |
| `app-solva` | `apps/web` | <https://app-solva.vercel.app> | ✅ con `VITE_*` inyectadas |
| `getsolva` | `apps/marketing` | <https://getsolva.vercel.app> | ✅ landing |

Los tres están en el team **Bystro**. Para redeployar la Web App o la landing con
el CLI, corré `vercel deploy --prod` desde la **raíz del repo** con el link del
proyecto en `.vercel/project.json`: el CLI aplica el Root Directory del proyecto
sobre el cwd y, si corrés dentro de `apps/web`, busca `apps/web/apps/web`.
Configuraciones de dashboard (aplicadas el 11 dic 2026):

1. **Supabase Auth → URL Configuration**: Site URL `https://app-solva.vercel.app`
   y redirects `https://app-solva.vercel.app/cuenta` + `http://localhost:5180/cuenta`.
   Verificado con un magic link de prueba: `/auth/v1/verify` responde 303 hacia
   `/cuenta` en el dominio de producción.
2. **ML DevCenter → Configuración de OAuth**: redirect
   `https://api-solva.vercel.app/api/ml/callback` y scopes `offline_access read write`.
   Verificado: la URL de autorización sale con el `redirect_uri` exacto y PKCE, y
   `auth.mercadolibre.com.ar` acepta la solicitud (302 al login de ML).

El PAT de Supabase disponible lee la config pero no puede escribirla
(`auth_config_write`); por eso el punto 1 se cargó desde el dashboard.

### API cloud en Vercel (proyecto `api-solva`)

El API usa el **framework Hono de Vercel** (`apps/cloud/vercel.json`). El entry
`apps/cloud/src/index.ts` exporta la app por default y sólo abre un puerto si
`VERCEL !== '1'`; en Vercel cada ruta corre como Function con Fluid compute.

1. Proyecto con **Root Directory** `apps/cloud` y framework `hono`.
2. Cargar las variables de la sección 3 (las secretas como *Encrypted*).
   `PUBLIC_BASE_URL` y `ML_REDIRECT_URI` usan el dominio del API.
3. Deploy con `vercel deploy --prod` desde la raíz del repo, o push si el
   proyecto está conectado a GitHub.
4. Verificar `GET https://api-solva.vercel.app/health`.

Refresco y SSE en Vercel: `/cuenta` usa polling HTTP cada 30 s con la pestaña
visible, por lo que opera sin fricción sobre Functions en plan Hobby. Si otro
cliente consume `GET /api/events` (SSE), en Hobby cada request corta a los 60 s
y debe reconectar pidiendo un ticket HMAC nuevo; para streams largos hace falta
Pro o el Dockerfile en Railway/Render.

Local o contenedor:

```bash
pnpm --filter @solva/cloud build
node apps/cloud/dist/index.js      # local, con apps/cloud/.env
```

Docker (desde la raíz del monorepo):

```bash
docker build -f apps/cloud/Dockerfile -t solva-cloud .
docker run --rm -p 3457:3457 --env-file apps/cloud/.env solva-cloud
```

En Railway/Render: nuevo servicio con Dockerfile `apps/cloud/Dockerfile`, health
check `/health`, y las variables de la sección 3. La URL pública debe coincidir
con `ML_REDIRECT_URI` y con `VITE_CLOUD_API_BASE`.

### Web App

En Vercel (proyecto `app-solva`, Root Directory `apps/web`): cargar las tres
`VITE_*` y redeploy.

```bash
pnpm --filter @solva/web build
```

## 8. Pruebas

```bash
pnpm --filter @solva/cloud verify      # gate completo: shared build + typecheck + build + vitest
pnpm --filter @solva/cloud test        # crypto, OAuth/PKCE, refresh rotation, guardrails, sync, health
pnpm typecheck
pnpm test                              # todos los workspaces
pnpm --filter @solva/web build         # shared build + tsc --noEmit + vite build + check-build PWA
```

Los tests de OAuth usan un store y un `fetch` falsos: no tocan Mercado Libre.
El test de RLS es SQL (`supabase/tests/rls_isolation.sql`) y se corre contra la
base real.

## 9. Demo (2 minutos)

1. Abrir `https://app-solva.vercel.app/cuenta`.
2. Escribir el email → abrir el magic link en el mismo navegador.
3. Tocar **Conectar Mercado Libre** → autorizar en ML → volver a `/cuenta`.
4. La página sincroniza sola: se ven publicaciones, precios, estado y preguntas.
5. Responder una pregunta: si el texto tiene teléfono/email/link, el API lo
   bloquea con `contact_leak` y no llama a ML.
6. Cerrar sesión y entrar con otro email: ese usuario ve **otro** tenant, sin
   datos del primero.

## 10. Alcance actual (`/` vs `/cuenta`) y límites del MVP

### Qué hace cada ruta en `apps/web`

- **`/` (pantalla principal de la Web App / PWA):** experiencia local/demo de
  escaneo de habitación (foto o cámara), detección y recortes de objetos,
  comparación de neto entre canales y bandeja de ensayo (o conectada al servidor
  local `apps/server` en `127.0.0.1:3456`). Corre sobre su propio store en el
  navegador y **no** lee ni escribe datos del tenant en Supabase.
- **`/cuenta` (cuenta cloud multi-tenant):** experiencia online autenticada con
  Supabase Auth (magic link) contra `apps/cloud`. Permite que la persona titular
  (`owner`) conecte o desconecte su cuenta real de Mercado Libre, sincronice
  publicaciones y preguntas reales (`POST /api/ml/sync`, con avisos claros ante
  fallos o sincronizaciones parciales `partial`/`errors`), mantenga la vista al
  día con polling cada 30 s cuando la pestaña está visible y responda preguntas
  reales pasando por el filtro anti-ban (`detectAllContactLeaks`). No incluye
  todavía el flujo de cámara, escaneo ni subida de recortes.

### Otros límites conocidos

- Sync on-demand + polling de lectura cada 30 s en `/cuenta` (no hay worker ni
  webhook 24/7 en cloud). Para producción: cola + webhook de ML con validación
  de origen.
- Publicar desde `apps/cloud` (`POST /api/items/:id/publish`) exige una foto
  pública `https`; el flujo de escaneo y recortes sigue en `/` (modo
  local/Deska).
- Sin rate limiting por usuario todavía; ML ya impone sus límites y el cliente
  mapea `429`.
- El proyecto dedicado **Solva** ya está separado de Bystro. El schema `solva`
  del proyecto Bystro quedó como fallback vacío; no se borró. Si se retira, hay
  que confirmarlo con el dueño de Bystro.

## 11. Troubleshooting

| Síntoma | Causa probable |
| --- | --- |
| `PGRST106: The schema must be one of the following` | Falta `solva` en Exposed schemas; correr la migración de exposure o agregarlo en el dashboard. |
| `permission denied for table ml_connections` con service role | `SUPABASE_SERVICE_ROLE_KEY` es en realidad la anon key. |
| `invalid_state` al volver de ML | El redirect no coincide exacto o pasaron más de 10 min. |
| `ml_token_expired` al sincronizar | Refresh revocado/vencido; Reconectar. |
| Magic link vuelve a `/` | Falta `/cuenta` en Redirect URLs de Supabase Auth. |
| `relation "solva..." does not exist` | No se aplicaron las migraciones. |
