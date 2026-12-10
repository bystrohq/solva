# Guion de demo — 2 minutos

Objetivo: que se entienda **una** idea, sin explicar arquitectura.

> VendeTodo convierte una habitación en publicaciones de Mercado Libre, con precios que
> saben cuánto se queda ML — y con una persona aprobando lo que se manda.

## Antes de subir (10 min antes)

```bash
pnpm dev:server        # terminal 1
pnpm dev:panel         # terminal 2
```

- [ ] Deska abierto con el panel en modo **A** (localhost) y datos visibles.
- [ ] Panel en modo **B** cargado (`dist/`) en otro tab del canvas, por si piden ver el MCP.
- [ ] `/health` responde `1.0.0`.
- [ ] Terminal 3 lista con el comando de pregunta simulada (fallback de ML).
- [ ] Zoom del canvas al 100 %, panel seleccionado, notificaciones de macOS/Windows en silencio.
- [ ] Fuente grande: el panel a ~900 px de ancho.

## 0:00 — El problema (15 s)

> “Todos tenemos cosas para vender. Publicarlas bien lleva una hora por objeto: precio,
> fotos, categoría, atributos. Y si lo hacés mal, Mercado Libre se queda una parte que no
> esperabas.”

Señalá la sala en el panel.

## 0:15 — Escanear (25 s)

1. Mostrá la lista de ítems: “Sillón, bici, cafetera, auriculares, lámpara”.
2. Click en **Sillón**.
3. “Esto salió de una foto del living. Cada objeto tiene su caja, su estado y su precio.”

Si preguntan por la foto: “El escaneo es `POST /api/scan-room`; el modelo devuelve bounding
boxes normalizadas. En la demo el snapshot ya está cargado para no depender del wifi.”

## 0:40 — La tasación (30 s) ← el momento clave

1. Señalá el precio grande: **$262.400 sugerido** (lista $320.000).
2. Recorré las líneas: comisión 13 %, cuotas 6 %, envío grande $12.500.
3. Señalá el **Neto por unidad: $246.700**.

> “Nadie más te muestra el neto. Acá está el costo real de vender en ML, y el piso de
> negociación sale de este número, no del precio de lista.”

4. Señalá **Publicar en ML** (no lo clickees hasta que ML esté conectado): “Este botón lo
   aprieta el agente.”

## 1:10 — La pregunta (30 s) ← el segundo momento

1. Llega una pregunta: “¿Hacés envío a Córdoba?” (o disparala con el comando de abajo).
2. Click **Responder**, escribí: `Te paso mi número 11 5555 1234 y coordinamos`.
3. **Enter** → el panel la bloquea en rojo: *Bloqueado (phone)*.

> “Mercado Libre te puede banear por sacar la conversación del marketplace. El filtro corre
> en el servidor antes de enviar, no en el navegador.”

4. Borrá y escribí: `Sí, hacemos envíos a Córdoba. Llega en 3 días hábiles.` → enviar.

## 1:40 — Cierre (20 s)

Cambiá al panel en modo **B** (carpeta cargada):

> “Y todo esto es un panel de Deska: tiene su propio MCP con seis acciones. Cualquier agente
> puede leer la sala, aplicar una tasación o preparar una respuesta — el panel responde
> aunque no esté abierto.”

Cerrá con:

> “VendeTodo: de una foto a una venta, sin regalar el margen.”

## Fallbacks

| Si falla… | Hacé esto |
| --- | --- |
| ML no autoriza | Modo demo: los datos vienen del snapshot; no menciones OAuth. |
| No llega la pregunta | Terminal 3: `curl -X POST http://127.0.0.1:3456/api/dev/simulate-question -H "content-type: application/json" -d '{"itemId":"itm-sillon","text":"¿Hacés envío a Córdoba?"}'` |
| El server no arranca | Panel modo B: los ítems están en `deska.storage`, la demo sigue. |
| Toca Publicar y da “pendiente” | Es el stub hasta que ML esté conectado. Seguí con la pregunta. |
| El panel no carga | Abrí `apps/deska-panel/dist/index.html` en el navegador: modo mock con datos. No muestra MCP ni SSE. |
| Sobre de tiempo | Salteá la publicación. Tasación → anti-ban → cierre. |

## Frases que NO decir

- “Es un hackathon, está medio roto.” (Nunca. Mostrá lo que anda.)
- “Usamos IA para todo.” (Decí qué hace el agente y qué decide la persona.)
- “Los precios son inventados.” (Son estimaciones configurables; el neto es la cuenta real de la tabla.)

## Comandos de emergencia

```bash
curl http://127.0.0.1:3456/health
curl -X POST http://127.0.0.1:3456/api/dev/simulate-question \
  -H "content-type: application/json" \
  -d '{"itemId":"itm-sillon","text":"¿Sigue disponible?"}'
pnpm --filter @vendetodo/panel build   # si hay que rearmar dist en vivo
```
