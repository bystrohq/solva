# Guion de la demo — 2 minutos

Objetivo: que se entienda **una** idea clara, sin explicar arquitectura ni jerga técnica.

> Solva convierte una foto del cuarto en una tienda armada: detecta cada objeto, busca
> comparables reales, calcula **cuánto te queda de verdad** en Mercado Libre vs mano a
> mano, publica lo recomendado y negocia con compradores sin poner en riesgo tu cuenta.

La demo corre en dos partes: flujo en vivo en **modo localhost** (conectado al servidor)
y un cierre de 15 segundos en **Deska carpeta** para mostrar que es un panel nativo con
12 acciones MCP verificables.

## Antes de subir (10 min antes)

```bash
pnpm dev:server        # API en http://127.0.0.1:3456 (IA + comparables + ML + SSE)
pnpm dev:panel         # Vite en http://localhost:5173
pnpm build:panel       # genera apps/deska-panel/dist para el cierre en carpeta
```

> **Nota Windows (puerto 3456 / 3999):** si en Windows el puerto `3456` ya está ocupado o
> reservado, levantá el servidor con `PORT=3999` y el panel con
> `VITE_API_BASE=http://localhost:3999` (en PowerShell:
> `$env:PORT=3999; pnpm dev:server` y `$env:VITE_API_BASE='http://localhost:3999'; pnpm dev:panel`).

- [ ] Deska abierto con `http://localhost:5173` en *A page on localhost* y estado **En vivo** (verde).
- [ ] Foto real de una habitación/escritorio lista (o cámara web habilitada).
- [ ] Segundo tab de Deska con `apps/deska-panel/dist` cargado vía *Load a folder* para el cierre MCP.
- [ ] Zoom del canvas al 100 %, panel a ~900 px de ancho, notificaciones del sistema silenciadas.

## 0:00 — El problema (15 s)

> “Todos tenemos cosas sin usar en casa. Venderlas bien lleva horas: investigar precios,
> recortar fotos, calcular comisiones, publicar y responder preguntas. Y si calculás mal,
> Mercado Libre se queda una parte grande que no habías visto.”

Señalá el panel listo para recibir una foto o abrir la cámara.

## 0:15 — Foto o cámara y pipeline de agentes (25 s)

1. Arrastrá una foto real del cuarto (o tocá **Cámara en vivo** para capturar directo).
2. Señalá la barra superior del **Equipo de agentes** avanzando sola:
   **Visión y recortes → Comparables web → Neto ML vs Mano a mano → Listo para publicar**.
3. “Solva detecta cada objeto, lo recorta **de tu propia foto** sin inventar imágenes y
   dispara el equipo de agentes para tasar automáticamente.”
4. Tocá un objeto detectado y arrastrá ligeramente una esquina de su caja para mostrar que
   el usuario siempre tiene control sobre el recorte, el nombre y el estado.

## 0:40 — El momento “aha”: comparables reales y neto por canal (30 s)

1. Señalá los chips del comparador: **Comparables web (N)** y **Costos confirmados por ML**
   (o *Tabla oficial ML*).
2. Mostrá la lista de **Comparables encontrados** con precios reales y abrí **Cómo se calcula**
   para ver el desglose de comisión, cuotas, envío y embalaje.
3. Compará los dos números grandes: **Mercado Libre** vs **Mano a mano**.
4. “Nadie más te muestra cuánto te queda en el bolsillo de verdad. Si tocás **Más rápido**,
   la recomendación cambia y te dice exactamente cuánto te cuesta ganar velocidad en ML.”

> Leé el titular que genera el panel en vivo en vez de memorizar cifras exactas.

## 1:10 — Tienda armada: Publicar recomendados y Kit FB/WA (20 s)

1. En un objeto donde conviene mano a mano, tocá **Kit FB/WA** y mostrá el recorte real +
   texto listo para copiar a Facebook Marketplace o WhatsApp.
