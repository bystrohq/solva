-- Solva cloud · bootstrap idempotente para usuarios ya existentes.
--
-- El trigger de auth.users cubre los registros nuevos. Esta función cubre el
-- caso de un usuario creado antes de aplicar las migraciones (o de un trigger
-- que falló) y serializa por usuario para no crear dos tenants en una carrera.

create or replace function solva.ensure_tenant()
returns table (tenant_id uuid, member_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  selected_tenant uuid;
  selected_role text;
  display text;
  email text;
  new_tenant uuid;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtext(uid::text));

  select u.email into email
  from auth.users u
  where u.id = uid;

  display := coalesce(
    nullif(split_part(coalesce(email, ''), '@', 1), ''),
    'Mi cuenta'
  );

  insert into solva.profiles (id, email, display_name)
  values (uid, email, display)
  on conflict (id) do update
    set email = excluded.email,
        display_name = coalesce(solva.profiles.display_name, excluded.display_name);

  select tm.tenant_id, tm.role
  into selected_tenant, selected_role
  from solva.tenant_members tm
  where tm.user_id = uid
  order by tm.created_at asc
  limit 1;

  if selected_tenant is not null then
    return query select selected_tenant, selected_role;
    return;
  end if;

  insert into solva.tenants (name)
  values ('Consignación de ' || display)
  returning id into new_tenant;

  insert into solva.tenant_members (tenant_id, user_id, role)
  values (new_tenant, uid, 'owner');

  insert into solva.rooms (tenant_id, name, created_by)
  values (new_tenant, 'Mi cuarto', uid);

  return query select new_tenant, 'owner'::text;
end;
$$;

revoke all on function solva.ensure_tenant() from public;
grant execute on function solva.ensure_tenant() to authenticated;
