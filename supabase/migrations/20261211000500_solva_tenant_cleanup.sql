-- Solva cloud · limpieza de tenants sin miembros.
--
-- `tenant_members.user_id` cae en cascada al borrar un usuario de Auth, pero
-- el tenant quedaría huérfano (y sus ítems/preguntas inaccesibles pero
-- presentes). Si se borra la última membresía, se borra el tenant y todo su
-- contenido. El chequeo de `pg_trigger_depth()` evita recursión cuando el
-- borrado del tenant dispara la cascada de membresías.

create or replace function solva.delete_orphan_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return old;
  end if;

  if not exists (
    select 1 from solva.tenant_members where tenant_id = old.tenant_id
  ) then
    delete from solva.tenants where id = old.tenant_id;
  end if;

  return old;
end;
$$;

revoke all on function solva.delete_orphan_tenant() from public;

drop trigger if exists tenant_members_delete_orphan on solva.tenant_members;
create trigger tenant_members_delete_orphan
  after delete on solva.tenant_members
  for each row execute function solva.delete_orphan_tenant();
