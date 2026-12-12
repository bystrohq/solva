-- Solva cloud · hardening SQL (idempotent).
--
-- 1. Enforce one active Mercado Libre account per tenant at the database layer.
-- 2. Lock down `solva.set_updated_at()` search_path to prevent search_path hijacking.
-- 3. Index `solva.events(created_at)` for retention/pruning queries.
-- 4. Revoke direct writes on `solva.tenant_members` from `authenticated` (only
--    server/service_role and security-definer bootstrap functions may mutate memberships).

create unique index if not exists ml_connections_ml_user_unique_idx
  on solva.ml_connections (ml_user_id)
  where ml_user_id is not null and access_token_enc is not null;

create or replace function solva.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create index if not exists events_created_at_idx
  on solva.events (created_at);

revoke insert, update, delete on solva.tenant_members from authenticated;
