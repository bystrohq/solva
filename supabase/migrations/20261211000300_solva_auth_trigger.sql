-- Solva cloud · bootstrap de identidad.
--
-- Cada usuario nuevo de Supabase Auth recibe, en la misma transacción:
--   profile · tenant propio · membership owner · cuarto por defecto.
-- El tenant es la unidad de aislamiento; el MVP usa uno por persona pero el
-- modelo ya acepta varios miembros por tenant.

create or replace function solva.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_tenant uuid;
  display text;
begin
  display := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Mi cuenta'
  );

  insert into solva.profiles (id, email, display_name)
  values (new.id, new.email, display)
  on conflict (id) do update
    set email = excluded.email,
        display_name = coalesce(solva.profiles.display_name, excluded.display_name);

  if not exists (
    select 1
    from solva.tenant_members
    where user_id = new.id
  ) then
    insert into solva.tenants (name)
    values ('Consignación de ' || display)
    returning id into new_tenant;

    insert into solva.tenant_members (tenant_id, user_id, role)
    values (new_tenant, new.id, 'owner');

    insert into solva.rooms (tenant_id, name, created_by)
    values (new_tenant, 'Mi cuarto', new.id);
  end if;

  return new;
end;
$$;

revoke all on function solva.handle_new_user() from public;

drop trigger if exists solva_on_auth_user_created on auth.users;
create trigger solva_on_auth_user_created
  after insert on auth.users
  for each row execute function solva.handle_new_user();
