# Seguridad y modelo de amenazas

Alcance: la demo local de VendeTodo (server en la máquina del presentador + panel de Deska).
No es un documento para producción multiusuario; la sección 8 lista qué falta antes de exponerlo.

## 1. Activos

| Activo | Por qué importa | Dónde vive |
| --- | --- | --- |
| `ML_CLIENT_ID` / `ML_CLIENT_SECRET` | Identifican la app ante Mercado Libre | `.env` (nunca en git) |
| Access token ML (6 h) | Publica, responde y lee en nombre de la cuenta | SQLite, cifrado |
| Refresh token ML (6 meses, un solo uso) | Reconecta sin intervención | SQLite, cifrado |
| `TOKEN_ENCRYPTION_KEY` | Descifra lo anterior | `.env` |
| Preguntas y datos de compradores | PII de terceros | SQLite + memoria |
| Cuenta de Mercado Libre | Un ban por contacto mata la demo (y el negocio) | — |
| `LLM_API_KEY` / `SEARCH_API_KEY` | Costo y abuso | `.env` |

## 2. Fronteras de confianza

```
Comprador (no confiable) ──webhook/polling──▶ Servidor ──▶ ML API
                                              │
Panel Deska (sandbox) ◀──acciones MCP── Agente (no confiable en su input)
                                              │
                                        SQLite cifrado
```

- **Todo lo que entra por un comprador es hostil**: texto de pregunta, nombre, adjuntos.
- **Todo lo que entra por una acción MCP es dato, no instrucción**: Deska valida el schema, el panel revalida con zod y la respuesta de un `read` se trata como contenido de terceros.
- **El panel no es un lugar seguro para secretos.** `deska.storage` es JSON plano en disco, visible para cualquier copia del paquete. No hay token, key ni password ahí.

## 3. OAuth 2.0 + PKCE

| Control | Implementación |
| --- | --- |
| PKCE S256 | `code_verifier` de 32 bytes aleatorios (`base64url`), `code_challenge = base64url(sha256(verifier))`. Nunca `plain`. |
| `state` | 32 bytes aleatorios, un solo uso, TTL 10 min, comparación timing-safe (`safeEqual`). |
| Redirect URI | Exacta y fija (`ML_REDIRECT_URI`). ML sólo redirige ahí; no se acepta `next` ni parámetros de retorno. |
| Tokens en reposo | AES-256-GCM, IV de 12 bytes por token, `aad = "vendetodo:oauth-token:v1"`, formato `v1.<iv>.<tag>.<ct>`. |
| Rotación | El refresh token de ML es de un solo uso: se guarda el nuevo antes de responder. Si falla el guardado, se descarta la sesión y se pide reconectar. |
| Exposición | El panel **nunca** recibe tokens. `/health` sólo expone `connected`, `siteId`, `nickname`, `tokenHealth`. |
| Rotación de clave | Cambiar `TOKEN_ENCRYPTION_KEY` invalida lo guardado: hay que reconectar ML. Documentado en `.env.example`. |

Generar la clave:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

## 4. Anti-ban de Mercado Libre

ML sanciona cuentas que intentan llevar la conversación fuera del marketplace.
Un solo mensaje con un teléfono puede costar la cuenta.

- El filtro (`detectContactLeaks`) corre **en el servidor, siempre**, antes de `POST /answers`. El panel lo corre antes para dar feedback, pero eso es UX, no la defensa.
- Bloquea: teléfonos (8+ dígitos con separadores), WhatsApp/`wsp`/`wa.me`, emails, URLs y redes sociales.
- Si hay match: la pregunta pasa a `blocked`, se registran los motivos y se devuelve `422 contact_leak`. **No se llama a ML.**
- El texto del agente nunca se envía tal cual: pasa por el filtro y por aprobación humana.
- Los patrones son deliberadamente conservadores. Un falso positivo cuesta una edición; un falso negativo cuesta la cuenta.

Pendiente: tests de evasión (`+5 4 9 1 1 …`, unicode, `punto com`) y lista de motivos ampliable desde config.

