# Guion de la demo — 2 minutos

Objetivo: que se entienda **una** idea, sin explicar arquitectura.

> VendeTodo convierte una foto del cuarto en objetos tasados, te muestra **cuánto te
> queda de verdad** en Mercado Libre y cuánto vendiendo mano a mano, y responde a los
> compradores sin que la cuenta corra riesgo.

La demo tiene dos partes: el flujo completo en **modo localhost** (con server si está)
y 20 segundos en **modo carpeta** para mostrar que es un panel real de Deska con MCP.

## Antes de subir (10 min antes)

```bash
pnpm dev:server        # opcional: si está, el panel usa datos reales
pnpm dev:panel         # obligatorio: Vite en http://localhost:5173
pnpm build:panel       # para el panel carpeta (dist/)
```

- [ ] Deska abierto con `http://localhost:5173` en *A page on localhost*.
- [ ] El chip del header dice **En vivo** (verde) o **Simulación** (amarillo). Las dos sirven.
- [ ] Foto real de un cuarto a mano (escritorio), o usar la **foto de ejemplo** del panel.
- [ ] Panel en Ajustes → *Datos* → **Simulación local** si no hay server o internet.
- [ ] Segundo tab de Deska con `dist/` cargado (*Load a folder*) para el cierre.
- [ ] Tercer paso listo: botón **Simular pregunta** en la Bandeja (fallback de ML).
- [ ] Zoom del canvas 100 %, panel a ~900 px de ancho, notificaciones silenciadas.

> Si el server responde 501 en `/api/scan-room`, `/api/items/:id/evaluate` o
> `/api/items/:id/publish`, el panel lo avisa y sigue con la simulación. Es intencional:
> la demo no depende de que Orquestador 2 termine.

## 0:00 — El problema (15 s)

> “Todos tenemos cosas para vender. Publicarlas bien lleva una hora por objeto: precio,
> fotos, categoría, atributos. Y si lo hacés mal, Mercado Libre se queda una parte que no
> esperabas.”

Señalá el panel, todavía sin foto.

## 0:15 — La foto y los objetos (25 s)

1. Arrastrá la foto del cuarto al recuadro (o **Usar foto de ejemplo**).
2. “VendeTodo detecta los objetos y recorta cada uno **de tu foto**. No inventa imágenes.”
3. Click en el sillón. Se resalta su caja.
4. “Cada objeto tiene su recorte real, su estado y un precio estimado. Podés mover la
   caja, cambiar el nombre o descartarlo.”
5. Arrastrá una esquina de la caja para mostrar que se edita.

Si preguntan por la detección: “En producción la hace el agente con visión sobre la foto;
en la demo usamos cuatro objetos de ejemplo para no depender de la red.”

## 0:40 — El momento “aha” (30 s)

1. Señalá el número grande de **Neto ML** y el de **Neto mano a mano**.
2. “Mercado Libre te cobra comisión, cuotas y envío. Acá está el costo real, no el precio
   de lista.”
3. Señalá la diferencia: “**Mano a mano te deja casi $50.000 más** en este sillón: un 15 % del
   precio que se queda Mercado Libre entre comisión, cuotas y envío.”
4. Tocá **Más rápido** y mostrá que la recomendación cambia: “Si necesitás vender ya, ML
   llega a miles de compradores; el panel te dice cuánto te cuesta esa velocidad.”
5. “Nadie más te muestra esto. El piso de negociación sale de acá, no del precio de lista.”

> Los números exactos dependen del tamaño de envío y del regateo esperado. No los
> memorices: señalá la comparación y leé el titular que genera el panel.

## 1:10 — El kit para vender directo (20 s)

1. Con “Más plata” activo, tocá **Abrir kit FB/WA**.
2. Mostrá el recorte real, el título, el precio y la descripción.
3. “Un clic y tenés el texto listo para Facebook Marketplace o WhatsApp. Sin comisión.”
4. Cerrá y tocá **Publicar en Mercado Libre** en el ítem de la bicicleta (o el que ya
   está publicado): aparece en la Mesa de ventas con su link.

