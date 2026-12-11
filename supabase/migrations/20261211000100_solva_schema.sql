-- Solva cloud · schema base multi-tenant.
--
-- Todo lo de Solva vive en el schema `solva`, aislado del schema `app` del
-- proyecto Supabase compartido (Bystro). Ninguna tabla existente se toca.
-- Las políticas RLS viven en 20261211000200_solva_rls.sql.

create schema if not exists solva;

-- Tabla temporal usada para verificar la exposición de PostgREST en el
-- proyecto compartido. Si no existe, no pasa nada.
drop table if exists solva._exposure_probe;

-- ---------------------------------------------------------------------------
-- Identidad
-- ---------------------------------------------------------------------------

create table if not exists solva.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text,
  display_name text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists solva.tenants (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 120),
  site_id    text not null default 'MLA' check (site_id in ('MLA', 'MLM', 'MLC')),
  currency   text not null default 'ARS' check (currency in ('ARS', 'MXN', 'CLP')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists solva.tenant_members (
  tenant_id  uuid not null references solva.tenants (id) on delete cascade,
  user_id    uuid not null references solva.profiles (id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create index if not exists tenant_members_user_idx
  on solva.tenant_members (user_id);

-- ---------------------------------------------------------------------------
-- Inventario
-- ---------------------------------------------------------------------------

create table if not exists solva.rooms (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references solva.tenants (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 120),
  image_url  text,
  created_by uuid references solva.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_tenant_id_id_key unique (tenant_id, id)
);

create index if not exists rooms_tenant_idx on solva.rooms (tenant_id, created_at desc);

create table if not exists solva.items (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references solva.tenants (id) on delete cascade,
  room_id           uuid not null,
  name              text not null check (char_length(name) between 1 and 160),
  description       text,
  brand             text,
  model             text,
  condition         text not null default 'used' check (condition in ('new', 'used')),
  quantity          integer not null default 1 check (quantity between 1 and 999),
  status            text not null default 'draft' check (
                      status in ('draft', 'scanning', 'evaluated', 'publishing',
                                 'published', 'paused', 'sold', 'delisted', 'error')
                    ),
  price             numeric(14, 2) check (price is null or price >= 0),
  ml_item_id        text,
  ml_permalink      text,
  image_url         text,
  ml_picture_ids    jsonb not null default '[]'::jsonb,
  bbox              jsonb,
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint items_tenant_id_id_key unique (tenant_id, id),
  constraint items_room_fk foreign key (tenant_id, room_id)
    references solva.rooms (tenant_id, id) on delete cascade
);

create index if not exists items_tenant_room_idx on solva.items (tenant_id, room_id);
create index if not exists items_tenant_status_idx on solva.items (tenant_id, status);
create unique index if not exists items_tenant_ml_idx
  on solva.items (tenant_id, ml_item_id)
  where ml_item_id is not null;

create table if not exists solva.evaluations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references solva.tenants (id) on delete cascade,
  item_id         uuid not null,
  suggested_price numeric(14, 2) not null check (suggested_price >= 0),
  currency        text not null check (currency in ('ARS', 'MXN', 'CLP')),
  payload         jsonb not null,
  created_at      timestamptz not null default now(),
  constraint evaluations_item_fk foreign key (tenant_id, item_id)
    references solva.items (tenant_id, id) on delete cascade
);

create index if not exists evaluations_item_idx
  on solva.evaluations (tenant_id, item_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Preguntas y política de negociación
-- ---------------------------------------------------------------------------

create table if not exists solva.questions (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references solva.tenants (id) on delete cascade,
  item_id        uuid not null,
  ml_question_id text,
  text           text not null check (char_length(text) between 1 and 2000),
  asker          text,
  status         text not null default 'pending' check (
                   status in ('pending', 'drafted', 'answered', 'blocked', 'expired')
                 ),
  draft          text,
  answer         text,
  block_reasons  jsonb not null default '[]'::jsonb,
  received_at    timestamptz not null default now(),
  answered_at    timestamptz,
  constraint questions_item_fk foreign key (tenant_id, item_id)
    references solva.items (tenant_id, id) on delete cascade
);

create index if not exists questions_tenant_status_idx
  on solva.questions (tenant_id, status, received_at desc);
create index if not exists questions_item_idx
  on solva.questions (tenant_id, item_id);
create unique index if not exists questions_tenant_ml_idx
  on solva.questions (tenant_id, ml_question_id)
  where ml_question_id is not null;

create table if not exists solva.policies (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references solva.tenants (id) on delete cascade,
  item_id               uuid,
  floor_price           numeric(14, 2) not null check (floor_price >= 0),
  target_price          numeric(14, 2) not null check (target_price >= 0),
  max_auto_discount_pct numeric(5, 2) not null default 15 check (max_auto_discount_pct between 0 and 80),
  min_margin_pct        numeric(5, 2) not null default 20 check (min_margin_pct between 0 and 90),
  auto_reply            boolean not null default false,
  tone                  text not null default 'friendly' check (tone in ('friendly', 'firm', 'neutral')),
  blocked_terms         jsonb not null default '[]'::jsonb,
  updated_at            timestamptz not null default now(),
  constraint policies_price_order check (floor_price <= target_price),
  constraint policies_item_fk foreign key (tenant_id, item_id)
    references solva.items (tenant_id, id) on delete cascade
);

create unique index if not exists policies_global_idx
  on solva.policies (tenant_id)
  where item_id is null;
create unique index if not exists policies_item_idx
  on solva.policies (tenant_id, item_id)
  where item_id is not null;

-- ---------------------------------------------------------------------------
-- Mercado Libre (server-only: sin grants para anon/authenticated)
-- ---------------------------------------------------------------------------

create table if not exists solva.ml_connections (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null unique references solva.tenants (id) on delete cascade,
  user_id           uuid references solva.profiles (id) on delete set null,
  site_id           text not null default 'MLA' check (site_id in ('MLA', 'MLM', 'MLC')),
  ml_user_id        text,
  nickname          text,
  access_token_enc  text,
  refresh_token_enc text,
  expires_at        timestamptz,
  scopes            jsonb not null default '[]'::jsonb,
  last_sync_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists solva.ml_oauth_states (
  state         text primary key,
  tenant_id     uuid not null references solva.tenants (id) on delete cascade,
  user_id       uuid not null references solva.profiles (id) on delete cascade,
  code_verifier text not null,
  redirect_uri  text not null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz
);

create index if not exists ml_oauth_states_expiry_idx
  on solva.ml_oauth_states (expires_at);

-- ---------------------------------------------------------------------------
-- Eventos para SSE (poll incremental por tenant)
-- ---------------------------------------------------------------------------

create table if not exists solva.events (
  id         bigint generated always as identity primary key,
  tenant_id  uuid not null references solva.tenants (id) on delete cascade,
  type       text not null,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists events_tenant_id_idx
  on solva.events (tenant_id, id);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create or replace function solva.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on solva.profiles;
create trigger profiles_set_updated_at
  before update on solva.profiles
  for each row execute function solva.set_updated_at();

drop trigger if exists tenants_set_updated_at on solva.tenants;
create trigger tenants_set_updated_at
  before update on solva.tenants
  for each row execute function solva.set_updated_at();

drop trigger if exists rooms_set_updated_at on solva.rooms;
create trigger rooms_set_updated_at
  before update on solva.rooms
  for each row execute function solva.set_updated_at();

drop trigger if exists items_set_updated_at on solva.items;
create trigger items_set_updated_at
  before update on solva.items
  for each row execute function solva.set_updated_at();

drop trigger if exists policies_set_updated_at on solva.policies;
create trigger policies_set_updated_at
  before update on solva.policies
  for each row execute function solva.set_updated_at();

drop trigger if exists ml_connections_set_updated_at on solva.ml_connections;
create trigger ml_connections_set_updated_at
  before update on solva.ml_connections
  for each row execute function solva.set_updated_at();
