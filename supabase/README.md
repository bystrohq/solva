# Supabase · Solva cloud

- Proyecto: **Solva** (`xrcpnglnvkhhmkqaekwo`, org Solva, `sa-east-1`).
- Schema: **`solva`**.
- Migraciones: [`migrations/`](migrations/).
- Test de RLS: [`tests/rls_isolation.sql`](tests/rls_isolation.sql).
- Tipos generados: `apps/cloud/src/supabase-types.gen.ts`.

## Aplicar migraciones

Las migraciones se aplicaron al proyecto dedicado con la **Management API**
(`POST /v1/projects/xrcpnglnvkhhmkqaekwo/database/query`) porque la conexión
directa es IPv6-only y el CLI no la resuelve en este equipo. Para cambios
futuros: Management API o SQL Editor del dashboard, en orden (son idempotentes).
Si hay pooler/directo disponible:

```bash
supabase link --project-ref xrcpnglnvkhhmkqaekwo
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
supabase gen types typescript --project-id xrcpnglnvkhhmkqaekwo --schema solva \
  > apps/cloud/src/supabase-types.gen.ts
```

## Reglas

- `ml_connections` y `ml_oauth_states` no tienen grants para `anon` ni
  `authenticated`: sólo service role.
- Toda tabla de negocio tiene `tenant_id` + policy RLS por membresía.
- No crear tablas de Solva en `public` ni en `app`; todo va en `solva`.
- No commitear `.env`, claves ni el output de `supabase status`.
