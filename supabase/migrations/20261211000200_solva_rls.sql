-- Solva cloud · RLS por tenant.
--
-- Regla: cada fila de negocio pertenece a un tenant y sólo los miembros de ese
-- tenant pueden verla o modificarla. `ml_connections` y `ml_oauth_states` son
-- server-only: ni `anon` ni `authenticated` tienen grants, así que ni siquiera
-- con una sesión válida se pueden leer los tokens.

-- ---------------------------------------------------------------------------
-- Helpers (SECURITY DEFINER lee tenant_members sin recursión de RLS)
-- ---------------------------------------------------------------------------

create or replace function solva.current_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.tenant_id
  from solva.tenant_members tm
  where tm.user_id = (select auth.uid());
$$;

create or replace function solva.is_tenant_member(target_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from solva.tenant_members tm
    where tm.tenant_id = target_tenant
      and tm.user_id = (select auth.uid())
  );
$$;

create or replace function solva.is_tenant_owner(target_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from solva.tenant_members tm
    where tm.tenant_id = target_tenant
      and tm.user_id = (select auth.uid())
      and tm.role = 'owner'
  );
$$;

revoke all on function solva.current_tenant_ids() from public;
revoke all on function solva.is_tenant_member(uuid) from public;
revoke all on function solva.is_tenant_owner(uuid) from public;
grant execute on function solva.current_tenant_ids() to authenticated;
grant execute on function solva.is_tenant_member(uuid) to authenticated;
grant execute on function solva.is_tenant_owner(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table solva.profiles enable row level security;
alter table solva.tenants enable row level security;
alter table solva.tenant_members enable row level security;
alter table solva.rooms enable row level security;
alter table solva.items enable row level security;
alter table solva.evaluations enable row level security;
alter table solva.questions enable row level security;
alter table solva.policies enable row level security;
alter table solva.ml_connections enable row level security;
alter table solva.ml_oauth_states enable row level security;
alter table solva.events enable row level security;

drop policy if exists profiles_select_own on solva.profiles;
create policy profiles_select_own on solva.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_update_own on solva.profiles;
create policy profiles_update_own on solva.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists tenants_select_member on solva.tenants;
create policy tenants_select_member on solva.tenants
  for select to authenticated
  using (solva.is_tenant_member(id));

drop policy if exists tenants_update_owner on solva.tenants;
create policy tenants_update_owner on solva.tenants
  for update to authenticated
  using (solva.is_tenant_owner(id))
  with check (solva.is_tenant_owner(id));

drop policy if exists tenant_members_select_member on solva.tenant_members;
create policy tenant_members_select_member on solva.tenant_members
  for select to authenticated
  using (solva.is_tenant_member(tenant_id));

drop policy if exists tenant_members_insert_owner on solva.tenant_members;
create policy tenant_members_insert_owner on solva.tenant_members
  for insert to authenticated
  with check (solva.is_tenant_owner(tenant_id));

drop policy if exists tenant_members_update_owner on solva.tenant_members;
create policy tenant_members_update_owner on solva.tenant_members
  for update to authenticated
  using (solva.is_tenant_owner(tenant_id))
  with check (solva.is_tenant_owner(tenant_id));

drop policy if exists tenant_members_delete_owner on solva.tenant_members;
create policy tenant_members_delete_owner on solva.tenant_members
  for delete to authenticated
  using (solva.is_tenant_owner(tenant_id));

-- Tablas de negocio: un miembro puede leer y escribir sólo su tenant.
-- El `with check` impide crear filas con un tenant_id ajeno.
drop policy if exists rooms_member_all on solva.rooms;
create policy rooms_member_all on solva.rooms
  for all to authenticated
  using (solva.is_tenant_member(tenant_id))
  with check (solva.is_tenant_member(tenant_id));

drop policy if exists items_member_all on solva.items;
create policy items_member_all on solva.items
  for all to authenticated
  using (solva.is_tenant_member(tenant_id))
  with check (solva.is_tenant_member(tenant_id));

drop policy if exists evaluations_member_all on solva.evaluations;
create policy evaluations_member_all on solva.evaluations
  for all to authenticated
  using (solva.is_tenant_member(tenant_id))
  with check (solva.is_tenant_member(tenant_id));

drop policy if exists questions_member_all on solva.questions;
create policy questions_member_all on solva.questions
  for all to authenticated
  using (solva.is_tenant_member(tenant_id))
  with check (solva.is_tenant_member(tenant_id));

drop policy if exists policies_member_all on solva.policies;
create policy policies_member_all on solva.policies
  for all to authenticated
  using (solva.is_tenant_member(tenant_id))
  with check (solva.is_tenant_member(tenant_id));

drop policy if exists events_select_member on solva.events;
create policy events_select_member on solva.events
  for select to authenticated
  using (solva.is_tenant_member(tenant_id));

-- ml_connections y ml_oauth_states: RLS habilitado y cero policies. Sólo el
-- service role (que bypassa RLS) puede tocarlas desde el server.

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on schema solva from anon;
grant usage on schema solva to authenticated;

revoke all on all tables in schema solva from anon;
revoke all on all tables in schema solva from public;

grant select, update on solva.profiles to authenticated;
grant select, update on solva.tenants to authenticated;
grant select, insert, update, delete on solva.tenant_members to authenticated;
grant select, insert, update, delete on solva.rooms to authenticated;
grant select, insert, update, delete on solva.items to authenticated;
grant select, insert, update, delete on solva.evaluations to authenticated;
grant select, insert, update, delete on solva.questions to authenticated;
grant select, insert, update, delete on solva.policies to authenticated;
grant select on solva.events to authenticated;

revoke all on solva.ml_connections from anon, authenticated;
revoke all on solva.ml_oauth_states from anon, authenticated;

grant all on all tables in schema solva to service_role;
grant all on all sequences in schema solva to service_role;
grant usage on schema solva to service_role;

alter default privileges in schema solva grant all on tables to service_role;
alter default privileges in schema solva grant all on sequences to service_role;
