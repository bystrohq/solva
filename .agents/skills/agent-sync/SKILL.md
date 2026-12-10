---
name: agent-sync
description: Coordina a los dos orquestadores que trabajan en paralelo en VendeTodo usando GitHub como bus (Opción 1). Úsala al empezar una sesión, antes de abrir o mergear un PR, cuando necesites algo del otro lado, o cuando el contrato compartido deba cambiar. Define fronteras de archivos, labels, ramas y el formato exacto de los mensajes.
---

# Agent Sync — Opción 1 (GitHub Agent Bus)

Dos orquestadores, un repo, cero archivos de estado compartidos. Todo se habla por
issues de GitHub con `gh`. Un `handoff.md` compartido es un conflicto de merge esperando
a pasar: no existe.

## 1. Fronteras (no negociables)

| Orquestador 1 — panel | Orquestador 2 — servidor |
| --- | --- |
| `apps/deska-panel/**` | `apps/server/**` |
| `docs/INSTALL_DESKA.md` | `packages/shared/**` |
| `docs/DEMO_SCRIPT.md` | `docs/SECURITY.md` |
| | `docs/CONTRACT.md` (sólo aditivo) |

Neutrales (sólo con issue `agent-sync` y aviso): `AGENTS.md`, `README.md`,
`.github/**`, `scripts/**`.

Reglas:

- No editar archivos del otro lado, ni “una línea”, ni un typo. Si hace falta: issue.
- `apps/deska-panel/panel.json` es de Orq 1, pero su `agent.actions` espeja
  `packages/shared/src/deska-actions.ts` (Orq 2). Si Orq 2 cambia una acción: issue
  `contract-change` → PR → Orq 1 sincroniza el manifest. `pnpm check:panel` falla con drift.
- Un PR que cruza la frontera se cierra sin revisar.

## 2. Rutina de inicio de sesión (2 minutos)

```bash
git switch main && git pull --ff-only origin main
gh issue list --label agent-sync --state open
gh issue list --label blocker --state open
gh pr list --state open
```

Leé el issue de estado del otro. Si hay un `blocker` abierto que te toca, es lo primero.
Después elegí tu tarea y creá la rama.

## 3. Issues fijos de estado

Cada orquestador mantiene **uno** abierto, creado una sola vez:

```bash
gh issue create --label agent-sync \
  --title "[Orq 1] Estado del panel" \
  --body "Bitácora del panel. Comentarios = avances. No borrar."

gh issue create --label agent-sync \
  --title "[Orq 2] Estado del servidor" \
  --body "Bitácora del servidor. Comentarios = avances. No borrar."
```

Formato del comentario (corto; nadie lee novelas):

```bash
gh issue comment <N> --body "Estado: verde
Hecho:
- Panel carga snapshot y SSE en modo local
- 6 acciones MCP responden con Try an action
Siguiente:
- Bloqueo de contacto en la UI
Bloqueos: ninguno
Archivos: apps/deska-panel/src/**, panel.json"
```

`Estado`: `verde` (avanza), `amarillo` (avanza lento / depende del otro), `rojo` (frenado).
Comentar en cada hito, no cada 10 minutos.

## 4. Bloqueos

```bash
gh issue create --label blocker \
  --title "Bloqueo: el panel no recibe question:received" \
  --body "Contexto: …
Qué probé: …
Qué necesito: …
Para cuándo: hoy 20:00"
```

- Título con el síntoma, no con la solución.
- Incluir el comando exacto que falla y el error literal.
- Al resolverlo: comentar la causa y cerrar con `gh issue close <N>`.
- Un bloqueo no se resuelve tocando archivos del otro. Se resuelve pidiendo.

## 5. Cambios de contrato

```bash
gh issue create --label contract-change \
  --title "Cambio: agregar size a EvaluationResult" \
  --body "Por qué: …
Forma nueva: campo opcional \`size\`
Compatibilidad: aditivo, no rompe v1
Afecta: shared, server, panel.json"
```

- **Aditivo o nada.** Campo nuevo opcional. Renombrar o borrar = v2 y OK explícito del otro.
- El PR del cambio lleva el label y referencia el issue (`Closes #N`).
- Quien consume el contrato actualiza su lado en un PR posterior, no en el mismo.

## 6. Ramas, commits y PRs

```bash
# Orq 1                          # Orq 2
feat/panel-<slug>                feat/server-<slug>
fix/panel-<slug>                 fix/server-<slug>
chore/panel-<slug>               chore/server-<slug>
```

Flujo completo:

```bash
git switch main && git pull --ff-only origin main
git switch -c feat/panel-question-inbox

# ... trabajo ...

pnpm typecheck && pnpm test
pnpm build:panel && pnpm check:panel     # si tocaste el panel

git add -A
git commit -m "feat(panel): bandeja de preguntas con anti-ban"
git push -u origin feat/panel-question-inbox

gh pr create --base main --title "feat(panel): bandeja de preguntas con anti-ban" \
  --body "Qué: bandeja con borrador y bloqueo de contacto.
Por qué: la demo necesita mostrar el anti-ban en vivo.
Cómo lo probé: pnpm check:panel + Try an action stage_answer con teléfono.
Riesgo: bajo."

gh pr merge --squash --delete-branch
```

Reglas:

- Un PR = un entregable. Si el diff tiene 30 archivos, partilo.
- Antes de mergear: `gh pr checks` y, si el otro ya mergeó, `git pull --rebase origin main`.
- Commits convencionales: `feat(panel):`, `fix(server):`, `chore:`, `docs:`.
- Nunca push directo a `main`.
- Después del merge: `git switch main && git pull --ff-only` y borrar la rama local.

## 7. Prevención de conflictos

- Pull antes de empezar y antes de pushear. Siempre.
- Si dos PRs tocan el mismo archivo neutral: el segundo rebasea y pide review al primero.
- `packages/shared` sólo lo toca Orq 2; Orq 1 nunca lo abre para “arreglar un tipo”.
- `panel.json` sólo lo toca Orq 1; Orq 2 propone vía issue.
- Si el conflicto es en un archivo generado (`pnpm-lock.yaml`), se resuelve regenerando:
  `git checkout --theirs pnpm-lock.yaml && pnpm install`.

## 8. Cierre de sesión

```bash
gh issue comment <N> --body "Estado: verde
Hecho: …
Siguiente (para quien siga): …
Comandos: pnpm dev:server / pnpm dev:panel
Riesgos: …"
```

- Dejar `main` verde y la rama propia mergeada o pusheada.
- No dejar procesos corriendo (server, Vite) si no van a usarse.
- Si queda algo a medias, decirlo en el issue con el archivo y la línea exacta.

## 9. Anti-patrones

| Anti-patrón | Por qué duele |
| --- | --- |
| “Lo arreglo rápido en el archivo del otro” | Conflicto + frontera rota. |
| `git push --force` a una rama compartida | Borra el trabajo del otro. |
| PR gigante al final del día | Nadie lo puede revisar ni mergear. |
| Silencio + suposición | El otro construye sobre algo que no existe. |
| Issue sin comando ni error | El otro no puede reproducir. |
| Mergear con checks rojos | El problema aparece en la demo, no en el PR. |
| Editar `pnpm-lock.yaml` a mano | Se rompe la instalación de los dos. |