2. Cerrá el kit y pasá a la pestaña **Ventas**.
3. Señalá el bloque **Tienda armada** con el neto estimado total y tocá
   **Publicar recomendados en ML (N)** para publicar en lote los ítems recomendados.
4. “En un clic publicás en Mercado Libre solo lo que conviene, y lo demás ya tiene su kit
   directo.”

## 1:30 — Bandeja: Negociador anti-ban y reglas editables (25 s)

1. Pasá a **Bandeja** (badge con preguntas abiertas; si no llegó una en vivo, tocá
   **Simular pregunta**).
2. Señalá **Propuesta del agente negociador** con el chip verde **Verificado anti-ban**.
3. Probá pegar en el editor: `Te paso mi número 11 5555 1234 y arreglamos`.
4. Al instante aparece el bloqueo rojo (**teléfono**) y se deshabilita el envío:
   “Mercado Libre sanciona la cuenta si sacás la charla del sitio. Solva bloquea teléfonos,
   WhatsApp, links y evasiones tanto en el panel como en el servidor.”
5. Abrí **Ajustes → Reglas de negociación** (3 s): mostrá que el precio mínimo (piso),
   objetivo, descuento máximo y tono son editables en un clic.
6. Volvé a la propuesta verificada y tocá **Enviar**.

## 1:55 — Cierre en Deska carpeta con MCP (15 s)

1. Cambiá al tab de Deska con el panel cargado como **carpeta** (`apps/deska-panel/dist`).
2. Abrí **Try an action** y ejecutá `list_inventory_status` (o `stage_answer` con un teléfono
   para ver `{ ok: false, error: "invalid" }`).
3. Si hay tiempo: el agente ve la foto que subió la persona (`read_state`, `deska-file`),
   la detecta y devuelve la foto con sus cajas (`scan_room`, `deska-image`), sin red.
4. “Todo esto es un panel real de Deska con **12 acciones MCP** declaradas. Cualquier agente
   puede leer el inventario, tasar, publicar o preparar respuestas incluso con el panel cerrado.”
5. Aclaración: “Esta carpeta es la cabina del agente, no la versión standalone. El producto
   completo es la Web App, con red.”
6. Cierre:

> “Solva: de una foto a una tienda armada, sin regalar el margen.”

## Fallbacks (solo si algo externo falla)

| Si falla… | Hacé esto |
| --- | --- |
| Puerto `3456` ocupado en Windows | Usá `PORT=3999` en el servidor y `VITE_API_BASE=http://localhost:3999` en el panel. |
| Sin internet o sin servidor | Ajustes → **Simulación**. El flujo completo (pipeline, comparador, lote y anti-ban) sigue funcionando local. |
| Sin foto real a mano | Usá **Foto de ejemplo** como respaldo (aclarando que es una ilustración de prueba). |
| No entra pregunta real de ML | Bandeja → **Simular pregunta**. |
| El panel carpeta no carga | `pnpm build:panel` y volvé a cargar `apps/deska-panel/dist` (nunca la raíz). |
| Te quedás corto de tiempo | Foto → pipeline + neto ML vs Mano a mano → anti-ban → cierre MCP. |

## Comandos de emergencia

```bash
curl http://127.0.0.1:3456/health
curl -X POST http://127.0.0.1:3456/api/dev/simulate-question \
  -H "content-type: application/json" \
  -d '{"itemId":"itm-sillon","text":"¿Sigue disponible?"}'
pnpm build:panel && pnpm check:panel
```

## Si el jurado pide detalles técnicos

- `apps/deska-panel/panel.json`: `schema 1`, `sdk 8`, `permissions: ["agent", "notify"]`,
  sin `network` (regla de Deska: `agent` XOR `network`).
- `docs/INSTALL_DESKA.md`: instalación en Deska y verificación de las 12 acciones MCP.
- `docs/SECURITY.md`: cifrado AES-256-GCM de tokens en servidor, filtro anti-ban y aislamiento RLS en cloud.
