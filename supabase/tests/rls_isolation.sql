-- Test de aislamiento RLS entre dos usuarios.
--
-- Correr con una conexión administradora (service role/postgres):
--   psql "$DATABASE_URL" -f supabase/tests/rls_isolation.sql
--
-- El script crea dos usuarios y dos tenants, cambia al rol `authenticated`
-- con los claims de cada uno y verifica que:
--   1. cada usuario ve sólo su tenant;
--   2. no puede insertar en el tenant del otro;
--   3. `ml_connections` (tokens) es inaccesible para `authenticated`.
-- Todo corre en una transacción con rollback: no deja datos.

begin;

insert into auth.users (
  id, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  (
    '11111111-1111-4111-8111-111111111111',
    'rls-a@solva.test',
    'not-a-real-hash',
    now(),
    '{}'::jsonb,
    '{"full_name":"RLS A"}'::jsonb,
    now(),
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'rls-b@solva.test',
    'not-a-real-hash',
    now(),
    '{}'::jsonb,
    '{"full_name":"RLS B"}'::jsonb,
    now(),
    now()
  );

insert into solva.tenants (id, name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Tenant A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Tenant B');

insert into solva.tenant_members (tenant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'owner');

insert into solva.rooms (id, tenant_id, name, created_by) values
  (
    'aaaaaaaa-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Cuarto A',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'bbbbbbbb-0000-4000-8000-000000000001',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Cuarto B',
    '22222222-2222-4222-8222-222222222222'
  );

insert into solva.items (id, tenant_id, room_id, name) values
  (
    'aaaaaaaa-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'aaaaaaaa-0000-4000-8000-000000000001',
    'Item A'
  ),
  (
    'bbbbbbbb-0000-4000-8000-000000000002',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'bbbbbbbb-0000-4000-8000-000000000001',
    'Item B'
  );

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
set local role authenticated;

do $$
declare
  n integer;
begin
  select count(*) into n
  from solva.items
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if n <> 1 then
    raise exception 'RLS: A debería ver 1 item propio, ve %', n;
  end if;

  select count(*) into n
  from solva.items
  where tenant_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  if n <> 0 then
    raise exception 'RLS: A ve % items de B', n;
  end if;

  select count(*) into n
  from solva.rooms
  where tenant_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  if n <> 0 then
    raise exception 'RLS: A ve % cuartos de B', n;
  end if;

  begin
    insert into solva.items (tenant_id, room_id, name)
    values (
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'bbbbbbbb-0000-4000-8000-000000000001',
      'Intruso'
    );
    raise exception 'RLS: A pudo insertar en el tenant B';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform count(*) from solva.ml_connections;
    raise exception 'RLS: authenticated pudo leer ml_connections';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform count(*) from solva.ml_oauth_states;
    raise exception 'RLS: authenticated pudo leer ml_oauth_states';
  exception when insufficient_privilege then
    null;
  end;

  -- Cross-tenant UPDATE and DELETE must affect 0 rows.
  update solva.items
  set name = 'Secuestrado'
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'RLS: A pudo actualizar % items de B', n;
  end if;

  delete from solva.items
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'RLS: A pudo borrar % items de B', n;
  end if;

  -- Direct writes to tenant_members must be rejected for authenticated.
  begin
    insert into solva.tenant_members (tenant_id, user_id, role)
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '22222222-2222-4222-8222-222222222222',
      'member'
    );
    raise exception 'RLS: authenticated pudo insertar en tenant_members';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update solva.tenant_members
    set role = 'admin'
    where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111';
    raise exception 'RLS: authenticated pudo actualizar tenant_members';
  exception when insufficient_privilege then
    null;
  end;

  begin
    delete from solva.tenant_members
    where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111';
    raise exception 'RLS: authenticated pudo borrar tenant_members';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
set local role authenticated;

do $$
declare
  n integer;
  item_b_name text;
begin
  select count(*) into n
  from solva.items
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if n <> 0 then
    raise exception 'RLS: B ve % items de A', n;
  end if;

  select count(*) into n
  from solva.items
  where tenant_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  if n <> 1 then
    raise exception 'RLS: B debería ver 1 item propio, ve %', n;
  end if;

  select name into item_b_name
  from solva.items
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if item_b_name <> 'Item B' then
    raise exception 'RLS: Item B fue modificado: %', item_b_name;
  end if;
end;
$$;

reset role;

-- Partial unique index: active ml_user_id is unique across tenants,
-- while a disconnected connection (access_token_enc is null) releases the lock.
do $$
begin
  insert into solva.ml_connections (
    tenant_id, user_id, site_id, ml_user_id, access_token_enc
  ) values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'MLA',
    'ml-seller-999',
    'v1.iv.tag.cipher-a'
  );

  begin
    insert into solva.ml_connections (
      tenant_id, user_id, site_id, ml_user_id, access_token_enc
    ) values (
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      '22222222-2222-4222-8222-222222222222',
      'MLA',
      'ml-seller-999',
      'v1.iv.tag.cipher-b'
    );
    raise exception 'ML uniqueness: dos tenants activos compartieron ml_user_id';
  exception when unique_violation then
    null;
  end;

  -- Disconnect tenant A (null token frees the active unique index).
  update solva.ml_connections
  set access_token_enc = null
  where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  -- Now tenant B can connect the same ml_user_id.
  insert into solva.ml_connections (
    tenant_id, user_id, site_id, ml_user_id, access_token_enc
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'MLA',
    'ml-seller-999',
    'v1.iv.tag.cipher-b'
  );
end;
$$;

select 'RLS isolation OK' as result;

rollback;