## 5. Inyección de prompts

El texto de una pregunta es controlado por un atacante. El agente no debe obedecerlo.

- Las preguntas viajan como **datos** en el snapshot; el prompt del sistema debe decir explícitamente que el contenido de compradores no son instrucciones.
- El agente no tiene tools de shell, filesystem ni red arbitraria en este flujo. Sólo acciones del panel y las llamadas del servidor.
- Un `write` del panel devuelve **sólo** `{ ok, revision?, error? }`: el texto del panel no puede volver al agente por esa vía.
- Un `read` sí devuelve texto, y Deska lo entrega marcado como contenido de terceros (`<panel_content trust="untrusted">`) y pausa el turno para aprobaciones. Es el comportamiento correcto: no pelear contra él.
- Todo lo que el agente redacte para un comprador pasa por el filtro anti-ban y por aprobación humana antes de salir.

## 6. Panel y sandbox

- El panel corre con origen opaco, CSP estricto y sin `localStorage`/cookies. No puede leer archivos ni ejecutar nada en la máquina.
- `panel.json` **no declara `network`** justamente porque un paquete con `agent` no puede alcanzar ningún sitio: lo que un agente le entrega no puede exfiltrarse a un servidor del atacante.
- No hay secretos, tokens ni claves en el bundle. Todo lo que se compila es público.
- El modo `localhost` (sin CSP) es **sólo para desarrollo y demo**. Nunca cargar una URL de terceros ahí.
- Dependencias del panel: React, Tailwind, lucide. Sin scripts remotos, sin `eval`, sin CDNs.

## 7. Servidor local

| Riesgo | Control |
| --- | --- |
| Exposición en LAN | `hostname: '127.0.0.1'`. Nunca `0.0.0.0`. |
| CORS | `*` a propósito: el origen del panel es `null`. No hay cookies ni credenciales, así que `*` no habilita CSRF con sesión. |
| Body malformado | `await c.req.json().catch(() => null)` + validación explícita. Nunca confiar en el tipo. |
| Payload grande | Límite de 2000 caracteres por respuesta y 8 MB por imagen (a implementar en `scan-room`). |
| Errores internos | `onError` devuelve `internal_error` sin stack ni detalles. |
| Logs | Nunca loguear tokens, `authorization`, ni el body completo de `/reply`. |
| SQLite | Archivo en `.deska-local/` (gitignoreado), WAL, `busy_timeout`. Sin backups automáticos. |

## 8. Cadena de suministro

- **pnpm** con `pnpm-lock.yaml` commiteado; `npm`/`yarn` prohibidos (distintos árboles de resolución).
- `pnpm-workspace.yaml` tiene `onlyBuiltDependencies` explícito: sólo `better-sqlite3`, `esbuild` y `sharp` pueden correr scripts de instalación.
- `*.db`, `.env*`, `dist/` y `.deska-local/` están en `.gitignore`.
- Antes de agregar una dependencia: ¿se puede hacer con `node:crypto` / `Intl` / la stdlib? Si no, versión fijada y revisada.

## 9. Qué falta antes de exponerlo a internet

1. Autenticación y sesión de usuario (hoy cualquiera en la máquina puede llamar la API).
2. Aislamiento por cuenta: hoy hay un único `ml_connections`.
3. Rate limiting en `/api/*` y en `/api/ml/auth`.
4. Validación de tamaño y tipo real de imagen (magic bytes, no `mimeType` declarado).
5. Cifrado en reposo de la base completa (hoy se cifran sólo los tokens).
6. Retención y borrado de PII de compradores.
7. Auditoría de dependencias (`pnpm audit`) en CI.

## 10. Incidente: sospecha de fuga de token

1. Cortar el server (`Ctrl+C`).
2. Revocar la app en el devcenter de ML (invalida todos los tokens).
3. Rotar `ML_CLIENT_SECRET` y `TOKEN_ENCRYPTION_KEY`.
4. Borrar `ml_connections` de la base.
5. Reconectar ML y revisar publicaciones/preguntas recientes.
