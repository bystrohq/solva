# Supabase · Solva cloud

- Proyecto: **Bystro** (`zculmnextunpdepjezfl`, `sa-east-1`).
- Schema: **`solva`** (aislado de `app`, que es de Bystro).
- Migraciones: [`migrations/`](migrations/).
- Test de RLS: [`tests/rls_isolation.sql`](tests/rls_isolation.sql).
- Tipos generados: `apps/cloud/src/supabase-types.gen.ts`.

## Aplicar migraciones

En este proyecto compartido las migraciones se aplicaron con el **MCP de
Supabase**, que guarda la versión con la hora de aplicación. El historial remoto
no coincide con los timestamps de los archivos: **no usar `supabase db push`
contra `zculmnextunpdepjezfl`**. Aplicar cambios por MCP o pegando el SQL en el
SQL Editor, en orden (son idempotentes).

En un proyecto dedicado nuevo:

```bash
supabase link --project-ref <nuevo-ref>
supabase db push
```

`20261211000000_solva_exposure.sql` agrega `solva` a `pgrst.db_schemas`. Si el
dashboard lo pisa, agregalo en **Settings → API → Exposed schemas**:
`public, solva, graphql_public, storage`.

## Verificar aislamiento

```bash
psql "$DATABASE_URL" -f supabase/tests/rls_isolation.sql
# → RLS isolation OK
```

## Regenerar tipos

```bash
supabase gen types typescript --project-id zculmnextunpdepjezfl --schema solva \
  > apps/cloud/src/supabase-types.gen.ts
```

## Reglas

- `ml_connections` y `ml_oauth_states` no tienen grants para `anon` ni
  `authenticated`: sólo service role.
- Toda tabla de negocio tiene `tenant_id` + policy RLS por membresía.
- No crear tablas de Solva en `public` ni en `app`; todo va en `solva`.
- No commitear `.env`, claves ni el output de `supabase status`.