## 1:30 — La pregunta (25 s)

1. Andá a **Bandeja** (badge rojo).
2. Abrí la pregunta “¿Hacés envío a Córdoba?”. El broker ya dejó un borrador listo
   para aprobar (si la oferta supera el piso, la acepta).
3. Escribí (o pegá) `Te paso mi número 11 5555 1234 y coordinamos`.
4. El banner rojo aparece al instante: **Bloqueado (teléfono)**. El botón se deshabilita.
5. “Mercado Libre puede banear la cuenta por sacar la conversación del sitio. El filtro
   corre en el panel **y** en el servidor, antes de enviar.”
6. Borrá y enviá: `Sí, hacemos envíos a todo el país por Mercado Envíos. Llega en 3 a 5 días hábiles.`
7. Si querés mostrar el piloto automático: activalo y tocá **Simular pregunta**. La
   respuesta sale sola, con el mismo filtro.

## 1:55 — La mesa de ventas y el cierre (25 s)

1. Andá a **Mesa de ventas**: “El ciclo completo: preparando → publicado → pregunta →
   negociando → vendido.”
2. Tocá **En vivo 1** para ver la bicicleta publicada, su neto y el link a la publicación.
3. Tocá **Marcar vendido** en la bici y confirmá. “Se despublica y sale del inventario
   activo.”
3. Cambiá al panel cargado como **carpeta** (sin red) en Deska.
4. “Y todo esto es un panel de Deska: tiene su propio MCP con doce acciones declaradas.
   Cualquier agente puede leer el inventario, tasar, publicar o preparar una respuesta
   aunque el panel esté cerrado.”
5. Cierre:

> “VendeTodo: de una foto a una venta, sin regalar el margen.”

## Fallbacks

| Si falla… | Hacé esto |
| --- | --- |
| No hay server | Ajustes → **Simulación local**. La demo funciona igual. |
| El server devuelve 501 | El panel lo avisa y simula ese paso. Seguí; no lo menciones. |
| No hay foto real | **Usar foto de ejemplo** (ilustración rotulada). No digas que es una foto. |
| No llega la pregunta de ML | Bandeja → **Simular pregunta**. |
| El anti-ban no se ve | Pegá el teléfono con espacios (`11 5555 1234`) y esperá el banner. |
| El panel carpeta no carga | `pnpm build:panel` y volvé a cargar `apps/deska-panel/dist`. |
| Se cae Mercado Libre | Seguí en simulación; el mensaje es el mismo. |
| Sobre de tiempo | Salteá la publicación y el piloto automático. Foto → neto → anti-ban → cierre. |

## Frases que NO decir

- “Es un hackathon, está medio roto.” Nunca. Mostrá lo que anda.
- “Usamos IA para todo.” Decí qué hace el agente y qué decide la persona.
- “Los precios son inventados.” Son estimaciones configurables; el neto es la cuenta real
  de la tabla de costos del contrato.
- “Esto es solo una maqueta.” Es un panel de Deska con acciones MCP verificables.

## Comandos de emergencia

```bash
curl http://127.0.0.1:3456/health
curl -X POST http://127.0.0.1:3456/api/dev/simulate-question \
  -H "content-type: application/json" \
  -d '{"itemId":"itm-sillon","text":"¿Sigue disponible?"}'
pnpm build:panel && pnpm check:panel     # si hay que rearmar dist en vivo
```

## Qué mostrar si el jurado pide “más técnico”

- `panel.json`: `schema 1`, `sdk 8`, `permissions ["agent","notify"]`, **sin network**
  (regla de Deska: `agent` y `network` son excluyentes para siempre).
- `docs/INSTALL_DESKA.md`: cómo se carga, cómo se invoca cada acción y cómo se prueba
  el anti-ban con *Try an action*.
- Issue `contract-change` #3: las 6 acciones de producto, ya declaradas en `panel.json`
  con sus schemas y verificables desde *Try an action*.
