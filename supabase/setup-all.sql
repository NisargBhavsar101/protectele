-- Protect Electricals: full database setup (all migrations + seed data).
-- GENERATED from supabase/migrations/*.sql and supabase/seed.sql. Paste into Supabase SQL Editor and Run once.

-- ════════ migrations/20261128000000_product_catalogue.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Protect Electricals — product catalogue schema
--
-- Structure
--   categories ─┬─< product_families >─┬─ brands
--               └──────< products >────┘
--   products ─< product_variants (model numbers) ─< specifications (variant-level)
--   products ─< specifications (product-level, variant_id is null)
--   products ─< product_applications
--   products ─< product_images
--
-- Duplicate prevention
--   Every human-entered name has a generated *_key column:
--     regexp_replace(lower(x), '[^a-z0-9]+', '', 'g')
--   so "CEE EM-45", "cee em 45" and "CEE EM45" collide. Unique indexes on these
--   keys make duplicates impossible regardless of which client writes.
--   (Must match normalizeKey() in src/catalogue/normalize.ts.)
--
-- Security
--   Public (anon) can read taxonomy + published products.
--   Only users listed in public.admin_users can write.
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ── Helpers ─────────────────────────────────────────────────────────────────

create or replace function public.catalogue_key(value text)
returns text
language sql
immutable
parallel safe
as $$ select regexp_replace(lower(coalesce(value, '')), '[^a-z0-9]+', '', 'g') $$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ── Admins ──────────────────────────────────────────────────────────────────

create table if not exists public.admin_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.admin_users where user_id = auth.uid()) $$;

grant execute on function public.is_admin() to anon, authenticated;

drop policy if exists "admins read admin list" on public.admin_users;
create policy "admins read admin list" on public.admin_users
  for select using (public.is_admin());

-- ── Categories ──────────────────────────────────────────────────────────────

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null,
  name        text not null check (length(btrim(name)) > 0),
  name_key    text generated always as (public.catalogue_key(name)) stored,
  description text not null default '',
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint categories_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
create unique index if not exists categories_slug_uniq on public.categories (slug);
create unique index if not exists categories_name_uniq on public.categories (name_key);

-- ── Brands ──────────────────────────────────────────────────────────────────

create table if not exists public.brands (
  id                   uuid primary key default gen_random_uuid(),
  slug                 text not null,
  name                 text not null check (length(btrim(name)) > 0),
  name_key             text generated always as (public.catalogue_key(name)) stored,
  description          text not null default '',
  website              text not null default '',
  logo_url             text not null default '',
  is_authorized_dealer boolean not null default false,
  sort_order           integer not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint brands_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
create unique index if not exists brands_slug_uniq on public.brands (slug);
create unique index if not exists brands_name_uniq on public.brands (name_key);

-- ── Product families ────────────────────────────────────────────────────────

create table if not exists public.product_families (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null,
  name        text not null check (length(btrim(name)) > 0),
  name_key    text generated always as (public.catalogue_key(name)) stored,
  category_id uuid not null references public.categories (id) on delete restrict,
  brand_id    uuid references public.brands (id) on delete restrict,
  description text not null default '',
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint product_families_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
create unique index if not exists product_families_slug_uniq on public.product_families (slug);
create unique index if not exists product_families_name_uniq
  on public.product_families (category_id, brand_id, name_key) nulls not distinct;
create index if not exists product_families_category_idx on public.product_families (category_id);
create index if not exists product_families_brand_idx on public.product_families (brand_id);

-- ── Products ────────────────────────────────────────────────────────────────

create table if not exists public.products (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null,
  name              text not null check (length(btrim(name)) > 0),
  name_key          text generated always as (public.catalogue_key(name)) stored,
  category_id       uuid not null references public.categories (id) on delete restrict,
  brand_id          uuid references public.brands (id) on delete restrict,
  family_id         uuid references public.product_families (id) on delete restrict,
  short_description text not null default '',
  description       text not null default '',
  featured          boolean not null default false,
  status            text not null default 'draft' check (status in ('draft', 'published')),
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint products_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
create unique index if not exists products_slug_uniq on public.products (slug);
-- Same name is allowed under different brands, never twice within one brand
-- (or twice with no brand).
create unique index if not exists products_name_uniq
  on public.products (brand_id, name_key) nulls not distinct;
create index if not exists products_category_idx on public.products (category_id);
create index if not exists products_brand_idx on public.products (brand_id);
create index if not exists products_family_idx on public.products (family_id);
create index if not exists products_status_idx on public.products (status, featured);

-- A product's family must share its category, and its brand if the family has one.
create or replace function public.check_product_family()
returns trigger
language plpgsql
as $$
declare fam public.product_families;
begin
  if new.family_id is null then return new; end if;
  select * into fam from public.product_families where id = new.family_id;
  if fam.category_id <> new.category_id then
    raise exception 'Product family "%" belongs to a different category', fam.name
      using errcode = '23514', constraint = 'products_family_category';
  end if;
  if fam.brand_id is not null and fam.brand_id is distinct from new.brand_id then
    raise exception 'Product family "%" is specific to another brand', fam.name
      using errcode = '23514', constraint = 'products_family_brand';
  end if;
  return new;
end $$;

drop trigger if exists products_check_family on public.products;
create trigger products_check_family
  before insert or update of family_id, category_id, brand_id on public.products
  for each row execute function public.check_product_family();

-- ── Variants (model numbers) ────────────────────────────────────────────────

create table if not exists public.product_variants (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products (id) on delete cascade,
  model_number text not null check (length(btrim(model_number)) > 0),
  model_key    text generated always as (public.catalogue_key(model_number)) stored,
  name         text not null default '',
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint product_variants_model_key_nonempty check (model_key <> '')
);
-- Model numbers are unique across the entire catalogue.
create unique index if not exists product_variants_model_uniq on public.product_variants (model_key);
create index if not exists product_variants_product_idx on public.product_variants (product_id, sort_order);

-- ── Specifications ──────────────────────────────────────────────────────────

create table if not exists public.specifications (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete cascade,
  variant_id  uuid references public.product_variants (id) on delete cascade,
  spec_group  text not null default '',
  label       text not null check (length(btrim(label)) > 0),
  label_key   text generated always as (public.catalogue_key(label)) stored,
  value       text not null check (length(btrim(value)) > 0),
  unit        text not null default '',
  sort_order  integer not null default 0
);
-- One value per label per product (variant_id null) or per variant.
create unique index if not exists specifications_label_uniq
  on public.specifications (product_id, variant_id, label_key) nulls not distinct;
create index if not exists specifications_variant_idx on public.specifications (variant_id);

-- ── Applications ────────────────────────────────────────────────────────────

create table if not exists public.product_applications (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  label      text not null check (length(btrim(label)) > 0),
  label_key  text generated always as (public.catalogue_key(label)) stored,
  sort_order integer not null default 0
);
create unique index if not exists product_applications_uniq on public.product_applications (product_id, label_key);

-- ── Images ──────────────────────────────────────────────────────────────────

create table if not exists public.product_images (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  -- Absolute URL, or a site path for images shipped with the website (/products/…).
  url        text not null check (url ~* '^(https?://|/[^/])'),
  alt        text not null default '',
  is_primary boolean not null default false,
  sort_order integer not null default 0
);
create unique index if not exists product_images_url_uniq on public.product_images (product_id, url);
create unique index if not exists product_images_one_primary
  on public.product_images (product_id) where is_primary;

-- ── updated_at triggers ─────────────────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['categories', 'brands', 'product_families', 'products', 'product_variants'] loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format(
      'create trigger %I_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t, t
    );
  end loop;
end $$;

-- ── Row level security ──────────────────────────────────────────────────────

alter table public.categories           enable row level security;
alter table public.brands               enable row level security;
alter table public.product_families     enable row level security;
alter table public.products             enable row level security;
alter table public.product_variants     enable row level security;
alter table public.specifications       enable row level security;
alter table public.product_applications enable row level security;
alter table public.product_images       enable row level security;

-- Taxonomy: public read, admin write.
do $$
declare t text;
begin
  foreach t in array array['categories', 'brands', 'product_families'] loop
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select using (true)', t);
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format(
      'create policy "admin write" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t
    );
  end loop;
end $$;

-- Products: public sees published only; admins see and write everything.
drop policy if exists "public read published" on public.products;
create policy "public read published" on public.products
  for select using (status = 'published' or public.is_admin());
drop policy if exists "admin write" on public.products;
create policy "admin write" on public.products
  for all using (public.is_admin()) with check (public.is_admin());

-- Child tables follow their product's visibility.
do $$
declare t text;
begin
  foreach t in array array['product_variants', 'specifications', 'product_applications', 'product_images'] loop
    execute format('drop policy if exists "public read published" on public.%I', t);
    execute format(
      'create policy "public read published" on public.%I for select using (
         public.is_admin() or exists (
           select 1 from public.products p where p.id = product_id and p.status = ''published''))', t
    );
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format(
      'create policy "admin write" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t
    );
  end loop;
end $$;

-- ── Atomic product save ─────────────────────────────────────────────────────
-- Upserts a product and replaces all of its child rows in one transaction, so
-- a failed unique check (e.g. duplicate model number) leaves nothing half-saved.
--
-- Payload (snake_case JSON):
--   { id, slug, name, category_id, brand_id, family_id, short_description,
--     description, featured, status, sort_order,
--     applications: [text],
--     images:   [{ id, url, alt, is_primary }],
--     variants: [{ id, model_number, name, is_active }],
--     specifications: [{ id, variant_id|null, spec_group, label, value, unit }] }
-- Array order becomes sort_order.

create or replace function public.save_product(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  pid uuid := coalesce(nullif(payload ->> 'id', '')::uuid, gen_random_uuid());
begin
  if not public.is_admin() then
    raise exception 'Only catalogue admins can edit products' using errcode = '42501';
  end if;

  insert into public.products as p (
    id, slug, name, category_id, brand_id, family_id,
    short_description, description, featured, status, sort_order
  ) values (
    pid,
    payload ->> 'slug',
    btrim(payload ->> 'name'),
    (payload ->> 'category_id')::uuid,
    nullif(payload ->> 'brand_id', '')::uuid,
    nullif(payload ->> 'family_id', '')::uuid,
    coalesce(payload ->> 'short_description', ''),
    coalesce(payload ->> 'description', ''),
    coalesce((payload ->> 'featured')::boolean, false),
    coalesce(payload ->> 'status', 'draft'),
    coalesce((payload ->> 'sort_order')::integer, 0)
  )
  on conflict (id) do update set
    slug              = excluded.slug,
    name              = excluded.name,
    category_id       = excluded.category_id,
    brand_id          = excluded.brand_id,
    family_id         = excluded.family_id,
    short_description = excluded.short_description,
    description       = excluded.description,
    featured          = excluded.featured,
    status            = excluded.status,
    sort_order        = excluded.sort_order;

  -- Replace children (specifications cascade with variants).
  delete from public.specifications       where product_id = pid;
  delete from public.product_variants     where product_id = pid;
  delete from public.product_applications where product_id = pid;
  delete from public.product_images       where product_id = pid;

  insert into public.product_variants (id, product_id, model_number, name, is_active, sort_order)
  select coalesce(nullif(v ->> 'id', '')::uuid, gen_random_uuid()), pid,
         btrim(v ->> 'model_number'), coalesce(v ->> 'name', ''),
         coalesce((v ->> 'is_active')::boolean, true), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'variants', '[]'::jsonb)) with ordinality as t(v, ord);

  insert into public.specifications (id, product_id, variant_id, spec_group, label, value, unit, sort_order)
  select coalesce(nullif(s ->> 'id', '')::uuid, gen_random_uuid()), pid,
         nullif(s ->> 'variant_id', '')::uuid,
         coalesce(s ->> 'spec_group', ''), btrim(s ->> 'label'), btrim(s ->> 'value'),
         coalesce(s ->> 'unit', ''), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'specifications', '[]'::jsonb)) with ordinality as t(s, ord);

  insert into public.product_applications (product_id, label, sort_order)
  select pid, btrim(a #>> '{}'), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'applications', '[]'::jsonb)) with ordinality as t(a, ord);

  insert into public.product_images (id, product_id, url, alt, is_primary, sort_order)
  select coalesce(nullif(i ->> 'id', '')::uuid, gen_random_uuid()), pid,
         btrim(i ->> 'url'), coalesce(i ->> 'alt', ''),
         coalesce((i ->> 'is_primary')::boolean, false), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'images', '[]'::jsonb)) with ordinality as t(i, ord);

  return pid;
end $$;

grant execute on function public.save_product(jsonb) to authenticated;

-- ── Image storage ───────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

drop policy if exists "product images public read" on storage.objects;
create policy "product images public read" on storage.objects
  for select using (bucket_id = 'product-images');

drop policy if exists "product images admin insert" on storage.objects;
create policy "product images admin insert" on storage.objects
  for insert with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "product images admin update" on storage.objects;
create policy "product images admin update" on storage.objects
  for update using (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "product images admin delete" on storage.objects;
create policy "product images admin delete" on storage.objects
  for delete using (bucket_id = 'product-images' and public.is_admin());


-- ════════ migrations/20261130000000_product_options.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Product configuration options (multiple models / configurations per product)
--
-- Structure
--   products ─< product_options (e.g. "Output type", "Contact", "Wiring", "Size")
--   product_options ─< product_option_values (e.g. "NPN", "PNP")
--   product_variants ─< product_variant_option_values >─ product_option_values
--
-- Only the variants that exist are stored. A variant states one value per
-- option it uses; options it does not use simply don't apply to it (e.g. no
-- "Output type" on a 2-wire sensor). Nothing assumes the full cross product
-- of option values is available.
--
-- Model numbers become optional: a variant may be identified by its option
-- values alone (part number not yet known / supplied on request). Model
-- numbers that ARE set stay unique across the whole catalogue.
--
-- Integrity is enforced with composite foreign keys that carry product_id, so
-- a variant can never point at another product's option or value, and a value
-- can never be attached under the wrong option.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Variants: model number optional ─────────────────────────────────────────

alter table public.product_variants alter column model_number set default '';
alter table public.product_variants drop constraint if exists product_variants_model_number_check;
alter table public.product_variants drop constraint if exists product_variants_model_key_nonempty;

drop index if exists public.product_variants_model_uniq;
create unique index if not exists product_variants_model_uniq
  on public.product_variants (model_key) where model_key <> '';

-- Targets for the composite foreign keys below.
create unique index if not exists product_variants_id_product_uniq on public.product_variants (id, product_id);

-- ── Options ─────────────────────────────────────────────────────────────────

create table if not exists public.product_options (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  name       text not null check (length(btrim(name)) > 0),
  name_key   text generated always as (public.catalogue_key(name)) stored,
  sort_order integer not null default 0,
  constraint product_options_name_key_nonempty check (name_key <> '')
);
create unique index if not exists product_options_name_uniq on public.product_options (product_id, name_key);
create unique index if not exists product_options_id_product_uniq on public.product_options (id, product_id);

create table if not exists public.product_option_values (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null,
  option_id  uuid not null,
  label      text not null check (length(btrim(label)) > 0),
  label_key  text generated always as (public.catalogue_key(label)) stored,
  sort_order integer not null default 0,
  constraint product_option_values_option_fk foreign key (option_id, product_id)
    references public.product_options (id, product_id) on delete cascade
);
create unique index if not exists product_option_values_label_uniq on public.product_option_values (option_id, label_key);
create unique index if not exists product_option_values_id_option_uniq on public.product_option_values (id, option_id);

-- ── Which value each variant has for each option ───────────────────────────

create table if not exists public.product_variant_option_values (
  product_id uuid not null,
  variant_id uuid not null,
  option_id  uuid not null,
  value_id   uuid not null,
  primary key (variant_id, option_id),
  constraint product_variant_option_values_variant_fk foreign key (variant_id, product_id)
    references public.product_variants (id, product_id) on delete cascade,
  constraint product_variant_option_values_option_fk foreign key (option_id, product_id)
    references public.product_options (id, product_id) on delete cascade,
  constraint product_variant_option_values_value_fk foreign key (value_id, option_id)
    references public.product_option_values (id, option_id) on delete cascade
);
create index if not exists product_variant_option_values_value_idx on public.product_variant_option_values (value_id);
create index if not exists product_variant_option_values_option_idx on public.product_variant_option_values (option_id, product_id);

-- ── Row level security (same rules as other product child tables) ──────────

alter table public.product_options               enable row level security;
alter table public.product_option_values         enable row level security;
alter table public.product_variant_option_values enable row level security;

do $$
declare t text;
begin
  foreach t in array array['product_options', 'product_option_values', 'product_variant_option_values'] loop
    execute format('drop policy if exists "public read published" on public.%I', t);
    execute format(
      'create policy "public read published" on public.%I for select using (
         public.is_admin() or exists (
           select 1 from public.products p where p.id = product_id and p.status = ''published''))', t
    );
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format(
      'create policy "admin write" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t
    );
  end loop;
end $$;

-- ── Atomic product save (now with options) ─────────────────────────────────
-- Payload (snake_case JSON):
--   { id, slug, name, category_id, brand_id, family_id, short_description,
--     description, featured, status, sort_order,
--     applications: [text],
--     images:   [{ id, url, alt, is_primary }],
--     options:  [{ id, name, values: [{ id, label }] }],
--     variants: [{ id, model_number, name, is_active, option_values: [{ option_id, value_id }] }],
--     specifications: [{ id, variant_id|null, spec_group, label, value, unit }] }
-- Array order becomes sort_order. Option, value and variant ids are required
-- (the client always generates them) because selections refer to them.

create or replace function public.save_product(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  pid uuid := coalesce(nullif(payload ->> 'id', '')::uuid, gen_random_uuid());
begin
  if not public.is_admin() then
    raise exception 'Only catalogue admins can edit products' using errcode = '42501';
  end if;

  insert into public.products as p (
    id, slug, name, category_id, brand_id, family_id,
    short_description, description, featured, status, sort_order
  ) values (
    pid,
    payload ->> 'slug',
    btrim(payload ->> 'name'),
    (payload ->> 'category_id')::uuid,
    nullif(payload ->> 'brand_id', '')::uuid,
    nullif(payload ->> 'family_id', '')::uuid,
    coalesce(payload ->> 'short_description', ''),
    coalesce(payload ->> 'description', ''),
    coalesce((payload ->> 'featured')::boolean, false),
    coalesce(payload ->> 'status', 'draft'),
    coalesce((payload ->> 'sort_order')::integer, 0)
  )
  on conflict (id) do update set
    slug              = excluded.slug,
    name              = excluded.name,
    category_id       = excluded.category_id,
    brand_id          = excluded.brand_id,
    family_id         = excluded.family_id,
    short_description = excluded.short_description,
    description       = excluded.description,
    featured          = excluded.featured,
    status            = excluded.status,
    sort_order        = excluded.sort_order;

  -- Replace children (specifications and option selections cascade).
  delete from public.specifications       where product_id = pid;
  delete from public.product_variants     where product_id = pid;
  delete from public.product_options      where product_id = pid;
  delete from public.product_applications where product_id = pid;
  delete from public.product_images       where product_id = pid;

  insert into public.product_options (id, product_id, name, sort_order)
  select (o ->> 'id')::uuid, pid, btrim(o ->> 'name'), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'options', '[]'::jsonb)) with ordinality as t(o, ord);

  insert into public.product_option_values (id, product_id, option_id, label, sort_order)
  select (v ->> 'id')::uuid, pid, (o ->> 'id')::uuid, btrim(v ->> 'label'), (vord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'options', '[]'::jsonb)) as t(o),
       jsonb_array_elements(coalesce(o -> 'values', '[]'::jsonb)) with ordinality as u(v, vord);

  insert into public.product_variants (id, product_id, model_number, name, is_active, sort_order)
  select coalesce(nullif(v ->> 'id', '')::uuid, gen_random_uuid()), pid,
         btrim(coalesce(v ->> 'model_number', '')), coalesce(v ->> 'name', ''),
         coalesce((v ->> 'is_active')::boolean, true), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'variants', '[]'::jsonb)) with ordinality as t(v, ord);

  insert into public.product_variant_option_values (product_id, variant_id, option_id, value_id)
  select pid, (v ->> 'id')::uuid, (s ->> 'option_id')::uuid, (s ->> 'value_id')::uuid
  from jsonb_array_elements(coalesce(payload -> 'variants', '[]'::jsonb)) as t(v),
       jsonb_array_elements(coalesce(v -> 'option_values', '[]'::jsonb)) as u(s);

  -- Every variant must be identifiable: by model number or by its options.
  if exists (
    select 1 from public.product_variants v
    where v.product_id = pid and v.model_key = ''
      and not exists (select 1 from public.product_variant_option_values s where s.variant_id = v.id)
  ) then
    raise exception 'Each variant needs a model number or at least one option value (product_variants_identified)'
      using errcode = '23514';
  end if;

  -- Two variants with the same option values must be told apart by model number.
  if exists (
    with sig as (
      select v.id, v.model_key,
             coalesce(string_agg(s.option_id::text || '=' || s.value_id::text, '&' order by s.option_id), '') as config
      from public.product_variants v
      left join public.product_variant_option_values s on s.variant_id = v.id
      where v.product_id = pid
      group by v.id, v.model_key
    )
    select 1 from sig a join sig b on a.config = b.config and a.id < b.id
    where a.config <> '' and (a.model_key = '' or b.model_key = '')
  ) then
    raise exception 'Two variants have the same configuration (product_variants_config_uniq)'
      using errcode = '23505';
  end if;

  insert into public.specifications (id, product_id, variant_id, spec_group, label, value, unit, sort_order)
  select coalesce(nullif(s ->> 'id', '')::uuid, gen_random_uuid()), pid,
         nullif(s ->> 'variant_id', '')::uuid,
         coalesce(s ->> 'spec_group', ''), btrim(s ->> 'label'), btrim(s ->> 'value'),
         coalesce(s ->> 'unit', ''), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'specifications', '[]'::jsonb)) with ordinality as t(s, ord);

  insert into public.product_applications (product_id, label, sort_order)
  select pid, btrim(a #>> '{}'), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'applications', '[]'::jsonb)) with ordinality as t(a, ord);

  insert into public.product_images (id, product_id, url, alt, is_primary, sort_order)
  select coalesce(nullif(i ->> 'id', '')::uuid, gen_random_uuid()), pid,
         btrim(i ->> 'url'), coalesce(i ->> 'alt', ''),
         coalesce((i ->> 'is_primary')::boolean, false), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'images', '[]'::jsonb)) with ordinality as t(i, ord);

  return pid;
end $$;

grant execute on function public.save_product(jsonb) to authenticated;


-- ════════ migrations/20261201000000_image_management.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Image management: model-specific images, brand images, website images
--
--   product_images.variant_id  null  → image of the product
--                              set   → image of that model (variant) only
--   brand_images                     → brand gallery (logo stays brands.logo_url)
--   site_images                      → pictures for website slots (hero, about)
--
-- Files themselves live in the public `product-images` storage bucket; rows
-- only hold URLs, so one file can be used in several places.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Model-specific product images ──────────────────────────────────────────

alter table public.product_images add column if not exists variant_id uuid;

alter table public.product_images drop constraint if exists product_images_variant_fk;
alter table public.product_images add constraint product_images_variant_fk
  foreign key (variant_id, product_id) references public.product_variants (id, product_id) on delete cascade;

-- Uniqueness and "one primary" now hold per product gallery and per model gallery.
drop index if exists public.product_images_url_uniq;
create unique index if not exists product_images_url_uniq
  on public.product_images (product_id, variant_id, url) nulls not distinct;
drop index if exists public.product_images_one_primary;
create unique index if not exists product_images_one_primary
  on public.product_images (product_id, variant_id) nulls not distinct where is_primary;
create index if not exists product_images_variant_idx on public.product_images (variant_id);

-- ── Brand images ────────────────────────────────────────────────────────────

create table if not exists public.brand_images (
  id         uuid primary key default gen_random_uuid(),
  brand_id   uuid not null references public.brands (id) on delete cascade,
  url        text not null check (url ~* '^(https?://|/[^/])'),
  alt        text not null default '',
  is_primary boolean not null default false,
  sort_order integer not null default 0
);
create unique index if not exists brand_images_url_uniq on public.brand_images (brand_id, url);
create unique index if not exists brand_images_one_primary on public.brand_images (brand_id) where is_primary;

alter table public.brands drop constraint if exists brands_logo_url_format;
alter table public.brands add constraint brands_logo_url_format check (logo_url = '' or logo_url ~* '^(https?://|/[^/])');

-- ── Website images ──────────────────────────────────────────────────────────

create table if not exists public.site_images (
  id         uuid primary key default gen_random_uuid(),
  slot       text not null check (slot in ('hero', 'about')),
  url        text not null check (url ~* '^(https?://|/[^/])'),
  alt        text not null default '',
  is_primary boolean not null default false,
  sort_order integer not null default 0
);
create unique index if not exists site_images_url_uniq on public.site_images (slot, url);
create unique index if not exists site_images_one_primary on public.site_images (slot) where is_primary;

-- ── Row level security ──────────────────────────────────────────────────────

alter table public.brand_images enable row level security;
alter table public.site_images  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['brand_images', 'site_images'] loop
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select using (true)', t);
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format(
      'create policy "admin write" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t
    );
  end loop;
end $$;

-- ── Storage bucket limits ───────────────────────────────────────────────────
-- The admin compresses photos before upload; this is the server-side backstop.

update storage.buckets
set file_size_limit = 8 * 1024 * 1024,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif']
where id = 'product-images';

-- ── Atomic product save (now with model images) ────────────────────────────
-- Same payload as before; each variant may carry `images: [{ id, url, alt, is_primary }]`.

create or replace function public.save_product(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  pid uuid := coalesce(nullif(payload ->> 'id', '')::uuid, gen_random_uuid());
begin
  if not public.is_admin() then
    raise exception 'Only catalogue admins can edit products' using errcode = '42501';
  end if;

  insert into public.products as p (
    id, slug, name, category_id, brand_id, family_id,
    short_description, description, featured, status, sort_order
  ) values (
    pid,
    payload ->> 'slug',
    btrim(payload ->> 'name'),
    (payload ->> 'category_id')::uuid,
    nullif(payload ->> 'brand_id', '')::uuid,
    nullif(payload ->> 'family_id', '')::uuid,
    coalesce(payload ->> 'short_description', ''),
    coalesce(payload ->> 'description', ''),
    coalesce((payload ->> 'featured')::boolean, false),
    coalesce(payload ->> 'status', 'draft'),
    coalesce((payload ->> 'sort_order')::integer, 0)
  )
  on conflict (id) do update set
    slug              = excluded.slug,
    name              = excluded.name,
    category_id       = excluded.category_id,
    brand_id          = excluded.brand_id,
    family_id         = excluded.family_id,
    short_description = excluded.short_description,
    description       = excluded.description,
    featured          = excluded.featured,
    status            = excluded.status,
    sort_order        = excluded.sort_order;

  -- Replace children (specifications, option selections and model images cascade).
  delete from public.product_images       where product_id = pid;
  delete from public.specifications       where product_id = pid;
  delete from public.product_variants     where product_id = pid;
  delete from public.product_options      where product_id = pid;
  delete from public.product_applications where product_id = pid;

  insert into public.product_options (id, product_id, name, sort_order)
  select (o ->> 'id')::uuid, pid, btrim(o ->> 'name'), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'options', '[]'::jsonb)) with ordinality as t(o, ord);

  insert into public.product_option_values (id, product_id, option_id, label, sort_order)
  select (v ->> 'id')::uuid, pid, (o ->> 'id')::uuid, btrim(v ->> 'label'), (vord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'options', '[]'::jsonb)) as t(o),
       jsonb_array_elements(coalesce(o -> 'values', '[]'::jsonb)) with ordinality as u(v, vord);

  insert into public.product_variants (id, product_id, model_number, name, is_active, sort_order)
  select coalesce(nullif(v ->> 'id', '')::uuid, gen_random_uuid()), pid,
         btrim(coalesce(v ->> 'model_number', '')), coalesce(v ->> 'name', ''),
         coalesce((v ->> 'is_active')::boolean, true), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'variants', '[]'::jsonb)) with ordinality as t(v, ord);

  insert into public.product_variant_option_values (product_id, variant_id, option_id, value_id)
  select pid, (v ->> 'id')::uuid, (s ->> 'option_id')::uuid, (s ->> 'value_id')::uuid
  from jsonb_array_elements(coalesce(payload -> 'variants', '[]'::jsonb)) as t(v),
       jsonb_array_elements(coalesce(v -> 'option_values', '[]'::jsonb)) as u(s);

  if exists (
    select 1 from public.product_variants v
    where v.product_id = pid and v.model_key = ''
      and not exists (select 1 from public.product_variant_option_values s where s.variant_id = v.id)
  ) then
    raise exception 'Each variant needs a model number or at least one option value (product_variants_identified)'
      using errcode = '23514';
  end if;

  if exists (
    with sig as (
      select v.id, v.model_key,
             coalesce(string_agg(s.option_id::text || '=' || s.value_id::text, '&' order by s.option_id), '') as config
      from public.product_variants v
      left join public.product_variant_option_values s on s.variant_id = v.id
      where v.product_id = pid
      group by v.id, v.model_key
    )
    select 1 from sig a join sig b on a.config = b.config and a.id < b.id
    where a.config <> '' and (a.model_key = '' or b.model_key = '')
  ) then
    raise exception 'Two variants have the same configuration (product_variants_config_uniq)'
      using errcode = '23505';
  end if;

  insert into public.specifications (id, product_id, variant_id, spec_group, label, value, unit, sort_order)
  select coalesce(nullif(s ->> 'id', '')::uuid, gen_random_uuid()), pid,
         nullif(s ->> 'variant_id', '')::uuid,
         coalesce(s ->> 'spec_group', ''), btrim(s ->> 'label'), btrim(s ->> 'value'),
         coalesce(s ->> 'unit', ''), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'specifications', '[]'::jsonb)) with ordinality as t(s, ord);

  insert into public.product_applications (product_id, label, sort_order)
  select pid, btrim(a #>> '{}'), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'applications', '[]'::jsonb)) with ordinality as t(a, ord);

  -- Product gallery
  insert into public.product_images (id, product_id, variant_id, url, alt, is_primary, sort_order)
  select coalesce(nullif(i ->> 'id', '')::uuid, gen_random_uuid()), pid, null,
         btrim(i ->> 'url'), coalesce(i ->> 'alt', ''),
         coalesce((i ->> 'is_primary')::boolean, false), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'images', '[]'::jsonb)) with ordinality as t(i, ord);

  -- Model galleries
  insert into public.product_images (id, product_id, variant_id, url, alt, is_primary, sort_order)
  select coalesce(nullif(i ->> 'id', '')::uuid, gen_random_uuid()), pid, (v ->> 'id')::uuid,
         btrim(i ->> 'url'), coalesce(i ->> 'alt', ''),
         coalesce((i ->> 'is_primary')::boolean, false), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'variants', '[]'::jsonb)) as t(v),
       jsonb_array_elements(coalesce(v -> 'images', '[]'::jsonb)) with ordinality as u(i, ord);

  return pid;
end $$;

grant execute on function public.save_product(jsonb) to authenticated;

-- ── Atomic brand save (brand row + gallery) ────────────────────────────────
-- Payload: { id, slug, name, description, website, logo_url, is_authorized_dealer,
--            sort_order, images: [{ id, url, alt, is_primary }] }

create or replace function public.save_brand(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  bid uuid := coalesce(nullif(payload ->> 'id', '')::uuid, gen_random_uuid());
begin
  if not public.is_admin() then
    raise exception 'Only catalogue admins can edit brands' using errcode = '42501';
  end if;

  insert into public.brands (id, slug, name, description, website, logo_url, is_authorized_dealer, sort_order)
  values (
    bid, payload ->> 'slug', btrim(payload ->> 'name'),
    coalesce(payload ->> 'description', ''), coalesce(payload ->> 'website', ''),
    coalesce(payload ->> 'logo_url', ''),
    coalesce((payload ->> 'is_authorized_dealer')::boolean, false),
    coalesce((payload ->> 'sort_order')::integer, 0)
  )
  on conflict (id) do update set
    slug                 = excluded.slug,
    name                 = excluded.name,
    description          = excluded.description,
    website              = excluded.website,
    logo_url             = excluded.logo_url,
    is_authorized_dealer = excluded.is_authorized_dealer,
    sort_order           = excluded.sort_order;

  delete from public.brand_images where brand_id = bid;
  insert into public.brand_images (id, brand_id, url, alt, is_primary, sort_order)
  select coalesce(nullif(i ->> 'id', '')::uuid, gen_random_uuid()), bid,
         btrim(i ->> 'url'), coalesce(i ->> 'alt', ''),
         coalesce((i ->> 'is_primary')::boolean, false), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload -> 'images', '[]'::jsonb)) with ordinality as t(i, ord);

  return bid;
end $$;

grant execute on function public.save_brand(jsonb) to authenticated;

-- ── Atomic website image save ──────────────────────────────────────────────
-- Payload: [{ id, slot, url, alt, is_primary }] — replaces every site image.

create or replace function public.save_site_images(payload jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only catalogue admins can edit website images' using errcode = '42501';
  end if;

  delete from public.site_images where true;
  insert into public.site_images (id, slot, url, alt, is_primary, sort_order)
  select coalesce(nullif(i ->> 'id', '')::uuid, gen_random_uuid()), i ->> 'slot',
         btrim(i ->> 'url'), coalesce(i ->> 'alt', ''),
         coalesce((i ->> 'is_primary')::boolean, false), (ord - 1)::integer
  from jsonb_array_elements(coalesce(payload, '[]'::jsonb)) with ordinality as t(i, ord);
end $$;

grant execute on function public.save_site_images(jsonb) to authenticated;


-- ════════ migrations/20261205000000_enquiries_and_live_updates.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Enquiries + live catalogue updates
--
-- Enquiries
--   Visitors submit through public.submit_enquiry() only. There is no insert
--   policy for anon, so nobody can write arbitrary columns (status, notes) or
--   read other people's enquiries. The function validates every field and
--   throttles repeat submissions from the same phone number, plus a global
--   flood limit. Only catalogue admins can read, update or delete enquiries.
--
-- Live updates
--   public.catalogue_revision is a single public-readable row that is bumped by
--   statement-level triggers on every catalogue table. The website subscribes
--   to it through Supabase Realtime and reloads the catalogue when it changes.
--   A dedicated signal row is used instead of subscribing to products directly
--   because Realtime filters change events through RLS: when a product moves
--   from published to draft, anonymous visitors would never receive the
--   update and the product would stay visible until they reloaded.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Enquiries ───────────────────────────────────────────────────────────────

create table if not exists public.enquiries (
  id             uuid primary key default gen_random_uuid(),
  full_name      text not null check (length(btrim(full_name)) between 1 and 120),
  company_name   text not null default '' check (length(company_name) <= 160),
  phone          text not null check (phone ~ '^[+0-9 ()-]{7,25}$'),
  phone_key      text generated always as (regexp_replace(phone, '[^0-9]', '', 'g')) stored,
  email          text not null default ''
                 check (email = '' or (length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  product        text not null default '' check (length(product) <= 300),
  product_id     uuid references public.products (id) on delete set null,
  quantity       text not null default '' check (length(quantity) <= 60),
  message        text not null check (length(btrim(message)) between 1 and 4000),
  contact_method text not null default 'Phone' check (contact_method in ('Phone', 'WhatsApp', 'Email')),
  source         text not null default 'website' check (length(source) <= 40),
  status         text not null default 'new'
                 check (status in ('new', 'in_progress', 'quoted', 'won', 'closed', 'spam')),
  admin_notes    text not null default '' check (length(admin_notes) <= 8000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists enquiries_created_idx on public.enquiries (created_at desc);
create index if not exists enquiries_status_idx on public.enquiries (status, created_at desc);
create index if not exists enquiries_phone_idx on public.enquiries (phone_key, created_at desc);

drop trigger if exists enquiries_updated_at on public.enquiries;
create trigger enquiries_updated_at before update on public.enquiries
  for each row execute function public.set_updated_at();

alter table public.enquiries enable row level security;

drop policy if exists "admin read" on public.enquiries;
create policy "admin read" on public.enquiries for select using (public.is_admin());
drop policy if exists "admin update" on public.enquiries;
create policy "admin update" on public.enquiries for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin delete" on public.enquiries;
create policy "admin delete" on public.enquiries for delete using (public.is_admin());
-- Deliberately no insert policy: visitors go through submit_enquiry().

-- Payload: { full_name, company_name, phone, email, product, product_id,
--            quantity, message, contact_method, source }
create or replace function public.submit_enquiry(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id    uuid;
  v_phone   text := btrim(coalesce(payload ->> 'phone', ''));
  v_product uuid;
begin
  -- Flood protection: the same phone number at most 3 times in 10 minutes,
  -- and at most 60 enquiries site-wide per minute.
  if (select count(*) from public.enquiries
      where phone_key = regexp_replace(v_phone, '[^0-9]', '', 'g')
        and created_at > now() - interval '10 minutes') >= 3
  then
    raise exception 'Too many enquiries from this number. Please wait a few minutes or call us.'
      using errcode = 'P0001', hint = 'enquiry_rate_limited';
  end if;
  if (select count(*) from public.enquiries where created_at > now() - interval '1 minute') >= 60 then
    raise exception 'We are receiving a lot of enquiries right now. Please try again shortly.'
      using errcode = 'P0001', hint = 'enquiry_rate_limited';
  end if;

  -- Only link products the public can actually see.
  begin
    v_product := nullif(payload ->> 'product_id', '')::uuid;
  exception when invalid_text_representation then
    v_product := null;
  end;
  if v_product is not null and not exists (
    select 1 from public.products where id = v_product and status = 'published'
  ) then
    v_product := null;
  end if;

  insert into public.enquiries (
    full_name, company_name, phone, email, product, product_id,
    quantity, message, contact_method, source
  ) values (
    btrim(coalesce(payload ->> 'full_name', '')),
    btrim(coalesce(payload ->> 'company_name', '')),
    v_phone,
    lower(btrim(coalesce(payload ->> 'email', ''))),
    btrim(coalesce(payload ->> 'product', '')),
    v_product,
    btrim(coalesce(payload ->> 'quantity', '')),
    btrim(coalesce(payload ->> 'message', '')),
    coalesce(nullif(payload ->> 'contact_method', ''), 'Phone'),
    left(coalesce(nullif(payload ->> 'source', ''), 'website'), 40)
  )
  returning id into new_id;

  return new_id;
end $$;

revoke all on function public.submit_enquiry(jsonb) from public;
grant execute on function public.submit_enquiry(jsonb) to anon, authenticated;

-- ── Live catalogue revision signal ──────────────────────────────────────────

create table if not exists public.catalogue_revision (
  id         smallint primary key default 1 check (id = 1),
  revision   bigint not null default 0,
  changed_at timestamptz not null default now()
);
insert into public.catalogue_revision (id) values (1) on conflict (id) do nothing;

alter table public.catalogue_revision enable row level security;
drop policy if exists "public read" on public.catalogue_revision;
create policy "public read" on public.catalogue_revision for select using (true);
-- No write policies: only the trigger function below (security definer) bumps it.

create or replace function public.bump_catalogue_revision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.catalogue_revision set revision = revision + 1, changed_at = now() where id = 1;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'brands', 'brand_images', 'product_families', 'products', 'product_variants',
    'specifications', 'product_applications', 'product_images', 'product_options',
    'product_option_values', 'product_variant_option_values', 'site_images'
  ] loop
    execute format('drop trigger if exists %I_bump_revision on public.%I', t, t);
    execute format(
      'create trigger %I_bump_revision after insert or update or delete on public.%I
         for each statement execute function public.bump_catalogue_revision()', t, t
    );
  end loop;
end $$;

-- Publish the signal row (everyone) and enquiries (admins only, via RLS) to Realtime.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['catalogue_revision', 'enquiries'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- ════════ seed.sql ════════
-- GENERATED by scripts/generate-seed-sql.ts from src/catalogue/seed.ts — do not edit by hand.
-- Safe to re-run: existing rows are left untouched.
begin;
insert into public.categories (id, slug, name, description, sort_order) values
  ('00000000-0000-4000-c000-000100000001', 'switches', 'Switches', 'Limit switches, micro switches, rotary, foot, pull cord and beltsway switches.', 0),
  ('00000000-0000-4000-c000-000100000002', 'sensors', 'Sensors', 'Inductive, capacitive and photoelectric sensors for non-contact detection.', 1),
  ('00000000-0000-4000-c000-000100000003', 'counters-and-measuring', 'Counters & Measuring Machines', 'Mechanical stroke and revolution counters and length measuring machines.', 2),
  ('00000000-0000-4000-c000-000100000004', 'potentiometers', 'Potentiometers', 'Wire wound and conductive plastic potentiometers.', 3),
  ('00000000-0000-4000-c000-000100000005', 'plugs-and-sockets', 'Plugs & Sockets', 'Industrial plugs, sockets, connectors and wall mounting sockets.', 4),
  ('00000000-0000-4000-c000-000100000006', 'distribution-and-junction-boxes', 'Distribution & Junction Boxes', 'Distribution boxes with interlock, IP67 distribution boxes and junction boxes.', 5),
  ('00000000-0000-4000-c000-000100000007', 'power-supplies', 'SMPS', 'Switched mode power supplies for control panels and automation equipment.', 6),
  ('00000000-0000-4000-c000-000100000008', 'relays', 'Solid State Relays', 'Solid state relays for contactless load switching.', 7),
  ('00000000-0000-4000-c000-000100000009', 'signalling', 'Tower Lights', 'Tower lights for machine and process status signalling.', 8),
  ('00000000-0000-4000-c000-000100000010', 'cable-management', 'Lugs, Ties & Sleeving', 'Cable lugs, cable ties, tie mounts and sleeving.', 9),
  ('00000000-0000-4000-c000-000100000011', 'panel-accessories', 'Panel Fans & Accessories', 'Panel fans, telescopic brushes and other panel accessories.', 10)
on conflict do nothing;

insert into public.brands (id, slug, name, description, website, logo_url, is_authorized_dealer, sort_order) values
  ('00000000-0000-4000-c000-000200000001', 'jai-balaji', 'Jai Balaji', 'Recognition of Quality Plus. ISO 9001:2008 certified.', '', '/brands/jai-balaji.jpg', true, 0),
  ('00000000-0000-4000-c000-000200000002', 'dolphin-automation', 'Dolphin Automation', 'DA — Appreciating Quality Automation.', '', '/brands/dolphin-automation.jpg', true, 1),
  ('00000000-0000-4000-c000-000200000003', 'kaycee', 'Kaycee', 'Kaycee Industries Ltd.', '', '', false, 2),
  ('00000000-0000-4000-c000-000200000004', 'pankaj', 'Pankaj', 'Estd. 1959.', '', '/brands/pankaj.jpg', false, 3),
  ('00000000-0000-4000-c000-000200000005', 'protect-electricals', 'Protect Electricals', 'Manufactured in-house by Protect Electricals.', '', '', false, 4),
  ('00000000-0000-4000-c000-000200000006', 'essen', 'Essen', '', '', '', false, 5),
  ('00000000-0000-4000-c000-000200000007', 'salzer', 'Salzer', '', '', '', false, 6),
  ('00000000-0000-4000-c000-000200000008', 'mean-well', 'Mean Well', '', '', '', false, 7),
  ('00000000-0000-4000-c000-000200000009', 'lubi', 'Lubi', '', '', '', false, 8),
  ('00000000-0000-4000-c000-000200000010', 'dowells', 'Dowells', '', '', '', false, 9),
  ('00000000-0000-4000-c000-000200000011', '3d', '3D', '', '', '', false, 10),
  ('00000000-0000-4000-c000-000200000012', 'dollex', 'Dollex', '', '', '', false, 11)
on conflict do nothing;

insert into public.product_families (id, slug, name, category_id, brand_id, description, sort_order) values
  ('00000000-0000-4000-c000-000300000001', 'limit-switches', 'Limit Switches', '00000000-0000-4000-c000-000100000001', null, 'Limit switches for position and presence detection.', 0),
  ('00000000-0000-4000-c000-000300000002', 'micro-switches', 'Micro Switches', '00000000-0000-4000-c000-000100000001', null, 'Snap action micro switches.', 1),
  ('00000000-0000-4000-c000-000300000003', 'foot-pull-cord-beltsway-switches', 'Foot, Pull Cord & Beltsway Switches', '00000000-0000-4000-c000-000100000001', null, 'Operator and conveyor safety switches.', 2),
  ('00000000-0000-4000-c000-000300000004', 'rotary-switches', 'Rotary Switches', '00000000-0000-4000-c000-000100000001', null, 'Multi-position rotary switches.', 3),
  ('00000000-0000-4000-c000-000300000005', 'proximity-sensors', 'Proximity Sensors', '00000000-0000-4000-c000-000100000002', null, 'Inductive and capacitive proximity sensors.', 4),
  ('00000000-0000-4000-c000-000300000006', 'counters', 'Mechanical Counters', '00000000-0000-4000-c000-000100000003', null, 'Mechanical stroke and revolution counters.', 5),
  ('00000000-0000-4000-c000-000300000007', 'wire-wound-potentiometers', 'Wire Wound Potentiometers', '00000000-0000-4000-c000-000100000004', null, 'Single turn wire wound potentiometers.', 6),
  ('00000000-0000-4000-c000-000300000008', 'conductive-plastic-potentiometers', 'Conductive Plastic Potentiometers', '00000000-0000-4000-c000-000100000004', null, 'Rotary and linear conductive plastic potentiometers.', 7),
  ('00000000-0000-4000-c000-000300000009', 'industrial-plugs-and-sockets', 'Industrial Plugs & Sockets', '00000000-0000-4000-c000-000100000005', null, 'Industrial plugs, sockets and connectors.', 8),
  ('00000000-0000-4000-c000-000300000010', 'cable-lugs', 'Cable Lugs', '00000000-0000-4000-c000-000100000010', null, 'Lugs for terminating cables.', 9),
  ('00000000-0000-4000-c000-000300000011', 'cable-ties-and-mounts', 'Cable Ties & Mounts', '00000000-0000-4000-c000-000100000010', null, 'Cable ties and tie mounts.', 10)
on conflict do nothing;

insert into public.products (id, slug, name, category_id, brand_id, family_id, short_description, description, featured, status, sort_order) values
  ('00000000-0000-4000-c000-000400000001', 'jai-balaji-distribution-box-with-interlock', 'Jai Balaji Distribution Box with Interlock', '00000000-0000-4000-c000-000100000006', '00000000-0000-4000-c000-000200000001', null, 'Distribution boxes with interlock for welding, machine tools etc. Available in IRL and DB configurations.', '', true, 'published', 0),
  ('00000000-0000-4000-c000-000400000002', 'jai-balaji-engineering-plastic-ip67-distribution-boxes', 'Jai Balaji Engineering Plastic IP67 Distribution Boxes', '00000000-0000-4000-c000-000100000006', '00000000-0000-4000-c000-000200000001', null, 'IP67 engineering plastic distribution boxes — UL listed V2 flame retardant grade, 960° glow wire tested, anti-corrosive, anti-acid, unbreakable and fully insulated.', '', true, 'published', 1),
  ('00000000-0000-4000-c000-000400000003', 'jai-balaji-engineering-plastic-ip67-junction-boxes', 'Jai Balaji Engineering Plastic IP67 Junction Boxes with Connectors', '00000000-0000-4000-c000-000100000006', '00000000-0000-4000-c000-000200000001', null, 'IP67 engineering plastic junction boxes with connectors, available in six sizes.', '', false, 'published', 2),
  ('00000000-0000-4000-c000-000400000004', 'jai-balaji-industrial-plugs', 'Jai Balaji Industrial Plugs', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'Industrial plugs in 16, 32 and 63 Amps, straight and angled, 2 pole + earth and 3 pole + N + earth, IP44 and IP67.', '', true, 'published', 3),
  ('00000000-0000-4000-c000-000400000005', 'jai-balaji-industrial-sockets', 'Jai Balaji Industrial Sockets', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'Industrial sockets in 16, 32 and 63 Amps, 2 pole + earth and 3 pole + N + earth, IP44 and IP67.', '', false, 'published', 4),
  ('00000000-0000-4000-c000-000400000006', 'jai-balaji-wall-mounting-sockets', 'Jai Balaji Wall Mounting Sockets', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'Wall mounting industrial sockets in enclosures.', '', false, 'published', 5),
  ('00000000-0000-4000-c000-000400000007', 'jai-balaji-industrial-connectors', 'Jai Balaji Industrial Connectors', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'Industrial in-line connectors in 16 & 32 Amps and 63 Amps.', '', false, 'published', 6),
  ('00000000-0000-4000-c000-000400000008', 'jai-balaji-125-amps-plug-and-connector', 'Jai Balaji 125 Amps Plug & Connector', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'New 125 Amps industrial plug and 125 Amps connector.', '', false, 'published', 7),
  ('00000000-0000-4000-c000-000400000009', 'jai-balaji-125-amps-sockets', 'Jai Balaji 125 Amps Sockets', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'New 125 Amps industrial sockets in straight and angled versions.', '', false, 'published', 8),
  ('00000000-0000-4000-c000-000400000010', 'jai-balaji-16-amps-2-pin-plug-and-socket', 'Jai Balaji 16 Amps 2 Pin Plug & Socket', '00000000-0000-4000-c000-000100000005', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000009', 'New 16 Amps 2 pin plug and 16 Amps 2 pin socket.', '', false, 'published', 9),
  ('00000000-0000-4000-c000-000400000011', 'jai-balaji-heavy-duty-limit-switches-jb2700', 'Jai Balaji Heavy Duty Limit Switches JB2700', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'JB2700 heavy duty limit switches.', '', false, 'published', 10),
  ('00000000-0000-4000-c000-000400000012', 'jai-balaji-heavy-duty-limit-switches-jc1125', 'Jai Balaji Heavy Duty Limit Switches JC1125', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'JC1125 heavy duty limit switches.', '', false, 'published', 11),
  ('00000000-0000-4000-c000-000400000013', 'jai-balaji-epha-flame-proof-switches', 'Jai Balaji EPHA Flame Proof Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'EPHA flame proof limit switches.', '', false, 'published', 12),
  ('00000000-0000-4000-c000-000400000014', 'jai-balaji-cee-em-45-series-limit-switches', 'Jai Balaji CEE EM 45 Series Limit Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'CEE EM 45 series limit switches.', '', false, 'published', 13),
  ('00000000-0000-4000-c000-000400000015', 'jai-balaji-jw-series-limit-switches', 'Jai Balaji JW Series Limit Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'JW series limit switches.', '', false, 'published', 14),
  ('00000000-0000-4000-c000-000400000016', 'jai-balaji-bc-9-limit-switches', 'Jai Balaji BC 9 Limit Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'BC 9 limit switches with a wide choice of actuators, in 1 NO + 1 NC and 2 NO + 2 NC contact versions.', '', true, 'published', 15),
  ('00000000-0000-4000-c000-000400000017', 'jai-balaji-bc-9-mini-limit-switches', 'Jai Balaji BC 9 Mini Limit Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'BC 9 mini limit switches for compact installations.', '', false, 'published', 16),
  ('00000000-0000-4000-c000-000400000018', 'jai-balaji-bc-9-t-limit-switches', 'Jai Balaji BC 9 T Limit Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'BC 9 T limit switches, 1 NO + 1 NC only.', '', false, 'published', 17),
  ('00000000-0000-4000-c000-000400000019', 'jai-balaji-precision-limit-switches', 'Jai Balaji Precision Limit Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'Precision limit switches.', '', false, 'published', 18),
  ('00000000-0000-4000-c000-000400000020', 'jai-balaji-miniature-snap-action-switches', 'Jai Balaji Miniature Snap Action Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000002', 'Miniature snap action (micro) switches with plain, lever and roller lever actuators.', '', false, 'published', 19),
  ('00000000-0000-4000-c000-000400000021', 'jai-balaji-foot-switch', 'Jai Balaji Foot Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000003', 'Foot switches, available with or without guard.', '', false, 'published', 20),
  ('00000000-0000-4000-c000-000400000022', 'jai-balaji-pull-cord-switch', 'Jai Balaji Pull Cord Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000003', 'Pull cord switches for conveyor emergency stopping.', '', false, 'published', 21),
  ('00000000-0000-4000-c000-000400000023', 'jai-balaji-beltsway-switch', 'Jai Balaji Beltsway Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000003', 'Beltsway switches for detecting conveyor belt misalignment.', '', false, 'published', 22),
  ('00000000-0000-4000-c000-000400000024', 'jai-balaji-jls-series-limit-switch', 'Jai Balaji JLS Series Limit Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000001', '00000000-0000-4000-c000-000300000001', 'JLS series limit switches from Jai Balaji.', '', false, 'draft', 23),
  ('00000000-0000-4000-c000-000400000025', 'jai-balaji-telescopic-brush', 'Jai Balaji Telescopic Brush', '00000000-0000-4000-c000-000100000011', '00000000-0000-4000-c000-000200000001', null, 'Telescopic brushes from Jai Balaji.', '', false, 'published', 24),
  ('00000000-0000-4000-c000-000400000026', 'jai-balaji-tower-lights', 'Jai Balaji Tower Lights', '00000000-0000-4000-c000-000100000009', '00000000-0000-4000-c000-000200000001', null, 'Tower lights from Jai Balaji for machine status signalling.', '', false, 'published', 25),
  ('00000000-0000-4000-c000-000400000027', 'da-inductive-proximity-sensors', 'DA Inductive Proximity Sensors', '00000000-0000-4000-c000-000100000002', '00000000-0000-4000-c000-000200000002', '00000000-0000-4000-c000-000300000005', 'Inductive proximity sensors in cylindrical, rectangular, plug-in and special body styles. Ask us for the output and wiring versions available in your size.', '', true, 'published', 26),
  ('00000000-0000-4000-c000-000400000028', 'da-capacitive-proximity-sensors', 'DA Capacitive Proximity Sensors', '00000000-0000-4000-c000-000100000002', '00000000-0000-4000-c000-000200000002', '00000000-0000-4000-c000-000300000005', 'Capacitive proximity sensors in M12, M18, M30 and M50 sizes.', '', false, 'published', 27),
  ('00000000-0000-4000-c000-000400000029', 'da-photoelectric-sensors', 'DA Photoelectric Sensors', '00000000-0000-4000-c000-000100000002', '00000000-0000-4000-c000-000200000002', null, 'Photoelectric sensors for non-contact detection using a light beam.', '', false, 'published', 28),
  ('00000000-0000-4000-c000-000400000030', 'da-solid-state-relay', 'DA Solid State Relay (SSR)', '00000000-0000-4000-c000-000100000008', '00000000-0000-4000-c000-000200000002', null, 'Solid state relays for switching loads without mechanical contacts.', '', false, 'published', 29),
  ('00000000-0000-4000-c000-000400000031', 'kaycee-junior-stroke-counter', 'Kaycee Junior Stroke Counter', '00000000-0000-4000-c000-000100000003', '00000000-0000-4000-c000-000200000003', '00000000-0000-4000-c000-000300000006', '5 digit mechanical junior stroke counters with knob reset.', '', false, 'published', 30),
  ('00000000-0000-4000-c000-000400000032', 'kaycee-senior-stroke-counter', 'Kaycee Senior Stroke Counter', '00000000-0000-4000-c000-000100000003', '00000000-0000-4000-c000-000200000003', '00000000-0000-4000-c000-000300000006', '5 digit mechanical senior stroke counter with quick reset.', '', false, 'published', 31),
  ('00000000-0000-4000-c000-000400000033', 'kaycee-senior-revolution-counter', 'Kaycee Senior Revolution Counter', '00000000-0000-4000-c000-000100000003', '00000000-0000-4000-c000-000200000003', '00000000-0000-4000-c000-000300000006', '5 digit mechanical senior revolution counters with quick reset.', '', true, 'published', 32),
  ('00000000-0000-4000-c000-000400000034', 'kaycee-measuring-machine', 'Kaycee Measuring Machine', '00000000-0000-4000-c000-000100000003', '00000000-0000-4000-c000-000200000003', null, '5 digit measuring machines with quick reset, available with knurled aluminium wheels or rubber covered wheels.', '', true, 'published', 33),
  ('00000000-0000-4000-c000-000400000035', 'kaycee-micro-switches', 'Kaycee Micro Switches', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000003', '00000000-0000-4000-c000-000300000002', 'Kaycee micro switches with concealed terminals, in a wide range of actuator types and in metal enclosure with LH or RH conduit entry.', '', false, 'published', 34),
  ('00000000-0000-4000-c000-000400000036', 'pankaj-single-turn-wire-wound-potentiometers', 'Pankaj Single Turn Wire Wound Potentiometers', '00000000-0000-4000-c000-000100000004', '00000000-0000-4000-c000-000200000004', '00000000-0000-4000-c000-000300000007', 'Single turn wire wound potentiometers from 1 Watt to 15 Watt. R.W-1 and R.W-3 are also available with high engineering plastic shaft.', '', true, 'published', 35),
  ('00000000-0000-4000-c000-000400000037', 'pankaj-military-grade-potentiometers', 'Pankaj Military Grade Potentiometers (IP 65)', '00000000-0000-4000-c000-000100000004', '00000000-0000-4000-c000-000200000004', '00000000-0000-4000-c000-000300000007', 'Military grade IP 65 potentiometers.', '', false, 'published', 36),
  ('00000000-0000-4000-c000-000400000038', 'pankaj-rotary-conductive-plastic-servo-potentiometers', 'Pankaj Rotary Conductive Plastic Servo Potentiometers', '00000000-0000-4000-c000-000100000004', '00000000-0000-4000-c000-000200000004', '00000000-0000-4000-c000-000300000008', 'Rotary conductive plastic servo potentiometers, including a hollow shaft version.', '', false, 'published', 37),
  ('00000000-0000-4000-c000-000400000039', 'pankaj-linear-conductive-plastic-potentiometers', 'Pankaj Linear Conductive Plastic Potentiometers', '00000000-0000-4000-c000-000100000004', '00000000-0000-4000-c000-000200000004', '00000000-0000-4000-c000-000300000008', 'Linear conductive plastic potentiometers with 10 mm and 20 mm travel.', '', false, 'published', 38),
  ('00000000-0000-4000-c000-000400000040', 'pankaj-short-stroke-conductive-plastic-potentiometer', 'Pankaj Short Stroke Conductive Plastic Potentiometer', '00000000-0000-4000-c000-000100000004', '00000000-0000-4000-c000-000200000004', '00000000-0000-4000-c000-000300000008', 'Short stroke conductive plastic potentiometer with lead and connector.', '', false, 'published', 39),
  ('00000000-0000-4000-c000-000400000041', 'pankaj-multi-wire-conductive-plastic-potentiometer', 'Pankaj Multi Wire Conductive Plastic Potentiometer', '00000000-0000-4000-c000-000100000004', '00000000-0000-4000-c000-000200000004', '00000000-0000-4000-c000-000300000008', 'New multi wire conductive plastic potentiometer with lead and connector.', '', false, 'published', 40),
  ('00000000-0000-4000-c000-000400000042', 'essen-limit-switch', 'Essen Limit Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000006', '00000000-0000-4000-c000-000300000001', 'Essen limit switches for position and presence detection.', '', false, 'published', 41),
  ('00000000-0000-4000-c000-000400000043', 'essen-micro-switch', 'Essen Micro Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000006', '00000000-0000-4000-c000-000300000002', 'Essen micro switches for snap action switching.', '', false, 'published', 42),
  ('00000000-0000-4000-c000-000400000044', 'salzer-rotary-switch', 'Salzer Rotary Switch', '00000000-0000-4000-c000-000100000001', '00000000-0000-4000-c000-000200000007', '00000000-0000-4000-c000-000300000004', 'Salzer rotary switches for selection and changeover in control circuits.', '', false, 'published', 43),
  ('00000000-0000-4000-c000-000400000045', 'mean-well-smps', 'Mean Well SMPS', '00000000-0000-4000-c000-000100000007', '00000000-0000-4000-c000-000200000008', null, 'Mean Well switched mode power supplies.', '', false, 'published', 44),
  ('00000000-0000-4000-c000-000400000046', 'lubi-smps', 'Lubi SMPS', '00000000-0000-4000-c000-000100000007', '00000000-0000-4000-c000-000200000009', null, 'Lubi switched mode power supplies.', '', false, 'published', 45),
  ('00000000-0000-4000-c000-000400000047', 'protect-electricals-tower-lights', 'Protect Electricals Tower Lights', '00000000-0000-4000-c000-000100000009', '00000000-0000-4000-c000-000200000005', null, 'Tower lights manufactured by Protect Electricals.', '', false, 'published', 46),
  ('00000000-0000-4000-c000-000400000048', 'protect-electricals-sleeving', 'Protect Electricals Sleeving (All Types)', '00000000-0000-4000-c000-000100000010', '00000000-0000-4000-c000-000200000005', null, 'All types of sleeving, manufactured by Protect Electricals.', '', false, 'published', 47),
  ('00000000-0000-4000-c000-000400000049', 'dowells-cable-lugs', 'Dowells Cable Lugs', '00000000-0000-4000-c000-000100000010', '00000000-0000-4000-c000-000200000010', '00000000-0000-4000-c000-000300000010', 'Dowells cable lugs.', '', false, 'published', 48),
  ('00000000-0000-4000-c000-000400000050', '3d-cable-lugs', '3D Cable Lugs', '00000000-0000-4000-c000-000100000010', '00000000-0000-4000-c000-000200000011', '00000000-0000-4000-c000-000300000010', '3D cable lugs.', '', false, 'published', 49),
  ('00000000-0000-4000-c000-000400000051', 'dollex-ehi-lugs', 'Dollex EHI Lugs', '00000000-0000-4000-c000-000100000010', '00000000-0000-4000-c000-000200000012', '00000000-0000-4000-c000-000300000010', 'EHI lugs from Dollex.', '', false, 'published', 50),
  ('00000000-0000-4000-c000-000400000052', 'dollex-cable-ties', 'Dollex Cable Ties', '00000000-0000-4000-c000-000100000010', '00000000-0000-4000-c000-000200000012', '00000000-0000-4000-c000-000300000011', 'Dollex cable ties.', '', false, 'published', 51),
  ('00000000-0000-4000-c000-000400000053', 'dollex-tie-mounts', 'Dollex Tie Mounts', '00000000-0000-4000-c000-000100000010', '00000000-0000-4000-c000-000200000012', '00000000-0000-4000-c000-000300000011', 'Dollex tie mounts for fixing cable ties.', '', false, 'published', 52),
  ('00000000-0000-4000-c000-000400000054', 'dollex-panel-fan', 'Dollex Panel Fan', '00000000-0000-4000-c000-000100000011', '00000000-0000-4000-c000-000200000012', null, 'Dollex panel fans for control panel ventilation.', '', false, 'published', 53)
on conflict do nothing;

insert into public.product_variants (id, product_id, model_number, name, is_active, sort_order) values
  ('00000000-0000-4000-c000-000700000001', '00000000-0000-4000-c000-000400000001', 'IRL 636363 MI', '', true, 0),
  ('00000000-0000-4000-c000-000700000002', '00000000-0000-4000-c000-000400000001', 'IRL 323232 MI', '', true, 1),
  ('00000000-0000-4000-c000-000700000003', '00000000-0000-4000-c000-000400000001', 'IRL 161616 MI', '', true, 2),
  ('00000000-0000-4000-c000-000700000004', '00000000-0000-4000-c000-000400000001', 'IRL 63 MI', '', true, 3),
  ('00000000-0000-4000-c000-000700000005', '00000000-0000-4000-c000-000400000001', 'IRL 32 MI', '', true, 4),
  ('00000000-0000-4000-c000-000700000006', '00000000-0000-4000-c000-000400000001', 'IRL 16 MI', '', true, 5),
  ('00000000-0000-4000-c000-000700000007', '00000000-0000-4000-c000-000400000001', 'DB 636363 MI', '', true, 6),
  ('00000000-0000-4000-c000-000700000008', '00000000-0000-4000-c000-000400000001', 'DB 633216 MI', '', true, 7),
  ('00000000-0000-4000-c000-000700000009', '00000000-0000-4000-c000-000400000001', 'DB 323232 MI', '', true, 8),
  ('00000000-0000-4000-c000-000700000010', '00000000-0000-4000-c000-000400000001', 'DB 161616 MI', '', true, 9),
  ('00000000-0000-4000-c000-000700000011', '00000000-0000-4000-c000-000400000001', 'DB 3216 M', '', true, 10),
  ('00000000-0000-4000-c000-000700000012', '00000000-0000-4000-c000-000400000002', '216-65 MI', '', true, 0),
  ('00000000-0000-4000-c000-000700000013', '00000000-0000-4000-c000-000400000002', '216-35 MI', '', true, 1),
  ('00000000-0000-4000-c000-000700000014', '00000000-0000-4000-c000-000400000002', '216-15 MI', '', true, 2),
  ('00000000-0000-4000-c000-000700000015', '00000000-0000-4000-c000-000400000002', '216-34 MI', '', true, 3),
  ('00000000-0000-4000-c000-000700000016', '00000000-0000-4000-c000-000400000002', '216-315 I', '', true, 4),
  ('00000000-0000-4000-c000-000700000017', '00000000-0000-4000-c000-000400000002', '216-344 I', '', true, 5),
  ('00000000-0000-4000-c000-000700000018', '00000000-0000-4000-c000-000400000002', '216-155 I', '', true, 6),
  ('00000000-0000-4000-c000-000700000019', '00000000-0000-4000-c000-000400000002', '216-355', '', true, 7),
  ('00000000-0000-4000-c000-000700000020', '00000000-0000-4000-c000-000400000002', '216-344', '', true, 8),
  ('00000000-0000-4000-c000-000700000021', '00000000-0000-4000-c000-000400000002', '216-155', '', true, 9),
  ('00000000-0000-4000-c000-000700000022', '00000000-0000-4000-c000-000400000002', '216-153', '', true, 10),
  ('00000000-0000-4000-c000-000700000023', '00000000-0000-4000-c000-000400000002', '216-333', '', true, 11),
  ('00000000-0000-4000-c000-000700000024', '00000000-0000-4000-c000-000400000002', '216-1333', '', true, 12),
  ('00000000-0000-4000-c000-000700000025', '00000000-0000-4000-c000-000400000002', '216-133M', '', true, 13),
  ('00000000-0000-4000-c000-000700000026', '00000000-0000-4000-c000-000400000002', 'WM 16 I', '', true, 14),
  ('00000000-0000-4000-c000-000700100001', '00000000-0000-4000-c000-000400000003', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100002', '00000000-0000-4000-c000-000400000003', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100003', '00000000-0000-4000-c000-000400000003', '', '', true, 2),
  ('00000000-0000-4000-c000-000700100004', '00000000-0000-4000-c000-000400000003', '', '', true, 3),
  ('00000000-0000-4000-c000-000700100005', '00000000-0000-4000-c000-000400000003', '', '', true, 4),
  ('00000000-0000-4000-c000-000700100006', '00000000-0000-4000-c000-000400000003', '', '', true, 5),
  ('00000000-0000-4000-c000-000700000027', '00000000-0000-4000-c000-000400000004', 'J20 3 SP', '', true, 0),
  ('00000000-0000-4000-c000-000700000028', '00000000-0000-4000-c000-000400000004', 'J20 3 AP', '', true, 1),
  ('00000000-0000-4000-c000-000700000029', '00000000-0000-4000-c000-000400000004', 'J32 3 SP', '', true, 2),
  ('00000000-0000-4000-c000-000700000030', '00000000-0000-4000-c000-000400000004', 'J20 5 SP', '', true, 3),
  ('00000000-0000-4000-c000-000700000031', '00000000-0000-4000-c000-000400000004', 'J32 5 SP', '', true, 4),
  ('00000000-0000-4000-c000-000700000032', '00000000-0000-4000-c000-000400000004', 'J63 5 SP', '', true, 5),
  ('00000000-0000-4000-c000-000700000033', '00000000-0000-4000-c000-000400000005', 'J20 3 SS', '', true, 0),
  ('00000000-0000-4000-c000-000700000034', '00000000-0000-4000-c000-000400000005', 'J20 3 AS', '', true, 1),
  ('00000000-0000-4000-c000-000700000035', '00000000-0000-4000-c000-000400000005', 'J32 3 AS', '', true, 2),
  ('00000000-0000-4000-c000-000700000036', '00000000-0000-4000-c000-000400000005', 'J16 5 AS', '', true, 3),
  ('00000000-0000-4000-c000-000700000037', '00000000-0000-4000-c000-000400000005', 'J32 5 AS', '', true, 4),
  ('00000000-0000-4000-c000-000700000038', '00000000-0000-4000-c000-000400000005', 'J63 5 AS', '', true, 5),
  ('00000000-0000-4000-c000-000700100007', '00000000-0000-4000-c000-000400000007', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100008', '00000000-0000-4000-c000-000400000007', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100009', '00000000-0000-4000-c000-000400000008', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100010', '00000000-0000-4000-c000-000400000008', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100011', '00000000-0000-4000-c000-000400000009', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100012', '00000000-0000-4000-c000-000400000009', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100013', '00000000-0000-4000-c000-000400000010', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100014', '00000000-0000-4000-c000-000400000010', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100015', '00000000-0000-4000-c000-000400000016', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100016', '00000000-0000-4000-c000-000400000016', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100017', '00000000-0000-4000-c000-000400000021', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100018', '00000000-0000-4000-c000-000400000021', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100019', '00000000-0000-4000-c000-000400000027', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100020', '00000000-0000-4000-c000-000400000027', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100021', '00000000-0000-4000-c000-000400000027', '', '', true, 2),
  ('00000000-0000-4000-c000-000700100022', '00000000-0000-4000-c000-000400000027', '', '', true, 3),
  ('00000000-0000-4000-c000-000700100023', '00000000-0000-4000-c000-000400000027', '', '', true, 4),
  ('00000000-0000-4000-c000-000700100024', '00000000-0000-4000-c000-000400000027', '', '', true, 5),
  ('00000000-0000-4000-c000-000700100025', '00000000-0000-4000-c000-000400000027', '', '', true, 6),
  ('00000000-0000-4000-c000-000700100026', '00000000-0000-4000-c000-000400000027', '', '', true, 7),
  ('00000000-0000-4000-c000-000700100027', '00000000-0000-4000-c000-000400000027', '', '', true, 8),
  ('00000000-0000-4000-c000-000700100028', '00000000-0000-4000-c000-000400000027', '', '', true, 9),
  ('00000000-0000-4000-c000-000700100029', '00000000-0000-4000-c000-000400000027', '', '', true, 10),
  ('00000000-0000-4000-c000-000700100030', '00000000-0000-4000-c000-000400000027', '', '', true, 11),
  ('00000000-0000-4000-c000-000700100031', '00000000-0000-4000-c000-000400000027', '', '', true, 12),
  ('00000000-0000-4000-c000-000700100032', '00000000-0000-4000-c000-000400000027', '', '', true, 13),
  ('00000000-0000-4000-c000-000700100033', '00000000-0000-4000-c000-000400000027', '', '', true, 14),
  ('00000000-0000-4000-c000-000700100034', '00000000-0000-4000-c000-000400000027', '', '', true, 15),
  ('00000000-0000-4000-c000-000700100035', '00000000-0000-4000-c000-000400000027', '', '', true, 16),
  ('00000000-0000-4000-c000-000700100036', '00000000-0000-4000-c000-000400000027', '', '', true, 17),
  ('00000000-0000-4000-c000-000700100037', '00000000-0000-4000-c000-000400000027', '', '', true, 18),
  ('00000000-0000-4000-c000-000700100038', '00000000-0000-4000-c000-000400000027', '', '', true, 19),
  ('00000000-0000-4000-c000-000700100039', '00000000-0000-4000-c000-000400000027', '', '', true, 20),
  ('00000000-0000-4000-c000-000700100040', '00000000-0000-4000-c000-000400000027', '', '', true, 21),
  ('00000000-0000-4000-c000-000700100041', '00000000-0000-4000-c000-000400000028', '', '', true, 0),
  ('00000000-0000-4000-c000-000700100042', '00000000-0000-4000-c000-000400000028', '', '', true, 1),
  ('00000000-0000-4000-c000-000700100043', '00000000-0000-4000-c000-000400000028', '', '', true, 2),
  ('00000000-0000-4000-c000-000700100044', '00000000-0000-4000-c000-000400000028', '', '', true, 3),
  ('00000000-0000-4000-c000-000700000039', '00000000-0000-4000-c000-000400000031', 'JS', '', true, 0),
  ('00000000-0000-4000-c000-000700000040', '00000000-0000-4000-c000-000400000031', 'JS5/CR/X2', '', true, 1),
  ('00000000-0000-4000-c000-000700000041', '00000000-0000-4000-c000-000400000032', 'ST', '', true, 0),
  ('00000000-0000-4000-c000-000700000042', '00000000-0000-4000-c000-000400000033', 'SR', '', true, 0),
  ('00000000-0000-4000-c000-000700000043', '00000000-0000-4000-c000-000400000033', 'SR5RL/DB/1:2', '', true, 1),
  ('00000000-0000-4000-c000-000700000044', '00000000-0000-4000-c000-000400000034', 'MM2', '', true, 0),
  ('00000000-0000-4000-c000-000700000045', '00000000-0000-4000-c000-000400000034', 'MM3', '', true, 1),
  ('00000000-0000-4000-c000-000700000046', '00000000-0000-4000-c000-000400000034', 'MM4', '', true, 2),
  ('00000000-0000-4000-c000-000700000047', '00000000-0000-4000-c000-000400000034', 'MM5', '', true, 3),
  ('00000000-0000-4000-c000-000700000048', '00000000-0000-4000-c000-000400000034', 'MM7', '', true, 4),
  ('00000000-0000-4000-c000-000700000049', '00000000-0000-4000-c000-000400000035', 'K1B9433/RH', 'Protected overtravel plunger in enclosure, right hand conduit entry', true, 0),
  ('00000000-0000-4000-c000-000700000050', '00000000-0000-4000-c000-000400000036', 'R.W-1', '', true, 0),
  ('00000000-0000-4000-c000-000700000051', '00000000-0000-4000-c000-000400000036', 'R.W-3', '', true, 1),
  ('00000000-0000-4000-c000-000700000052', '00000000-0000-4000-c000-000400000036', 'R.W-5', '', true, 2),
  ('00000000-0000-4000-c000-000700000053', '00000000-0000-4000-c000-000400000036', 'R.W-7.5', '', true, 3),
  ('00000000-0000-4000-c000-000700000054', '00000000-0000-4000-c000-000400000036', 'R.W-15', '', true, 4),
  ('00000000-0000-4000-c000-000700000055', '00000000-0000-4000-c000-000400000037', 'JR.W-1', '', true, 0),
  ('00000000-0000-4000-c000-000700000056', '00000000-0000-4000-c000-000400000037', 'SR.W-3', '', true, 1),
  ('00000000-0000-4000-c000-000700000057', '00000000-0000-4000-c000-000400000038', 'RCP-35-A', '', true, 0),
  ('00000000-0000-4000-c000-000700000058', '00000000-0000-4000-c000-000400000038', 'RCP-35-AG', '', true, 1),
  ('00000000-0000-4000-c000-000700000059', '00000000-0000-4000-c000-000400000038', 'RCP-50-A', '', true, 2),
  ('00000000-0000-4000-c000-000700000060', '00000000-0000-4000-c000-000400000038', 'HSCP-50-A', 'Hollow shaft', true, 3),
  ('00000000-0000-4000-c000-000700000061', '00000000-0000-4000-c000-000400000039', 'LCP-10', '', true, 0),
  ('00000000-0000-4000-c000-000700000062', '00000000-0000-4000-c000-000400000039', 'LCP-20', '', true, 1),
  ('00000000-0000-4000-c000-000700000063', '00000000-0000-4000-c000-000400000040', 'LCP-20-V', '', true, 0),
  ('00000000-0000-4000-c000-000700000064', '00000000-0000-4000-c000-000400000041', 'MW-CP-20', '', true, 0)
on conflict do nothing;

insert into public.product_options (id, product_id, name, sort_order) values
  ('00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000400000003', 'Size', 0),
  ('00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000400000004', 'Current rating', 0),
  ('00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000400000004', 'Construction', 1),
  ('00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000400000004', 'Poles', 2),
  ('00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000400000004', 'Protection', 3),
  ('00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000400000005', 'Current rating', 0),
  ('00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000400000005', 'Construction', 1),
  ('00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000400000005', 'Poles', 2),
  ('00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000400000005', 'Protection', 3),
  ('00000000-0000-4000-c000-000800000010', '00000000-0000-4000-c000-000400000007', 'Current rating', 0),
  ('00000000-0000-4000-c000-000800000011', '00000000-0000-4000-c000-000400000008', 'Type', 0),
  ('00000000-0000-4000-c000-000800000012', '00000000-0000-4000-c000-000400000009', 'Construction', 0),
  ('00000000-0000-4000-c000-000800000013', '00000000-0000-4000-c000-000400000010', 'Type', 0),
  ('00000000-0000-4000-c000-000800000014', '00000000-0000-4000-c000-000400000016', 'Contacts', 0),
  ('00000000-0000-4000-c000-000800000015', '00000000-0000-4000-c000-000400000021', 'Guard', 0),
  ('00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000400000027', 'Body style', 0),
  ('00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000400000027', 'Size', 1),
  ('00000000-0000-4000-c000-000800000018', '00000000-0000-4000-c000-000400000027', 'Mounting', 2),
  ('00000000-0000-4000-c000-000800000019', '00000000-0000-4000-c000-000400000028', 'Size', 0)
on conflict do nothing;

insert into public.product_option_values (id, product_id, option_id, label, sort_order)
select s.id::uuid, s.product_id::uuid, s.option_id::uuid, s.label::text, s.sort_order::integer
from (values
  ('00000000-0000-4000-c000-000900000001', '00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000800000001', '86 × 86 × 50', 0),
  ('00000000-0000-4000-c000-000900000002', '00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000800000001', '96 × 96 × 60', 1),
  ('00000000-0000-4000-c000-000900000003', '00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000800000001', '140 × 120 × 65', 2),
  ('00000000-0000-4000-c000-000900000004', '00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000800000001', '200 × 160 × 100', 3),
  ('00000000-0000-4000-c000-000900000005', '00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000800000001', '320 × 220 × 160', 4),
  ('00000000-0000-4000-c000-000900000006', '00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000800000001', '300 × 300 × 170', 5),
  ('00000000-0000-4000-c000-000900000007', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000002', '16 Amps', 0),
  ('00000000-0000-4000-c000-000900000008', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000002', '32 Amps', 1),
  ('00000000-0000-4000-c000-000900000009', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000002', '63 Amps', 2),
  ('00000000-0000-4000-c000-000900000010', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000003', 'Straight', 0),
  ('00000000-0000-4000-c000-000900000011', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000003', 'Angled', 1),
  ('00000000-0000-4000-c000-000900000012', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000004', '2 pole + earth', 0),
  ('00000000-0000-4000-c000-000900000013', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000004', '3 pole + N + earth', 1),
  ('00000000-0000-4000-c000-000900000014', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000005', 'IP44', 0),
  ('00000000-0000-4000-c000-000900000015', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000800000005', 'IP67', 1),
  ('00000000-0000-4000-c000-000900000016', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000006', '16 Amps', 0),
  ('00000000-0000-4000-c000-000900000017', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000006', '32 Amps', 1),
  ('00000000-0000-4000-c000-000900000018', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000006', '63 Amps', 2),
  ('00000000-0000-4000-c000-000900000019', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000007', 'Straight', 0),
  ('00000000-0000-4000-c000-000900000020', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000007', 'Angled', 1),
  ('00000000-0000-4000-c000-000900000021', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000008', '2 pole + earth', 0),
  ('00000000-0000-4000-c000-000900000022', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000008', '3 pole + N + earth', 1),
  ('00000000-0000-4000-c000-000900000023', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000009', 'IP44', 0),
  ('00000000-0000-4000-c000-000900000024', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000800000009', 'IP67', 1),
  ('00000000-0000-4000-c000-000900000025', '00000000-0000-4000-c000-000400000007', '00000000-0000-4000-c000-000800000010', '16 & 32 Amps', 0),
  ('00000000-0000-4000-c000-000900000026', '00000000-0000-4000-c000-000400000007', '00000000-0000-4000-c000-000800000010', '63 Amps', 1),
  ('00000000-0000-4000-c000-000900000027', '00000000-0000-4000-c000-000400000008', '00000000-0000-4000-c000-000800000011', 'Plug', 0),
  ('00000000-0000-4000-c000-000900000028', '00000000-0000-4000-c000-000400000008', '00000000-0000-4000-c000-000800000011', 'Connector', 1),
  ('00000000-0000-4000-c000-000900000029', '00000000-0000-4000-c000-000400000009', '00000000-0000-4000-c000-000800000012', 'Straight', 0),
  ('00000000-0000-4000-c000-000900000030', '00000000-0000-4000-c000-000400000009', '00000000-0000-4000-c000-000800000012', 'Angled', 1),
  ('00000000-0000-4000-c000-000900000031', '00000000-0000-4000-c000-000400000010', '00000000-0000-4000-c000-000800000013', 'Plug', 0),
  ('00000000-0000-4000-c000-000900000032', '00000000-0000-4000-c000-000400000010', '00000000-0000-4000-c000-000800000013', 'Socket', 1),
  ('00000000-0000-4000-c000-000900000033', '00000000-0000-4000-c000-000400000016', '00000000-0000-4000-c000-000800000014', '1 NO + 1 NC', 0),
  ('00000000-0000-4000-c000-000900000034', '00000000-0000-4000-c000-000400000016', '00000000-0000-4000-c000-000800000014', '2 NO + 2 NC', 1),
  ('00000000-0000-4000-c000-000900000035', '00000000-0000-4000-c000-000400000021', '00000000-0000-4000-c000-000800000015', 'Without guard', 0),
  ('00000000-0000-4000-c000-000900000036', '00000000-0000-4000-c000-000400000021', '00000000-0000-4000-c000-000800000015', 'With guard', 1),
  ('00000000-0000-4000-c000-000900000037', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Cylindrical', 0),
  ('00000000-0000-4000-c000-000900000038', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Rectangular', 1),
  ('00000000-0000-4000-c000-000900000039', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Plug-in', 2),
  ('00000000-0000-4000-c000-000900000040', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Full metal', 3),
  ('00000000-0000-4000-c000-000900000041', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Slot', 4),
  ('00000000-0000-4000-c000-000900000042', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Cam type', 5),
  ('00000000-0000-4000-c000-000900000043', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000016', 'Micro switch type', 6),
  ('00000000-0000-4000-c000-000900000044', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M5 & M6.5', 0),
  ('00000000-0000-4000-c000-000900000045', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M8', 1),
  ('00000000-0000-4000-c000-000900000046', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M12', 2),
  ('00000000-0000-4000-c000-000900000047', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M18', 3),
  ('00000000-0000-4000-c000-000900000048', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M30', 4),
  ('00000000-0000-4000-c000-000900000049', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M50', 5),
  ('00000000-0000-4000-c000-000900000050', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', 'M12 × 70', 6),
  ('00000000-0000-4000-c000-000900000051', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '18 × 60', 7),
  ('00000000-0000-4000-c000-000900000052', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '18 × 18 × 26', 8),
  ('00000000-0000-4000-c000-000900000053', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '18 × 18 × 36', 9),
  ('00000000-0000-4000-c000-000900000054', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '30 × 30 × 54', 10),
  ('00000000-0000-4000-c000-000900000055', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '17 × 17 × 54', 11),
  ('00000000-0000-4000-c000-000900000056', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '10 × 25 × 50', 12),
  ('00000000-0000-4000-c000-000900000057', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000017', '10 mm', 13),
  ('00000000-0000-4000-c000-000900000058', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000018', 'Flush', 0),
  ('00000000-0000-4000-c000-000900000059', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000800000018', 'Non-flush', 1),
  ('00000000-0000-4000-c000-000900000060', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000800000019', 'M12', 0),
  ('00000000-0000-4000-c000-000900000061', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000800000019', 'M18', 1),
  ('00000000-0000-4000-c000-000900000062', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000800000019', 'M30', 2),
  ('00000000-0000-4000-c000-000900000063', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000800000019', 'M50', 3)
) as s(id, product_id, option_id, label, sort_order)
where exists (select 1 from public.product_options o where o.id = s.option_id::uuid and o.product_id = s.product_id::uuid)
on conflict do nothing;

insert into public.product_variant_option_values (product_id, variant_id, option_id, value_id)
select s.product_id::uuid, s.variant_id::uuid, s.option_id::uuid, s.value_id::uuid
from (values
  ('00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000700100001', '00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000900000001'),
  ('00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000700100002', '00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000900000002'),
  ('00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000700100003', '00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000900000003'),
  ('00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000700100004', '00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000900000004'),
  ('00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000700100005', '00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000900000005'),
  ('00000000-0000-4000-c000-000400000003', '00000000-0000-4000-c000-000700100006', '00000000-0000-4000-c000-000800000001', '00000000-0000-4000-c000-000900000006'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000027', '00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000900000007'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000027', '00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000900000010'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000027', '00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000900000012'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000027', '00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000900000014'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000028', '00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000900000007'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000028', '00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000900000011'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000028', '00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000900000012'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000028', '00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000900000014'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000029', '00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000900000008'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000029', '00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000900000010'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000029', '00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000900000012'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000029', '00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000900000014'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000030', '00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000900000007'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000030', '00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000900000010'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000030', '00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000900000013'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000030', '00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000900000014'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000031', '00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000900000008'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000031', '00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000900000010'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000031', '00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000900000013'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000031', '00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000900000015'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000032', '00000000-0000-4000-c000-000800000002', '00000000-0000-4000-c000-000900000009'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000032', '00000000-0000-4000-c000-000800000003', '00000000-0000-4000-c000-000900000010'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000032', '00000000-0000-4000-c000-000800000004', '00000000-0000-4000-c000-000900000013'),
  ('00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000032', '00000000-0000-4000-c000-000800000005', '00000000-0000-4000-c000-000900000015'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000033', '00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000900000016'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000033', '00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000900000019'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000033', '00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000900000021'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000033', '00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000900000023'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000034', '00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000900000016'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000034', '00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000900000020'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000034', '00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000900000021'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000034', '00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000900000023'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000035', '00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000900000017'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000035', '00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000900000019'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000035', '00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000900000021'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000035', '00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000900000023'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000036', '00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000900000016'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000036', '00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000900000020'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000036', '00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000900000022'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000036', '00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000900000023'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000037', '00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000900000017'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000037', '00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000900000020'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000037', '00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000900000022'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000037', '00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000900000024'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000038', '00000000-0000-4000-c000-000800000006', '00000000-0000-4000-c000-000900000018'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000038', '00000000-0000-4000-c000-000800000007', '00000000-0000-4000-c000-000900000020'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000038', '00000000-0000-4000-c000-000800000008', '00000000-0000-4000-c000-000900000022'),
  ('00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000038', '00000000-0000-4000-c000-000800000009', '00000000-0000-4000-c000-000900000024'),
  ('00000000-0000-4000-c000-000400000007', '00000000-0000-4000-c000-000700100007', '00000000-0000-4000-c000-000800000010', '00000000-0000-4000-c000-000900000025'),
  ('00000000-0000-4000-c000-000400000007', '00000000-0000-4000-c000-000700100008', '00000000-0000-4000-c000-000800000010', '00000000-0000-4000-c000-000900000026'),
  ('00000000-0000-4000-c000-000400000008', '00000000-0000-4000-c000-000700100009', '00000000-0000-4000-c000-000800000011', '00000000-0000-4000-c000-000900000027'),
  ('00000000-0000-4000-c000-000400000008', '00000000-0000-4000-c000-000700100010', '00000000-0000-4000-c000-000800000011', '00000000-0000-4000-c000-000900000028'),
  ('00000000-0000-4000-c000-000400000009', '00000000-0000-4000-c000-000700100011', '00000000-0000-4000-c000-000800000012', '00000000-0000-4000-c000-000900000029'),
  ('00000000-0000-4000-c000-000400000009', '00000000-0000-4000-c000-000700100012', '00000000-0000-4000-c000-000800000012', '00000000-0000-4000-c000-000900000030'),
  ('00000000-0000-4000-c000-000400000010', '00000000-0000-4000-c000-000700100013', '00000000-0000-4000-c000-000800000013', '00000000-0000-4000-c000-000900000031'),
  ('00000000-0000-4000-c000-000400000010', '00000000-0000-4000-c000-000700100014', '00000000-0000-4000-c000-000800000013', '00000000-0000-4000-c000-000900000032'),
  ('00000000-0000-4000-c000-000400000016', '00000000-0000-4000-c000-000700100015', '00000000-0000-4000-c000-000800000014', '00000000-0000-4000-c000-000900000033'),
  ('00000000-0000-4000-c000-000400000016', '00000000-0000-4000-c000-000700100016', '00000000-0000-4000-c000-000800000014', '00000000-0000-4000-c000-000900000034'),
  ('00000000-0000-4000-c000-000400000021', '00000000-0000-4000-c000-000700100017', '00000000-0000-4000-c000-000800000015', '00000000-0000-4000-c000-000900000035'),
  ('00000000-0000-4000-c000-000400000021', '00000000-0000-4000-c000-000700100018', '00000000-0000-4000-c000-000800000015', '00000000-0000-4000-c000-000900000036'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100019', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100019', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000044'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100020', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100020', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000045'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100021', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100021', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000046'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100021', '00000000-0000-4000-c000-000800000018', '00000000-0000-4000-c000-000900000058'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100022', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100022', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000046'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100022', '00000000-0000-4000-c000-000800000018', '00000000-0000-4000-c000-000900000059'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100023', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100023', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000047'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100024', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100024', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000048'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100025', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100025', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000049'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100026', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100026', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000050'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100026', '00000000-0000-4000-c000-000800000018', '00000000-0000-4000-c000-000900000058'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100027', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100027', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000050'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100028', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000037'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100028', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000051'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100029', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000038'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100029', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000052'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100030', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000038'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100030', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000053'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100031', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000038'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100031', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000054'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100032', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000038'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100032', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000055'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100033', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000038'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100033', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000056'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100034', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000039'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100034', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000045'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100035', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000039'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100035', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000046'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100036', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000039'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100036', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000048'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100037', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000040'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100038', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000041'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100038', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000057'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100039', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000042'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100039', '00000000-0000-4000-c000-000800000017', '00000000-0000-4000-c000-000900000049'),
  ('00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100040', '00000000-0000-4000-c000-000800000016', '00000000-0000-4000-c000-000900000043'),
  ('00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100041', '00000000-0000-4000-c000-000800000019', '00000000-0000-4000-c000-000900000060'),
  ('00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100042', '00000000-0000-4000-c000-000800000019', '00000000-0000-4000-c000-000900000061'),
  ('00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100043', '00000000-0000-4000-c000-000800000019', '00000000-0000-4000-c000-000900000062'),
  ('00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100044', '00000000-0000-4000-c000-000800000019', '00000000-0000-4000-c000-000900000063')
) as s(product_id, variant_id, option_id, value_id)
where exists (select 1 from public.product_variants v where v.id = s.variant_id::uuid and v.product_id = s.product_id::uuid)
  and exists (select 1 from public.product_option_values x
              where x.id = s.value_id::uuid and x.option_id = s.option_id::uuid and x.product_id = s.product_id::uuid)
on conflict do nothing;

insert into public.specifications (id, product_id, variant_id, spec_group, label, value, unit, sort_order) values
  ('00000000-0000-4000-c000-000600000001', '00000000-0000-4000-c000-000400000001', null, '', 'Interlock', 'Yes', '', 0),
  ('00000000-0000-4000-c000-000600000002', '00000000-0000-4000-c000-000400000001', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 1),
  ('00000000-0000-4000-c000-000600000003', '00000000-0000-4000-c000-000400000002', null, '', 'Material', 'Engineering plastic', '', 0),
  ('00000000-0000-4000-c000-000600000004', '00000000-0000-4000-c000-000400000002', null, '', 'Protection', 'IP67', '', 1),
  ('00000000-0000-4000-c000-000600000005', '00000000-0000-4000-c000-000400000002', null, '', 'Flame retardancy', 'UL listed V2 flame retardant grade', '', 2),
  ('00000000-0000-4000-c000-000600000006', '00000000-0000-4000-c000-000400000002', null, '', 'Glow wire test', '960°', '', 3),
  ('00000000-0000-4000-c000-000600000007', '00000000-0000-4000-c000-000400000002', null, '', 'Properties', 'Anti-corrosive, anti-acid, unbreakable, fully insulated', '', 4),
  ('00000000-0000-4000-c000-000600000008', '00000000-0000-4000-c000-000400000002', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 5),
  ('00000000-0000-4000-c000-000600000009', '00000000-0000-4000-c000-000400000003', null, '', 'Material', 'Engineering plastic', '', 0),
  ('00000000-0000-4000-c000-000600000010', '00000000-0000-4000-c000-000400000003', null, '', 'Protection', 'IP67', '', 1),
  ('00000000-0000-4000-c000-000600000011', '00000000-0000-4000-c000-000400000003', null, '', 'Connectors', 'Included', '', 2),
  ('00000000-0000-4000-c000-000600000012', '00000000-0000-4000-c000-000400000003', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 3),
  ('00000000-0000-4000-c000-000600000013', '00000000-0000-4000-c000-000400000004', null, 'Certification', 'Marks', 'CE', '', 0),
  ('00000000-0000-4000-c000-000600000014', '00000000-0000-4000-c000-000400000005', null, 'Certification', 'Marks', 'CE', '', 0),
  ('00000000-0000-4000-c000-000600000015', '00000000-0000-4000-c000-000400000006', null, 'Certification', 'Marks', 'CE', '', 0),
  ('00000000-0000-4000-c000-000600000016', '00000000-0000-4000-c000-000400000007', null, 'Certification', 'Marks', 'CE', '', 0),
  ('00000000-0000-4000-c000-000600000017', '00000000-0000-4000-c000-000400000008', null, '', 'Current rating', '125 Amps', '', 0),
  ('00000000-0000-4000-c000-000600000018', '00000000-0000-4000-c000-000400000009', null, '', 'Current rating', '125 Amps', '', 0),
  ('00000000-0000-4000-c000-000600000019', '00000000-0000-4000-c000-000400000010', null, '', 'Current rating', '16 Amps', '', 0),
  ('00000000-0000-4000-c000-000600000020', '00000000-0000-4000-c000-000400000010', null, '', 'Pins', '2 pin', '', 1),
  ('00000000-0000-4000-c000-000600000021', '00000000-0000-4000-c000-000400000011', null, '', 'Series', 'JB2700', '', 0),
  ('00000000-0000-4000-c000-000600000022', '00000000-0000-4000-c000-000400000011', null, '', 'Duty', 'Heavy duty', '', 1),
  ('00000000-0000-4000-c000-000600000023', '00000000-0000-4000-c000-000400000011', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 2),
  ('00000000-0000-4000-c000-000600000024', '00000000-0000-4000-c000-000400000012', null, '', 'Series', 'JC1125', '', 0),
  ('00000000-0000-4000-c000-000600000025', '00000000-0000-4000-c000-000400000012', null, '', 'Duty', 'Heavy duty', '', 1),
  ('00000000-0000-4000-c000-000600000026', '00000000-0000-4000-c000-000400000012', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 2),
  ('00000000-0000-4000-c000-000600000027', '00000000-0000-4000-c000-000400000013', null, '', 'Series', 'EPHA', '', 0),
  ('00000000-0000-4000-c000-000600000028', '00000000-0000-4000-c000-000400000013', null, '', 'Construction', 'Flame proof', '', 1),
  ('00000000-0000-4000-c000-000600000029', '00000000-0000-4000-c000-000400000013', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 2),
  ('00000000-0000-4000-c000-000600000030', '00000000-0000-4000-c000-000400000014', null, '', 'Series', 'CEE EM 45', '', 0),
  ('00000000-0000-4000-c000-000600000031', '00000000-0000-4000-c000-000400000014', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 1),
  ('00000000-0000-4000-c000-000600000032', '00000000-0000-4000-c000-000400000015', null, '', 'Series', 'JW', '', 0),
  ('00000000-0000-4000-c000-000600000033', '00000000-0000-4000-c000-000400000015', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 1),
  ('00000000-0000-4000-c000-000600000034', '00000000-0000-4000-c000-000400000016', null, '', 'Series', 'BC 9', '', 0),
  ('00000000-0000-4000-c000-000600000035', '00000000-0000-4000-c000-000400000016', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 1),
  ('00000000-0000-4000-c000-000600000036', '00000000-0000-4000-c000-000400000017', null, '', 'Series', 'BC 9 Mini', '', 0),
  ('00000000-0000-4000-c000-000600000037', '00000000-0000-4000-c000-000400000017', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 1),
  ('00000000-0000-4000-c000-000600000038', '00000000-0000-4000-c000-000400000018', null, '', 'Series', 'BC 9 T', '', 0),
  ('00000000-0000-4000-c000-000600000039', '00000000-0000-4000-c000-000400000018', null, '', 'Contacts', '1 NO + 1 NC only', '', 1),
  ('00000000-0000-4000-c000-000600000040', '00000000-0000-4000-c000-000400000018', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 2),
  ('00000000-0000-4000-c000-000600000041', '00000000-0000-4000-c000-000400000019', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 0),
  ('00000000-0000-4000-c000-000600000042', '00000000-0000-4000-c000-000400000020', null, 'Certification', 'Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', '', 0),
  ('00000000-0000-4000-c000-000600000043', '00000000-0000-4000-c000-000400000027', null, 'General', 'Sensing principle', 'Inductive (non-contact)', '', 0),
  ('00000000-0000-4000-c000-000600000044', '00000000-0000-4000-c000-000400000027', null, 'General', 'Dimensions', 'All sizes in mm', '', 1),
  ('00000000-0000-4000-c000-000600000045', '00000000-0000-4000-c000-000400000027', null, 'General', 'Accessories', 'Plug in lead', '', 2),
  ('00000000-0000-4000-c000-000600000046', '00000000-0000-4000-c000-000400000027', null, 'Certification', 'Marks', 'CE', '', 3),
  ('00000000-0000-4000-c000-000600000047', '00000000-0000-4000-c000-000400000028', null, 'General', 'Sensing principle', 'Capacitive (non-contact)', '', 0),
  ('00000000-0000-4000-c000-000600000048', '00000000-0000-4000-c000-000400000028', null, 'Certification', 'Marks', 'CE', '', 1),
  ('00000000-0000-4000-c000-000600000049', '00000000-0000-4000-c000-000400000029', null, '', 'Sensing principle', 'Photoelectric (light beam)', '', 0),
  ('00000000-0000-4000-c000-000600000050', '00000000-0000-4000-c000-000400000030', null, '', 'Relay type', 'Solid state (no mechanical contacts)', '', 0),
  ('00000000-0000-4000-c000-000600000051', '00000000-0000-4000-c000-000400000031', '00000000-0000-4000-c000-000700000039', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000052', '00000000-0000-4000-c000-000400000031', '00000000-0000-4000-c000-000700000039', '', 'Reset', 'Knob reset', '', 1),
  ('00000000-0000-4000-c000-000600000053', '00000000-0000-4000-c000-000400000031', '00000000-0000-4000-c000-000700000039', '', 'M.R.P.', '₹607', '', 2),
  ('00000000-0000-4000-c000-000600000054', '00000000-0000-4000-c000-000400000031', '00000000-0000-4000-c000-000700000040', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000055', '00000000-0000-4000-c000-000400000031', '00000000-0000-4000-c000-000700000040', '', 'Reset', 'Knob reset', '', 1),
  ('00000000-0000-4000-c000-000600000056', '00000000-0000-4000-c000-000400000031', '00000000-0000-4000-c000-000700000040', '', 'M.R.P.', '₹736', '', 2),
  ('00000000-0000-4000-c000-000600000057', '00000000-0000-4000-c000-000400000032', '00000000-0000-4000-c000-000700000041', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000058', '00000000-0000-4000-c000-000400000032', '00000000-0000-4000-c000-000700000041', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000059', '00000000-0000-4000-c000-000400000032', '00000000-0000-4000-c000-000700000041', '', 'M.R.P.', '₹1,650', '', 2),
  ('00000000-0000-4000-c000-000600000060', '00000000-0000-4000-c000-000400000033', '00000000-0000-4000-c000-000700000042', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000061', '00000000-0000-4000-c000-000400000033', '00000000-0000-4000-c000-000700000042', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000062', '00000000-0000-4000-c000-000400000033', '00000000-0000-4000-c000-000700000042', '', 'M.R.P.', '₹1,392', '', 2),
  ('00000000-0000-4000-c000-000600000063', '00000000-0000-4000-c000-000400000033', '00000000-0000-4000-c000-000700000043', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000084', '00000000-0000-4000-c000-000400000034', null, '', 'Wheel options', 'Knurled aluminium wheels, Rubber covered wheels', '', 0),
  ('00000000-0000-4000-c000-000600000064', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000044', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000065', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000044', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000066', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000044', '', 'M.R.P. — knurled aluminium wheels', '₹2,214', '', 2),
  ('00000000-0000-4000-c000-000600000067', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000044', '', 'M.R.P. — rubber covered wheels', '₹2,491', '', 3),
  ('00000000-0000-4000-c000-000600000068', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000045', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000069', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000045', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000070', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000045', '', 'M.R.P. — knurled aluminium wheels', '₹2,349', '', 2),
  ('00000000-0000-4000-c000-000600000071', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000045', '', 'M.R.P. — rubber covered wheels', '₹2,625', '', 3),
  ('00000000-0000-4000-c000-000600000072', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000046', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000073', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000046', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000074', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000046', '', 'M.R.P. — knurled aluminium wheels', '₹2,724', '', 2),
  ('00000000-0000-4000-c000-000600000075', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000046', '', 'M.R.P. — rubber covered wheels', '₹2,865', '', 3),
  ('00000000-0000-4000-c000-000600000076', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000047', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000077', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000047', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000078', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000047', '', 'M.R.P. — knurled aluminium wheels', '₹2,392', '', 2),
  ('00000000-0000-4000-c000-000600000079', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000047', '', 'M.R.P. — rubber covered wheels', '₹2,668', '', 3),
  ('00000000-0000-4000-c000-000600000080', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000048', '', 'Number of digits', '5', '', 0),
  ('00000000-0000-4000-c000-000600000081', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000048', '', 'Reset', 'Quick reset', '', 1),
  ('00000000-0000-4000-c000-000600000082', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000048', '', 'M.R.P. — knurled aluminium wheels', '₹3,135', '', 2),
  ('00000000-0000-4000-c000-000600000083', '00000000-0000-4000-c000-000400000034', '00000000-0000-4000-c000-000700000048', '', 'M.R.P. — rubber covered wheels', '₹3,018', '', 3),
  ('00000000-0000-4000-c000-000600000085', '00000000-0000-4000-c000-000400000035', null, 'General', 'Terminals', 'Concealed', '', 0),
  ('00000000-0000-4000-c000-000600000086', '00000000-0000-4000-c000-000400000035', null, 'General', 'Enclosure option', 'Metal enclosure, LH or RH conduit entry', '', 1),
  ('00000000-0000-4000-c000-000600000087', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 02', 'Short Roller Lever', '', 2),
  ('00000000-0000-4000-c000-000600000088', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 03', 'Plain Roller Lever (Direct Acting)', '', 3),
  ('00000000-0000-4000-c000-000600000089', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 04', 'Plain Roller Lever (Direct Acting)', '', 4),
  ('00000000-0000-4000-c000-000600000090', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 20', 'Compact Overtravel Plunger', '', 5),
  ('00000000-0000-4000-c000-000600000091', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 21', 'Extended Overtravel Plunger', '', 6),
  ('00000000-0000-4000-c000-000600000092', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 22', 'Panel Mount Plunger', '', 7),
  ('00000000-0000-4000-c000-000600000093', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 23', 'Panel Mount Roller Plunger', '', 8),
  ('00000000-0000-4000-c000-000600000094', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 26', 'Short Plain Lever with Roller (Reverse Acting)', '', 9),
  ('00000000-0000-4000-c000-000600000095', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 27', 'Medium Plain Lever (Reverse Acting)', '', 10),
  ('00000000-0000-4000-c000-000600000096', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 28', 'Medium Plain Lever with Roller (Reverse Acting)', '', 11),
  ('00000000-0000-4000-c000-000600000097', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 31', 'Auxiliary Panel Mount Plunger', '', 12),
  ('00000000-0000-4000-c000-000600000098', '00000000-0000-4000-c000-000400000035', null, 'Actuator types', 'Type 32', 'Protected Overtravel Plunger', '', 13),
  ('00000000-0000-4000-c000-000600000114', '00000000-0000-4000-c000-000400000036', null, '', 'Type', 'Single turn wire wound', '', 0),
  ('00000000-0000-4000-c000-000600000115', '00000000-0000-4000-c000-000400000036', null, '', 'High engineering plastic shaft', 'R.W-1 and R.W-3, 19 mm and 25 mm shaft', '', 1),
  ('00000000-0000-4000-c000-000600000099', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000050', '', 'Power', '1 Watt', '', 0),
  ('00000000-0000-4000-c000-000600000100', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000050', '', 'Resistance', '25 to 25 KΩ', '', 1),
  ('00000000-0000-4000-c000-000600000101', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000050', '', 'Size', '24 mm ϕ × 16 mm height', '', 2),
  ('00000000-0000-4000-c000-000600000102', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000051', '', 'Power', '3 Watt', '', 0),
  ('00000000-0000-4000-c000-000600000103', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000051', '', 'Resistance', '25 to 25 KΩ', '', 1),
  ('00000000-0000-4000-c000-000600000104', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000051', '', 'Size', '40 mm ϕ × 20 mm height', '', 2),
  ('00000000-0000-4000-c000-000600000105', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000052', '', 'Power', '5 Watt', '', 0),
  ('00000000-0000-4000-c000-000600000106', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000052', '', 'Resistance', '50 to 50 KΩ', '', 1),
  ('00000000-0000-4000-c000-000600000107', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000052', '', 'Size', '48 mm ϕ × 28 mm height', '', 2),
  ('00000000-0000-4000-c000-000600000108', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000053', '', 'Power', '7.5 Watt', '', 0),
  ('00000000-0000-4000-c000-000600000109', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000053', '', 'Resistance', '50 to 50 KΩ', '', 1),
  ('00000000-0000-4000-c000-000600000110', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000053', '', 'Size', '48 mm ϕ × 38 mm height', '', 2),
  ('00000000-0000-4000-c000-000600000111', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000054', '', 'Power', '15 Watt', '', 0),
  ('00000000-0000-4000-c000-000600000112', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000054', '', 'Resistance', '50 to 50 KΩ', '', 1),
  ('00000000-0000-4000-c000-000600000113', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000054', '', 'Size', '91 mm ϕ × 38 mm height', '', 2),
  ('00000000-0000-4000-c000-000600000116', '00000000-0000-4000-c000-000400000037', null, '', 'Grade', 'Military', '', 0),
  ('00000000-0000-4000-c000-000600000117', '00000000-0000-4000-c000-000400000037', null, '', 'Protection', 'IP 65', '', 1),
  ('00000000-0000-4000-c000-000600000118', '00000000-0000-4000-c000-000400000038', null, '', 'Type', 'Rotary conductive plastic servo', '', 0),
  ('00000000-0000-4000-c000-000600000119', '00000000-0000-4000-c000-000400000039', '00000000-0000-4000-c000-000700000061', '', 'Travel', '10 mm', '', 0),
  ('00000000-0000-4000-c000-000600000120', '00000000-0000-4000-c000-000400000039', '00000000-0000-4000-c000-000700000062', '', 'Travel', '20 mm', '', 0),
  ('00000000-0000-4000-c000-000600000121', '00000000-0000-4000-c000-000400000047', null, '', 'Manufacturer', 'Protect Electricals (in-house)', '', 0),
  ('00000000-0000-4000-c000-000600000122', '00000000-0000-4000-c000-000400000048', null, '', 'Manufacturer', 'Protect Electricals (in-house)', '', 0)
on conflict do nothing;

insert into public.product_applications (product_id, label, sort_order) values
  ('00000000-0000-4000-c000-000400000001', 'Welding machines', 0),
  ('00000000-0000-4000-c000-000400000001', 'Machine tools', 1),
  ('00000000-0000-4000-c000-000400000001', 'Workshop power distribution', 2),
  ('00000000-0000-4000-c000-000400000002', 'Industrial power distribution', 0),
  ('00000000-0000-4000-c000-000400000002', 'Outdoor and wet areas', 1),
  ('00000000-0000-4000-c000-000400000002', 'Corrosive environments', 2),
  ('00000000-0000-4000-c000-000400000003', 'Cable junctions', 0),
  ('00000000-0000-4000-c000-000400000003', 'Wiring connections', 1),
  ('00000000-0000-4000-c000-000400000003', 'Outdoor and wet areas', 2),
  ('00000000-0000-4000-c000-000400000004', 'Machine power connections', 0),
  ('00000000-0000-4000-c000-000400000004', 'Portable equipment', 1),
  ('00000000-0000-4000-c000-000400000004', 'Industrial installations', 2),
  ('00000000-0000-4000-c000-000400000005', 'Panel mounted outlets', 0),
  ('00000000-0000-4000-c000-000400000005', 'Power distribution', 1),
  ('00000000-0000-4000-c000-000400000005', 'Industrial installations', 2),
  ('00000000-0000-4000-c000-000400000006', 'Workshop outlets', 0),
  ('00000000-0000-4000-c000-000400000006', 'Wall mounted power points', 1),
  ('00000000-0000-4000-c000-000400000006', 'Industrial installations', 2),
  ('00000000-0000-4000-c000-000400000007', 'Extension leads', 0),
  ('00000000-0000-4000-c000-000400000007', 'Cable-to-cable connections', 1),
  ('00000000-0000-4000-c000-000400000007', 'Portable equipment', 2),
  ('00000000-0000-4000-c000-000400000008', 'High current machine connections', 0),
  ('00000000-0000-4000-c000-000400000008', 'Industrial power distribution', 1),
  ('00000000-0000-4000-c000-000400000009', 'High current outlets', 0),
  ('00000000-0000-4000-c000-000400000009', 'Industrial power distribution', 1),
  ('00000000-0000-4000-c000-000400000010', 'Equipment connections', 0),
  ('00000000-0000-4000-c000-000400000010', 'Power outlets', 1),
  ('00000000-0000-4000-c000-000400000011', 'Heavy machinery', 0),
  ('00000000-0000-4000-c000-000400000011', 'Cranes and hoists', 1),
  ('00000000-0000-4000-c000-000400000011', 'Travel limit control', 2),
  ('00000000-0000-4000-c000-000400000012', 'Heavy machinery', 0),
  ('00000000-0000-4000-c000-000400000012', 'Cranes and hoists', 1),
  ('00000000-0000-4000-c000-000400000012', 'Travel limit control', 2),
  ('00000000-0000-4000-c000-000400000013', 'Hazardous areas', 0),
  ('00000000-0000-4000-c000-000400000013', 'Chemical and process plants', 1),
  ('00000000-0000-4000-c000-000400000014', 'Machine position detection', 0),
  ('00000000-0000-4000-c000-000400000014', 'Travel limit control', 1),
  ('00000000-0000-4000-c000-000400000015', 'Machine position detection', 0),
  ('00000000-0000-4000-c000-000400000015', 'Travel limit control', 1),
  ('00000000-0000-4000-c000-000400000016', 'Machine position detection', 0),
  ('00000000-0000-4000-c000-000400000016', 'Conveyor systems', 1),
  ('00000000-0000-4000-c000-000400000016', 'Safety interlocks', 2),
  ('00000000-0000-4000-c000-000400000017', 'Compact machines', 0),
  ('00000000-0000-4000-c000-000400000017', 'Position detection', 1),
  ('00000000-0000-4000-c000-000400000018', 'Machine position detection', 0),
  ('00000000-0000-4000-c000-000400000018', 'Travel limit control', 1),
  ('00000000-0000-4000-c000-000400000019', 'Precise position detection', 0),
  ('00000000-0000-4000-c000-000400000019', 'Machine tools', 1),
  ('00000000-0000-4000-c000-000400000020', 'Equipment controls', 0),
  ('00000000-0000-4000-c000-000400000020', 'Position sensing', 1),
  ('00000000-0000-4000-c000-000400000020', 'Door interlocks', 2),
  ('00000000-0000-4000-c000-000400000021', 'Machine operation', 0),
  ('00000000-0000-4000-c000-000400000021', 'Presses', 1),
  ('00000000-0000-4000-c000-000400000021', 'Hands-free control', 2),
  ('00000000-0000-4000-c000-000400000022', 'Conveyor emergency stop', 0),
  ('00000000-0000-4000-c000-000400000022', 'Material handling', 1),
  ('00000000-0000-4000-c000-000400000023', 'Conveyor belt monitoring', 0),
  ('00000000-0000-4000-c000-000400000023', 'Material handling', 1),
  ('00000000-0000-4000-c000-000400000024', 'Machine position detection', 0),
  ('00000000-0000-4000-c000-000400000024', 'Travel limit control', 1),
  ('00000000-0000-4000-c000-000400000025', 'Electrical maintenance', 0),
  ('00000000-0000-4000-c000-000400000025', 'Industrial equipment', 1),
  ('00000000-0000-4000-c000-000400000026', 'Machine status indication', 0),
  ('00000000-0000-4000-c000-000400000026', 'Process alarms', 1),
  ('00000000-0000-4000-c000-000400000027', 'Metal object detection', 0),
  ('00000000-0000-4000-c000-000400000027', 'Position sensing', 1),
  ('00000000-0000-4000-c000-000400000027', 'Automation systems', 2),
  ('00000000-0000-4000-c000-000400000028', 'Level detection', 0),
  ('00000000-0000-4000-c000-000400000028', 'Non-metal object detection', 1),
  ('00000000-0000-4000-c000-000400000028', 'Packaging automation', 2),
  ('00000000-0000-4000-c000-000400000029', 'Object detection', 0),
  ('00000000-0000-4000-c000-000400000029', 'Counting', 1),
  ('00000000-0000-4000-c000-000400000029', 'Packaging automation', 2),
  ('00000000-0000-4000-c000-000400000030', 'Heater control', 0),
  ('00000000-0000-4000-c000-000400000030', 'Temperature control', 1),
  ('00000000-0000-4000-c000-000400000030', 'Industrial automation', 2),
  ('00000000-0000-4000-c000-000400000031', 'Press machines', 0),
  ('00000000-0000-4000-c000-000400000031', 'Stroke counting', 1),
  ('00000000-0000-4000-c000-000400000031', 'Production monitoring', 2),
  ('00000000-0000-4000-c000-000400000032', 'Press machines', 0),
  ('00000000-0000-4000-c000-000400000032', 'Stroke counting', 1),
  ('00000000-0000-4000-c000-000400000032', 'Production monitoring', 2),
  ('00000000-0000-4000-c000-000400000033', 'Rotating machinery', 0),
  ('00000000-0000-4000-c000-000400000033', 'Revolution counting', 1),
  ('00000000-0000-4000-c000-000400000033', 'Winding machines', 2),
  ('00000000-0000-4000-c000-000400000034', 'Cable length measurement', 0),
  ('00000000-0000-4000-c000-000400000034', 'Fabric and sheet measurement', 1),
  ('00000000-0000-4000-c000-000400000034', 'Production measurement', 2),
  ('00000000-0000-4000-c000-000400000035', 'Machine position sensing', 0),
  ('00000000-0000-4000-c000-000400000035', 'Interlocks', 1),
  ('00000000-0000-4000-c000-000400000035', 'Equipment controls', 2),
  ('00000000-0000-4000-c000-000400000036', 'Speed setting', 0),
  ('00000000-0000-4000-c000-000400000036', 'Setpoint adjustment', 1),
  ('00000000-0000-4000-c000-000400000036', 'Control panels', 2),
  ('00000000-0000-4000-c000-000400000037', 'Harsh environments', 0),
  ('00000000-0000-4000-c000-000400000037', 'Defence and heavy equipment', 1),
  ('00000000-0000-4000-c000-000400000038', 'Servo position feedback', 0),
  ('00000000-0000-4000-c000-000400000038', 'Angle sensing', 1),
  ('00000000-0000-4000-c000-000400000038', 'Automation systems', 2),
  ('00000000-0000-4000-c000-000400000039', 'Linear position feedback', 0),
  ('00000000-0000-4000-c000-000400000039', 'Stroke measurement', 1),
  ('00000000-0000-4000-c000-000400000040', 'Linear position feedback', 0),
  ('00000000-0000-4000-c000-000400000040', 'Short stroke measurement', 1),
  ('00000000-0000-4000-c000-000400000041', 'Linear position feedback', 0),
  ('00000000-0000-4000-c000-000400000041', 'Automation systems', 1),
  ('00000000-0000-4000-c000-000400000042', 'Machine position detection', 0),
  ('00000000-0000-4000-c000-000400000042', 'Travel limit control', 1),
  ('00000000-0000-4000-c000-000400000043', 'Position sensing', 0),
  ('00000000-0000-4000-c000-000400000043', 'Equipment controls', 1),
  ('00000000-0000-4000-c000-000400000044', 'Mode selection', 0),
  ('00000000-0000-4000-c000-000400000044', 'Changeover switching', 1),
  ('00000000-0000-4000-c000-000400000044', 'Control panels', 2),
  ('00000000-0000-4000-c000-000400000045', 'Control panels', 0),
  ('00000000-0000-4000-c000-000400000045', 'Automation equipment', 1),
  ('00000000-0000-4000-c000-000400000046', 'Control panels', 0),
  ('00000000-0000-4000-c000-000400000046', 'Automation equipment', 1),
  ('00000000-0000-4000-c000-000400000047', 'Machine status indication', 0),
  ('00000000-0000-4000-c000-000400000047', 'Process alarms', 1),
  ('00000000-0000-4000-c000-000400000047', 'Production lines', 2),
  ('00000000-0000-4000-c000-000400000048', 'Cable insulation', 0),
  ('00000000-0000-4000-c000-000400000048', 'Wire harness protection', 1),
  ('00000000-0000-4000-c000-000400000048', 'Panel wiring', 2),
  ('00000000-0000-4000-c000-000400000049', 'Cable termination', 0),
  ('00000000-0000-4000-c000-000400000049', 'Panel wiring', 1),
  ('00000000-0000-4000-c000-000400000050', 'Cable termination', 0),
  ('00000000-0000-4000-c000-000400000050', 'Panel wiring', 1),
  ('00000000-0000-4000-c000-000400000051', 'Cable termination', 0),
  ('00000000-0000-4000-c000-000400000051', 'Panel wiring', 1),
  ('00000000-0000-4000-c000-000400000052', 'Cable bundling', 0),
  ('00000000-0000-4000-c000-000400000052', 'Panel wiring', 1),
  ('00000000-0000-4000-c000-000400000053', 'Cable routing', 0),
  ('00000000-0000-4000-c000-000400000053', 'Panel wiring', 1),
  ('00000000-0000-4000-c000-000400000054', 'Control panel cooling', 0),
  ('00000000-0000-4000-c000-000400000054', 'Enclosure ventilation', 1)
on conflict do nothing;

insert into public.product_images (id, product_id, variant_id, url, alt, is_primary, sort_order) values
  ('00000000-0000-4000-c000-000500000001', '00000000-0000-4000-c000-000400000001', null, '/products/jb-distribution-box-interlock.jpg', 'Jai Balaji distribution boxes with interlock, IRL and DB models', true, 0),
  ('00000000-0000-4000-c000-001000000001', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000001', '/products/models/jb-db-irl-636363-mi.jpg', 'Jai Balaji distribution box IRL 636363 MI', true, 0),
  ('00000000-0000-4000-c000-001000000002', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000002', '/products/models/jb-db-irl-323232-mi.jpg', 'Jai Balaji distribution box IRL 323232 MI', true, 0),
  ('00000000-0000-4000-c000-001000000003', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000003', '/products/models/jb-db-irl-161616-mi.jpg', 'Jai Balaji distribution box IRL 161616 MI', true, 0),
  ('00000000-0000-4000-c000-001000000004', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000004', '/products/models/jb-db-irl-63-mi-a.jpg', 'Jai Balaji distribution box IRL 63 MI', true, 0),
  ('00000000-0000-4000-c000-001000000005', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000004', '/products/models/jb-db-irl-63-mi-b.jpg', 'Jai Balaji distribution box IRL 63 MI, second version', false, 1),
  ('00000000-0000-4000-c000-001000000006', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000005', '/products/models/jb-db-irl-32-mi.jpg', 'Jai Balaji distribution box IRL 32 MI', true, 0),
  ('00000000-0000-4000-c000-001000000007', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000006', '/products/models/jb-db-irl-16-mi.jpg', 'Jai Balaji distribution box IRL 16 MI', true, 0),
  ('00000000-0000-4000-c000-001000000008', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000007', '/products/models/jb-db-db-636363-mi.jpg', 'Jai Balaji distribution box DB 636363 MI', true, 0),
  ('00000000-0000-4000-c000-001000000009', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000008', '/products/models/jb-db-db-633216-mi.jpg', 'Jai Balaji distribution box DB 633216 MI', true, 0),
  ('00000000-0000-4000-c000-001000000010', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000009', '/products/models/jb-db-db-323232-mi.jpg', 'Jai Balaji distribution box DB 323232 MI', true, 0),
  ('00000000-0000-4000-c000-001000000011', '00000000-0000-4000-c000-000400000001', '00000000-0000-4000-c000-000700000011', '/products/models/jb-db-db-3216-m.jpg', 'Jai Balaji distribution box DB 3216 M', true, 0),
  ('00000000-0000-4000-c000-000500000002', '00000000-0000-4000-c000-000400000002', null, '/products/jb-ip67-distribution-boxes.jpg', 'Jai Balaji engineering plastic IP67 distribution boxes, M. No. 216 series', true, 0),
  ('00000000-0000-4000-c000-000500000003', '00000000-0000-4000-c000-000400000003', null, '/products/jb-ip67-junction-boxes.jpg', 'Jai Balaji engineering plastic IP67 junction boxes with connectors', true, 0),
  ('00000000-0000-4000-c000-000500000004', '00000000-0000-4000-c000-000400000004', null, '/products/jb-plugs.jpg', 'Jai Balaji industrial plugs J20 3 SP, J32 5 SP and J63 5 SP', true, 0),
  ('00000000-0000-4000-c000-001000000012', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000027', '/products/models/jb-plug-j20-3-sp.jpg', 'Jai Balaji 16 Amps straight plug J20 3 SP, 2 pole + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000013', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000028', '/products/models/jb-plug-j20-3-ap.jpg', 'Jai Balaji 16 Amps angled plug J20 3 AP, 2 pole + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000014', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000029', '/products/models/jb-plug-j32-3-sp.jpg', 'Jai Balaji 32 Amps straight plug J32 3 SP, 2 pole + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000015', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000030', '/products/models/jb-plug-j20-5-sp.jpg', 'Jai Balaji 16 Amps straight plug J20 5 SP, 3 pole + N + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000016', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000031', '/products/models/jb-plug-j32-5-sp.jpg', 'Jai Balaji 32 Amps straight plug J32 5 SP, 3 pole + N + earth, IP67', true, 0),
  ('00000000-0000-4000-c000-001000000017', '00000000-0000-4000-c000-000400000004', '00000000-0000-4000-c000-000700000032', '/products/models/jb-plug-j63-5-sp.jpg', 'Jai Balaji 63 Amps straight plug J63 5 SP, 3 pole + N + earth, IP67', true, 0),
  ('00000000-0000-4000-c000-000500000005', '00000000-0000-4000-c000-000400000005', null, '/products/jb-sockets.jpg', 'Jai Balaji industrial sockets J20 3 SS, J32 5 AS and J63 5 AS', true, 0),
  ('00000000-0000-4000-c000-001000000018', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000033', '/products/models/jb-socket-j20-3-ss.jpg', 'Jai Balaji 16 Amps straight socket J20 3 SS, 2 pole + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000019', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000034', '/products/models/jb-socket-j20-3-as.jpg', 'Jai Balaji 16 Amps angled socket J20 3 AS, 2 pole + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000020', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000035', '/products/models/jb-socket-j32-3-as.jpg', 'Jai Balaji 32 Amps socket J32 3 AS, 2 pole + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000021', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000036', '/products/models/jb-socket-j16-5-as.jpg', 'Jai Balaji 16 Amps angled socket J16 5 AS, 3 pole + N + earth, IP44', true, 0),
  ('00000000-0000-4000-c000-001000000022', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000037', '/products/models/jb-socket-j32-5-as.jpg', 'Jai Balaji 32 Amps angled socket J32 5 AS, 3 pole + N + earth, IP67', true, 0),
  ('00000000-0000-4000-c000-001000000023', '00000000-0000-4000-c000-000400000005', '00000000-0000-4000-c000-000700000038', '/products/models/jb-socket-j63-5-as.jpg', 'Jai Balaji 63 Amps angled socket J63 5 AS, 3 pole + N + earth, IP67', true, 0),
  ('00000000-0000-4000-c000-000500000006', '00000000-0000-4000-c000-000400000006', null, '/products/jb-wall-mounting-sockets.jpg', 'Jai Balaji wall mounting sockets', true, 0),
  ('00000000-0000-4000-c000-000500000007', '00000000-0000-4000-c000-000400000007', null, '/products/jb-connectors-16-32a.jpg', 'Jai Balaji 16 & 32 Amps connector', true, 0),
  ('00000000-0000-4000-c000-000500000008', '00000000-0000-4000-c000-000400000007', null, '/products/jb-connectors-63a.jpg', 'Jai Balaji 63 Amps connector', false, 1),
  ('00000000-0000-4000-c000-001000000024', '00000000-0000-4000-c000-000400000007', '00000000-0000-4000-c000-000700100007', '/products/jb-connectors-16-32a.jpg', 'Jai Balaji 16 & 32 Amps connector', true, 0),
  ('00000000-0000-4000-c000-001000000025', '00000000-0000-4000-c000-000400000007', '00000000-0000-4000-c000-000700100008', '/products/jb-connectors-63a.jpg', 'Jai Balaji 63 Amps connector', true, 0),
  ('00000000-0000-4000-c000-000500000009', '00000000-0000-4000-c000-000400000008', null, '/products/jb-125a-plug-connector.jpg', 'Jai Balaji 125 Amps plug and 125 Amps connector', true, 0),
  ('00000000-0000-4000-c000-001000000026', '00000000-0000-4000-c000-000400000008', '00000000-0000-4000-c000-000700100009', '/products/models/jb-125a-plug.jpg', 'Jai Balaji 125 Amps plug', true, 0),
  ('00000000-0000-4000-c000-001000000027', '00000000-0000-4000-c000-000400000008', '00000000-0000-4000-c000-000700100010', '/products/models/jb-125a-connector.jpg', 'Jai Balaji 125 Amps connector', true, 0),
  ('00000000-0000-4000-c000-000500000010', '00000000-0000-4000-c000-000400000009', null, '/products/jb-125a-sockets.jpg', 'Jai Balaji 125 Amps straight and angled sockets', true, 0),
  ('00000000-0000-4000-c000-001000000028', '00000000-0000-4000-c000-000400000009', '00000000-0000-4000-c000-000700100011', '/products/models/jb-125a-socket-straight.jpg', 'Jai Balaji 125 Amps straight socket', true, 0),
  ('00000000-0000-4000-c000-001000000029', '00000000-0000-4000-c000-000400000009', '00000000-0000-4000-c000-000700100012', '/products/models/jb-125a-socket-angled.jpg', 'Jai Balaji 125 Amps angled socket', true, 0),
  ('00000000-0000-4000-c000-000500000011', '00000000-0000-4000-c000-000400000010', null, '/products/jb-16a-2pin.jpg', 'Jai Balaji 16 Amps 2 pin plug and socket', true, 0),
  ('00000000-0000-4000-c000-001000000030', '00000000-0000-4000-c000-000400000010', '00000000-0000-4000-c000-000700100013', '/products/models/jb-16a-2pin-plug.jpg', 'Jai Balaji 16 Amps 2 pin plug', true, 0),
  ('00000000-0000-4000-c000-001000000031', '00000000-0000-4000-c000-000400000010', '00000000-0000-4000-c000-000700100014', '/products/models/jb-16a-2pin-socket.jpg', 'Jai Balaji 16 Amps 2 pin socket', true, 0),
  ('00000000-0000-4000-c000-000500000012', '00000000-0000-4000-c000-000400000011', null, '/products/jb-heavy-duty-jb2700.jpg', 'Jai Balaji JB2700 heavy duty limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000013', '00000000-0000-4000-c000-000400000012', null, '/products/jb-heavy-duty-jc1125.jpg', 'Jai Balaji JC1125 heavy duty limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000014', '00000000-0000-4000-c000-000400000013', null, '/products/jb-epha-flameproof.jpg', 'Jai Balaji EPHA flame proof switches', true, 0),
  ('00000000-0000-4000-c000-000500000015', '00000000-0000-4000-c000-000400000014', null, '/products/jb-cee-em45.jpg', 'Jai Balaji CEE EM 45 series limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000016', '00000000-0000-4000-c000-000400000015', null, '/products/jb-jw-series.jpg', 'Jai Balaji JW series limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000017', '00000000-0000-4000-c000-000400000016', null, '/products/jb-bc9-limit.jpg', 'Jai Balaji BC 9 limit switches with different actuators', true, 0),
  ('00000000-0000-4000-c000-000500000018', '00000000-0000-4000-c000-000400000017', null, '/products/jb-bc9-mini-limit.jpg', 'Jai Balaji BC 9 mini limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000019', '00000000-0000-4000-c000-000400000018', null, '/products/jb-bc9t-limit.jpg', 'Jai Balaji BC 9 T limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000020', '00000000-0000-4000-c000-000400000019', null, '/products/jb-precision-limit.jpg', 'Jai Balaji precision limit switches', true, 0),
  ('00000000-0000-4000-c000-000500000021', '00000000-0000-4000-c000-000400000020', null, '/products/jb-miniature-snap-action.jpg', 'Jai Balaji miniature snap action switches', true, 0),
  ('00000000-0000-4000-c000-000500000022', '00000000-0000-4000-c000-000400000021', null, '/products/jb-foot-switch.jpg', 'Jai Balaji foot switch and foot switch with guard', true, 0),
  ('00000000-0000-4000-c000-001000000032', '00000000-0000-4000-c000-000400000021', '00000000-0000-4000-c000-000700100017', '/products/models/jb-foot-switch-without-guard.jpg', 'Jai Balaji foot switch', true, 0),
  ('00000000-0000-4000-c000-001000000033', '00000000-0000-4000-c000-000400000021', '00000000-0000-4000-c000-000700100018', '/products/models/jb-foot-switch-with-guard.jpg', 'Jai Balaji foot switch with guard', true, 0),
  ('00000000-0000-4000-c000-000500000023', '00000000-0000-4000-c000-000400000022', null, '/products/models/jb-pull-cord-switch.jpg', 'Jai Balaji pull cord switch', true, 0),
  ('00000000-0000-4000-c000-000500000024', '00000000-0000-4000-c000-000400000023', null, '/products/models/jb-beltsway-switch.jpg', 'Jai Balaji beltsway switch', true, 0),
  ('00000000-0000-4000-c000-000500000025', '00000000-0000-4000-c000-000400000027', null, '/products/da-inductive-sensors.jpg', 'DA inductive proximity sensors in cylindrical, rectangular and slot types', true, 0),
  ('00000000-0000-4000-c000-001000000034', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100019', '/products/models/da-ind-m5-m6-5.jpg', 'DA inductive proximity sensor, Cylindrical, M5 & M6.5', true, 0),
  ('00000000-0000-4000-c000-001000000035', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100020', '/products/models/da-ind-m8.jpg', 'DA inductive proximity sensor, Cylindrical, M8', true, 0),
  ('00000000-0000-4000-c000-001000000036', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100021', '/products/models/da-ind-m12-f-a.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Flush', true, 0),
  ('00000000-0000-4000-c000-001000000037', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100021', '/products/models/da-ind-m12-f-b.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Flush', false, 1),
  ('00000000-0000-4000-c000-001000000038', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100022', '/products/models/da-ind-m12-nf-a.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Non-flush', true, 0),
  ('00000000-0000-4000-c000-001000000039', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100022', '/products/models/da-ind-m12-nf-b.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Non-flush', false, 1),
  ('00000000-0000-4000-c000-001000000040', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100023', '/products/models/da-ind-m18-a.jpg', 'DA inductive proximity sensor, Cylindrical, M18', true, 0),
  ('00000000-0000-4000-c000-001000000041', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100023', '/products/models/da-ind-m18-b.jpg', 'DA inductive proximity sensor, Cylindrical, M18', false, 1),
  ('00000000-0000-4000-c000-001000000042', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100023', '/products/models/da-ind-m18-c.jpg', 'DA inductive proximity sensor, Cylindrical, M18', false, 2),
  ('00000000-0000-4000-c000-001000000043', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100024', '/products/models/da-ind-m30.jpg', 'DA inductive proximity sensor, Cylindrical, M30', true, 0),
  ('00000000-0000-4000-c000-001000000044', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100025', '/products/models/da-ind-m50.jpg', 'DA inductive proximity sensor, Cylindrical, M50', true, 0),
  ('00000000-0000-4000-c000-001000000045', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100026', '/products/models/da-ind-m12x70-flush.jpg', 'DA inductive proximity sensor, Cylindrical, M12 × 70, Flush', true, 0),
  ('00000000-0000-4000-c000-001000000046', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100027', '/products/models/da-ind-m12x70.jpg', 'DA inductive proximity sensor, Cylindrical, M12 × 70', true, 0),
  ('00000000-0000-4000-c000-001000000047', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100028', '/products/models/da-ind-18x60.jpg', 'DA inductive proximity sensor, Cylindrical, 18 × 60', true, 0),
  ('00000000-0000-4000-c000-001000000048', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100029', '/products/models/da-ind-18x18x26.jpg', 'DA inductive proximity sensor, Rectangular, 18 × 18 × 26', true, 0),
  ('00000000-0000-4000-c000-001000000049', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100030', '/products/models/da-ind-18x18x36-a.jpg', 'DA inductive proximity sensor, Rectangular, 18 × 18 × 36', true, 0),
  ('00000000-0000-4000-c000-001000000050', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100030', '/products/models/da-ind-18x18x36-b.jpg', 'DA inductive proximity sensor, Rectangular, 18 × 18 × 36', false, 1),
  ('00000000-0000-4000-c000-001000000051', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100031', '/products/models/da-ind-30x30x54-a.jpg', 'DA inductive proximity sensor, Rectangular, 30 × 30 × 54', true, 0),
  ('00000000-0000-4000-c000-001000000052', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100031', '/products/models/da-ind-30x30x54-b.jpg', 'DA inductive proximity sensor, Rectangular, 30 × 30 × 54', false, 1),
  ('00000000-0000-4000-c000-001000000053', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100032', '/products/models/da-ind-17x17x54.jpg', 'DA inductive proximity sensor, Rectangular, 17 × 17 × 54', true, 0),
  ('00000000-0000-4000-c000-001000000054', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100033', '/products/models/da-ind-10x25x50.jpg', 'DA inductive proximity sensor, Rectangular, 10 × 25 × 50', true, 0),
  ('00000000-0000-4000-c000-001000000055', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100034', '/products/models/da-ind-m8-plug-in-a.jpg', 'DA inductive proximity sensor, Plug-in, M8', true, 0),
  ('00000000-0000-4000-c000-001000000056', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100034', '/products/models/da-ind-m8-plug-in-b.jpg', 'DA inductive proximity sensor, Plug-in, M8', false, 1),
  ('00000000-0000-4000-c000-001000000057', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100035', '/products/models/da-ind-m12-plug-in.jpg', 'DA inductive proximity sensor, Plug-in, M12', true, 0),
  ('00000000-0000-4000-c000-001000000058', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100036', '/products/models/da-ind-m30-plug-in.jpg', 'DA inductive proximity sensor, Plug-in, M30', true, 0),
  ('00000000-0000-4000-c000-001000000059', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100037', '/products/models/da-ind-full-metal.jpg', 'DA inductive proximity sensor, Full metal', true, 0),
  ('00000000-0000-4000-c000-001000000060', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100038', '/products/models/da-ind-slot-10mm.jpg', 'DA inductive proximity sensor, Slot, 10 mm', true, 0),
  ('00000000-0000-4000-c000-001000000061', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100039', '/products/models/da-ind-m50-cam.jpg', 'DA inductive proximity sensor, Cam type, M50', true, 0),
  ('00000000-0000-4000-c000-001000000062', '00000000-0000-4000-c000-000400000027', '00000000-0000-4000-c000-000700100040', '/products/models/da-ind-micro-switch.jpg', 'DA inductive proximity sensor, Micro switch type', true, 0),
  ('00000000-0000-4000-c000-000500000026', '00000000-0000-4000-c000-000400000028', null, '/products/da-capacitive-sensors.jpg', 'DA capacitive proximity sensors M12, M18, M30 and M50', true, 0),
  ('00000000-0000-4000-c000-001000000063', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100041', '/products/models/da-cap-m12.jpg', 'DA capacitive proximity sensor M12', true, 0),
  ('00000000-0000-4000-c000-001000000064', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100042', '/products/models/da-cap-m18.jpg', 'DA capacitive proximity sensor M18', true, 0),
  ('00000000-0000-4000-c000-001000000065', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100043', '/products/models/da-cap-m30.jpg', 'DA capacitive proximity sensor M30', true, 0),
  ('00000000-0000-4000-c000-001000000066', '00000000-0000-4000-c000-000400000028', '00000000-0000-4000-c000-000700100044', '/products/models/da-cap-m50.jpg', 'DA capacitive proximity sensor M50', true, 0),
  ('00000000-0000-4000-c000-000500000027', '00000000-0000-4000-c000-000400000031', null, '/products/kaycee-stroke-counter.jpg', 'Kaycee mechanical stroke counter', true, 0),
  ('00000000-0000-4000-c000-000500000028', '00000000-0000-4000-c000-000400000032', null, '/products/kaycee-stroke-counter.jpg', 'Kaycee mechanical stroke counter', true, 0),
  ('00000000-0000-4000-c000-000500000029', '00000000-0000-4000-c000-000400000033', null, '/products/kaycee-revolution-counter-sr5rl.jpg', 'Kaycee revolution counter type SR5RL/DB/1:2 with 5 digit display and reset lever', true, 0),
  ('00000000-0000-4000-c000-000500000030', '00000000-0000-4000-c000-000400000033', null, '/products/kaycee-stroke-counter.jpg', 'Kaycee mechanical counter', false, 1),
  ('00000000-0000-4000-c000-001000000067', '00000000-0000-4000-c000-000400000033', '00000000-0000-4000-c000-000700000043', '/products/kaycee-revolution-counter-sr5rl.jpg', 'Kaycee revolution counter type SR5RL/DB/1:2 with 5 digit display and reset lever', true, 0),
  ('00000000-0000-4000-c000-000500000031', '00000000-0000-4000-c000-000400000034', null, '/products/kaycee-measuring-machine-rubber.jpg', 'Kaycee measuring machine with rubber covered wheels', true, 0),
  ('00000000-0000-4000-c000-000500000032', '00000000-0000-4000-c000-000400000034', null, '/products/kaycee-measuring-machine-knurled.jpg', 'Kaycee measuring machine with knurled aluminium wheels', false, 1),
  ('00000000-0000-4000-c000-000500000033', '00000000-0000-4000-c000-000400000035', null, '/products/kaycee-micro-switch-actuators.jpg', 'Kaycee micro switch actuator types', true, 0),
  ('00000000-0000-4000-c000-000500000034', '00000000-0000-4000-c000-000400000035', null, '/products/kaycee-micro-switch-enclosure.jpg', 'Kaycee micro switch in metal enclosure', false, 1),
  ('00000000-0000-4000-c000-000500000035', '00000000-0000-4000-c000-000400000036', null, '/products/pankaj-wire-wound.jpg', 'Pankaj single turn wire wound potentiometers R.W-1 to R.W-15', true, 0),
  ('00000000-0000-4000-c000-001000000068', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000050', '/products/models/pankaj-rw-1.jpg', 'Pankaj R.W-1 wire wound potentiometer, 1 Watt', true, 0),
  ('00000000-0000-4000-c000-001000000069', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000050', '/products/models/pankaj-rw-1-plastic-shaft.jpg', 'Pankaj R.W-1 with high engineering plastic shaft, 19 mm and 25 mm', false, 1),
  ('00000000-0000-4000-c000-001000000070', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000051', '/products/models/pankaj-rw-3.jpg', 'Pankaj R.W-3 wire wound potentiometer, 3 Watt', true, 0),
  ('00000000-0000-4000-c000-001000000071', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000051', '/products/models/pankaj-rw-3-plastic-shaft.jpg', 'Pankaj R.W-3 with high engineering plastic shaft, 19 mm and 25 mm', false, 1),
  ('00000000-0000-4000-c000-001000000072', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000052', '/products/models/pankaj-rw-5.jpg', 'Pankaj R.W-5 wire wound potentiometer, 5 Watt', true, 0),
  ('00000000-0000-4000-c000-001000000073', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000053', '/products/models/pankaj-rw-7-5.jpg', 'Pankaj R.W-7.5 wire wound potentiometer, 7.5 Watt', true, 0),
  ('00000000-0000-4000-c000-001000000074', '00000000-0000-4000-c000-000400000036', '00000000-0000-4000-c000-000700000054', '/products/models/pankaj-rw-15.jpg', 'Pankaj R.W-15 wire wound potentiometer, 15 Watt', true, 0),
  ('00000000-0000-4000-c000-000500000036', '00000000-0000-4000-c000-000400000037', null, '/products/pankaj-military-grade.jpg', 'Pankaj military grade IP 65 potentiometers JR.W-1 and SR.W-3', true, 0),
  ('00000000-0000-4000-c000-001000000075', '00000000-0000-4000-c000-000400000037', '00000000-0000-4000-c000-000700000055', '/products/models/pankaj-jrw-1.jpg', 'Pankaj JR.W-1 military grade IP 65 potentiometer', true, 0),
  ('00000000-0000-4000-c000-001000000076', '00000000-0000-4000-c000-000400000037', '00000000-0000-4000-c000-000700000056', '/products/models/pankaj-srw-3.jpg', 'Pankaj SR.W-3 military grade IP 65 potentiometer', true, 0),
  ('00000000-0000-4000-c000-000500000037', '00000000-0000-4000-c000-000400000038', null, '/products/pankaj-rcp-servo.jpg', 'Pankaj rotary conductive plastic servo potentiometers RCP-35-A, RCP-35-AG, RCP-50-A and HSCP-50-A', true, 0),
  ('00000000-0000-4000-c000-001000000077', '00000000-0000-4000-c000-000400000038', '00000000-0000-4000-c000-000700000057', '/products/models/pankaj-rcp-35-a.jpg', 'Pankaj RCP-35-A rotary conductive plastic servo potentiometer', true, 0),
  ('00000000-0000-4000-c000-001000000078', '00000000-0000-4000-c000-000400000038', '00000000-0000-4000-c000-000700000058', '/products/models/pankaj-rcp-35-ag.jpg', 'Pankaj RCP-35-AG rotary conductive plastic servo potentiometer', true, 0),
  ('00000000-0000-4000-c000-001000000079', '00000000-0000-4000-c000-000400000038', '00000000-0000-4000-c000-000700000059', '/products/models/pankaj-rcp-50-a.jpg', 'Pankaj RCP-50-A rotary conductive plastic servo potentiometer, front and label', true, 0),
  ('00000000-0000-4000-c000-001000000080', '00000000-0000-4000-c000-000400000038', '00000000-0000-4000-c000-000700000060', '/products/models/pankaj-hscp-50-a.jpg', 'Pankaj HSCP-50-A hollow shaft servo potentiometer', true, 0),
  ('00000000-0000-4000-c000-000500000038', '00000000-0000-4000-c000-000400000039', null, '/products/pankaj-lcp-linear.jpg', 'Pankaj LCP-10 and LCP-20 linear potentiometers', true, 0),
  ('00000000-0000-4000-c000-000500000039', '00000000-0000-4000-c000-000400000040', null, '/products/pankaj-lcp-20-v.jpg', 'Pankaj LCP-20-V short stroke conductive plastic potentiometer', true, 0),
  ('00000000-0000-4000-c000-000500000040', '00000000-0000-4000-c000-000400000041', null, '/products/pankaj-mw-cp.jpg', 'Pankaj MW-CP-20 multi wire conductive plastic potentiometer', true, 0)
on conflict do nothing;

update public.brands set logo_url = '/brands/jai-balaji.jpg' where id = '00000000-0000-4000-c000-000200000001' and logo_url = '';

update public.brands set logo_url = '/brands/dolphin-automation.jpg' where id = '00000000-0000-4000-c000-000200000002' and logo_url = '';

update public.brands set logo_url = '/brands/pankaj.jpg' where id = '00000000-0000-4000-c000-000200000004' and logo_url = '';

commit;

-- ════════ migrations/20261209000000_table_grants.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Table and function privileges
--
-- Newer Supabase projects no longer grant the API roles (anon, authenticated)
-- access to tables created in the public schema automatically. Without these
-- grants every request fails with "permission denied for table …".
--
-- Grants only open the door to the table; row level security (set up in the
-- earlier migrations) still decides which rows each person may read or change:
--   anon (website visitors)  → read the catalogue only; published products only.
--   authenticated            → same, plus writes — which RLS allows only for
--                              users listed in admin_users.
-- Visitors get no access to enquiries or admin_users at all; they submit
-- enquiries through submit_enquiry().
-- ════════════════════════════════════════════════════════════════════════════

grant usage on schema public to anon, authenticated;

-- Catalogue: visitors read, signed-in users read/write (RLS: admins only write).
do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'brands', 'brand_images', 'product_families', 'products', 'product_variants',
    'specifications', 'product_applications', 'product_images', 'product_options',
    'product_option_values', 'product_variant_option_values', 'site_images'
  ] loop
    execute format('grant select on public.%I to anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Live-update signal: everyone reads it; only the trigger function writes it.
grant select on public.catalogue_revision to anon, authenticated;

-- Enquiries: admins only (RLS checks is_admin); visitors use submit_enquiry().
revoke all on public.enquiries from anon;
grant select, update, delete on public.enquiries to authenticated;

-- Admin list: readable by admins (RLS), never by visitors.
revoke all on public.admin_users from anon;
grant select on public.admin_users to authenticated;

-- Functions.
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.submit_enquiry(jsonb) to anon, authenticated;
grant execute on function public.save_product(jsonb) to authenticated;
grant execute on function public.save_brand(jsonb) to authenticated;
grant execute on function public.save_site_images(jsonb) to authenticated;

-- ════════ migrations/20261211000000_enquiry_items.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Multi-item enquiries
--
-- A visitor can now enquire about several products, specific models and/or a
-- whole brand range in one go, each with its own quantity. The items are kept
-- in enquiries.items (jsonb array) as a snapshot of what the visitor saw —
-- product, brand, category, family, model number, configuration and key specs
-- — so the enquiry still reads correctly after the catalogue is edited.
--
-- enquiries.product keeps a one-line summary of the items (older admin views,
-- exports) and enquiries.product_id the first linked product.
--
-- Item shape (all strings capped; ids only kept when they point at something
-- the public can see):
--   { kind: 'product' | 'model' | 'brand',
--     product_id, variant_id, brand_id,
--     label, product_name, brand_name, category_name, family_name,
--     model_number, configuration, specs: [text], quantity }
--
-- The source column now also records 'whatsapp' when the visitor sent the
-- enquiry through WhatsApp (a copy is saved so the admin sees it too).
-- ════════════════════════════════════════════════════════════════════════════

alter table public.enquiries add column if not exists items jsonb not null default '[]'::jsonb;

alter table public.enquiries drop constraint if exists enquiries_items_check;
alter table public.enquiries add constraint enquiries_items_check
  check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 50 and pg_column_size(items) <= 131072);

-- The summary of several items is longer than one product name.
alter table public.enquiries drop constraint if exists enquiries_product_check;
alter table public.enquiries add constraint enquiries_product_check check (length(product) <= 2000);

-- uuid from text, or null when it isn't one (local-mode ids, tampered input).
create or replace function public.enquiry_try_uuid(value text)
returns uuid
language plpgsql
immutable
as $$
begin
  return nullif(btrim(coalesce(value, '')), '')::uuid;
exception when invalid_text_representation then
  return null;
end $$;

-- Payload: { full_name, company_name, phone, email, product, product_id,
--            quantity, message, contact_method, source, items: [...] }
create or replace function public.submit_enquiry(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id    uuid;
  v_phone   text := btrim(coalesce(payload ->> 'phone', ''));
  v_product uuid;
  v_items   jsonb;
  v_raw     jsonb := case when jsonb_typeof(payload -> 'items') = 'array' then payload -> 'items' else '[]'::jsonb end;
begin
  -- Flood protection: the same phone number at most 3 times in 10 minutes,
  -- and at most 60 enquiries site-wide per minute.
  if (select count(*) from public.enquiries
      where phone_key = regexp_replace(v_phone, '[^0-9]', '', 'g')
        and created_at > now() - interval '10 minutes') >= 3
  then
    raise exception 'Too many enquiries from this number. Please wait a few minutes or call us.'
      using errcode = 'P0001', hint = 'enquiry_rate_limited';
  end if;
  if (select count(*) from public.enquiries where created_at > now() - interval '1 minute') >= 60 then
    raise exception 'We are receiving a lot of enquiries right now. Please try again shortly.'
      using errcode = 'P0001', hint = 'enquiry_rate_limited';
  end if;

  -- Rebuild every item from known keys only, with capped lengths. Product,
  -- model and brand ids are kept only when they exist (and the product is
  -- published); the text snapshot is kept either way.
  select coalesce(jsonb_agg(item order by n), '[]'::jsonb)
    into v_items
  from (
    select n, jsonb_strip_nulls(jsonb_build_object(
      'kind',          case when e ->> 'kind' in ('product', 'model', 'brand') then e ->> 'kind' else 'product' end,
      'product_id',    p.id,
      'variant_id',    v.id,
      'brand_id',      b.id,
      'label',         left(btrim(coalesce(e ->> 'label', '')), 300),
      'product_name',  left(btrim(coalesce(e ->> 'product_name', '')), 200),
      'brand_name',    left(btrim(coalesce(e ->> 'brand_name', '')), 120),
      'category_name', left(btrim(coalesce(e ->> 'category_name', '')), 120),
      'family_name',   left(btrim(coalesce(e ->> 'family_name', '')), 120),
      'model_number',  left(btrim(coalesce(e ->> 'model_number', '')), 120),
      'configuration', left(btrim(coalesce(e ->> 'configuration', '')), 300),
      'specs', (
        select coalesce(jsonb_agg(left(btrim(s), 200) order by k), '[]'::jsonb)
        from jsonb_array_elements_text(
          case when jsonb_typeof(e -> 'specs') = 'array' then e -> 'specs' else '[]'::jsonb end
        ) with ordinality as sp(s, k)
        where k <= 12 and btrim(s) <> ''
      ),
      'quantity',      left(btrim(coalesce(e ->> 'quantity', '')), 60)
    )) as item
    from jsonb_array_elements(v_raw) with ordinality as t(e, n)
    left join public.products p
      on p.id = public.enquiry_try_uuid(e ->> 'product_id') and p.status = 'published'
    left join public.product_variants v
      on v.id = public.enquiry_try_uuid(e ->> 'variant_id') and v.product_id = p.id
    left join public.brands b
      on b.id = public.enquiry_try_uuid(e ->> 'brand_id')
    where n <= 50 and jsonb_typeof(e) = 'object'
      and btrim(coalesce(e ->> 'label', '')) <> ''
  ) items;

  -- Only link products the public can actually see.
  v_product := public.enquiry_try_uuid(payload ->> 'product_id');
  if v_product is null then
    v_product := public.enquiry_try_uuid(v_items -> 0 ->> 'product_id');
  end if;
  if v_product is not null and not exists (
    select 1 from public.products where id = v_product and status = 'published'
  ) then
    v_product := null;
  end if;

  insert into public.enquiries (
    full_name, company_name, phone, email, product, product_id,
    quantity, message, contact_method, source, items
  ) values (
    btrim(coalesce(payload ->> 'full_name', '')),
    btrim(coalesce(payload ->> 'company_name', '')),
    v_phone,
    lower(btrim(coalesce(payload ->> 'email', ''))),
    left(btrim(coalesce(payload ->> 'product', '')), 2000),
    v_product,
    btrim(coalesce(payload ->> 'quantity', '')),
    btrim(coalesce(payload ->> 'message', '')),
    coalesce(nullif(payload ->> 'contact_method', ''), 'Phone'),
    left(coalesce(nullif(payload ->> 'source', ''), 'website'), 40),
    v_items
  )
  returning id into new_id;

  return new_id;
end $$;

revoke all on function public.submit_enquiry(jsonb) from public;
grant execute on function public.submit_enquiry(jsonb) to anon, authenticated;

-- ════════ migrations/20261221000000_enquiry_email_notifications.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Enquiry email notifications (Resend, via the notify-enquiry Edge Function)
--
-- Flow
--   1. submit_enquiry() inserts an enquiry (unchanged).
--   2. An AFTER INSERT trigger adds one row to public.enquiry_notifications
--      (the "outbox") and queues an HTTP call to the Edge Function with pg_net.
--      pg_net only sends the request after the transaction commits, and every
--      notification step is wrapped so it can never make the enquiry fail:
--      the enquiry is always saved, whatever happens to the email.
--   3. The Edge Function claims the outbox row (claim_enquiry_notifications),
--      sends the email through Resend and records the result
--      (finish_enquiry_notification). The Resend API key lives only in the
--      function's secrets.
--   4. Failed sends are retried with backoff by a pg_cron job every 5 minutes
--      (up to max_attempts), and admins can retry by hand from the dashboard
--      (retry_enquiry_notification). Every attempt is logged in
--      public.enquiry_notification_attempts.
--
-- Duplicate protection
--   • unique (enquiry_id, channel): one outbox row, so one email, per enquiry.
--   • claiming is an atomic UPDATE … FOR UPDATE SKIP LOCKED on rows that are
--     due, so two concurrent calls can never both send the same row.
--   • a row marked 'sent' is never claimed or reset again.
--   • the Edge Function passes an Idempotency-Key to Resend, so even a crash
--     between "Resend accepted" and "marked sent" does not send twice.
--   • an identical resubmission (same phone, message and items within 10
--     minutes, e.g. a double click) is marked 'skipped' instead of emailed.
--
-- Which enquiries are emailed
--   Everything except copies saved when the visitor chose WhatsApp
--   (source = 'whatsapp'): that message reaches you on WhatsApp already.
--
-- One-time setup after running this file (see docs/ENQUIRY_NOTIFICATIONS.md):
--   select public.configure_enquiry_notifications('https://<project-ref>.supabase.co');
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists pg_net with schema extensions;

-- ── Outbox ──────────────────────────────────────────────────────────────────

create table if not exists public.enquiry_notifications (
  id                  uuid primary key default gen_random_uuid(),
  enquiry_id          uuid not null references public.enquiries (id) on delete cascade,
  channel             text not null default 'email' check (channel in ('email')),
  -- pending: waiting to be sent (first try, or a retry at next_attempt_at)
  -- sending: claimed by the Edge Function (reclaimable after locked_until)
  -- sent:    delivered to Resend — final
  -- failed:  gave up (attempts used up, or an error retrying cannot fix)
  -- skipped: duplicate of another enquiry, nothing to send
  status              text not null default 'pending'
                      check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts            integer not null default 0,
  max_attempts        integer not null default 8,
  next_attempt_at     timestamptz not null default now(),
  locked_until        timestamptz,
  last_error          text not null default '',
  provider_message_id text,
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint enquiry_notifications_once unique (enquiry_id, channel)
);
create index if not exists enquiry_notifications_due_idx
  on public.enquiry_notifications (next_attempt_at) where status in ('pending', 'sending');

drop trigger if exists enquiry_notifications_updated_at on public.enquiry_notifications;
create trigger enquiry_notifications_updated_at before update on public.enquiry_notifications
  for each row execute function public.set_updated_at();

create table if not exists public.enquiry_notification_attempts (
  id              bigint generated always as identity primary key,
  notification_id uuid not null references public.enquiry_notifications (id) on delete cascade,
  attempt         integer not null,
  ok              boolean not null,
  error           text not null default '',
  created_at      timestamptz not null default now()
);
create index if not exists enquiry_notification_attempts_idx
  on public.enquiry_notification_attempts (notification_id, created_at desc);

alter table public.enquiry_notifications         enable row level security;
alter table public.enquiry_notification_attempts enable row level security;

drop policy if exists "admin read" on public.enquiry_notifications;
create policy "admin read" on public.enquiry_notifications for select using (public.is_admin());
drop policy if exists "admin read" on public.enquiry_notification_attempts;
create policy "admin read" on public.enquiry_notification_attempts for select using (public.is_admin());
-- No write policies: only the security-definer functions below change these.

revoke all on public.enquiry_notifications, public.enquiry_notification_attempts from anon;
grant select on public.enquiry_notifications, public.enquiry_notification_attempts to authenticated;
grant all on public.enquiry_notifications, public.enquiry_notification_attempts to service_role;
-- The Edge Function reads the enquiry it is emailing about.
grant usage on schema public to service_role;
grant select on public.enquiries to service_role;

-- ── Configuration (Supabase Vault) ──────────────────────────────────────────
-- enquiry_notify_url:    https://<project-ref>.supabase.co (set by configure_…)
-- enquiry_notify_secret: random token generated here; sent by pg_net and
--                        checked by the Edge Function, so only this database
--                        can trigger it. It never leaves the server.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'enquiry_notify_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'enquiry_notify_secret',
      'Shared token between the database and the notify-enquiry Edge Function'
    );
  end if;
end $$;

create or replace function public.enquiry_notify_setting(p_name text)
returns text
language sql
stable
security definer
set search_path = public
as $$ select decrypted_secret from vault.decrypted_secrets where name = p_name limit 1 $$;

-- Run once from the SQL editor with your project URL.
create or replace function public.configure_enquiry_notifications(p_project_url text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text := rtrim(btrim(p_project_url), '/');
  v_id  uuid;
begin
  if v_url !~ '^https?://[^/]+$' then
    raise exception 'Pass the project URL only, e.g. https://abcd1234.supabase.co';
  end if;
  select id into v_id from vault.secrets where name = 'enquiry_notify_url';
  if v_id is null then
    perform vault.create_secret(v_url, 'enquiry_notify_url', 'Supabase project URL for enquiry notifications');
  else
    perform vault.update_secret(v_id, v_url);
  end if;
  -- Send anything that queued up before the URL was known.
  perform public.dispatch_enquiry_notifications(null);
  return 'Enquiry notifications will be sent through ' || v_url || '/functions/v1/notify-enquiry';
end $$;

-- ── Dispatch: queue a call to the Edge Function ─────────────────────────────
-- p_enquiry_id null = process every due row (retries).
-- Never raises: a notification problem must not affect the caller.

create or replace function public.dispatch_enquiry_notifications(p_enquiry_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url    text := public.enquiry_notify_setting('enquiry_notify_url');
  v_secret text := public.enquiry_notify_setting('enquiry_notify_secret');
begin
  if v_url is null or v_secret is null then
    raise log 'enquiry notifications: not configured yet; run configure_enquiry_notifications()';
    return false;
  end if;
  perform net.http_post(
    url := v_url || '/functions/v1/notify-enquiry',
    body := case when p_enquiry_id is null then jsonb_build_object('mode', 'retry')
                 else jsonb_build_object('enquiry_id', p_enquiry_id) end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
    timeout_milliseconds := 30000
  );
  return true;
exception when others then
  raise warning 'enquiry notifications: could not queue request: %', sqlerrm;
  return false;
end $$;

-- ── Trigger: every new enquiry gets an outbox row ───────────────────────────

create or replace function public.queue_enquiry_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_duplicate uuid;
begin
  if new.source = 'whatsapp' then
    return new;
  end if;

  begin
    -- Same person, same message, same items, a few minutes apart: one email is enough.
    select e.id into v_duplicate
    from public.enquiries e
    join public.enquiry_notifications n on n.enquiry_id = e.id and n.channel = 'email'
    where e.id <> new.id
      and e.phone_key = new.phone_key
      and e.message = new.message
      and e.items = new.items
      and e.product = new.product
      and e.created_at > new.created_at - interval '10 minutes'
      and n.status <> 'skipped'
    limit 1;

    if v_duplicate is not null then
      insert into public.enquiry_notifications (enquiry_id, status, last_error)
      values (new.id, 'skipped', 'Duplicate of enquiry ' || v_duplicate || ' (already emailed).')
      on conflict (enquiry_id, channel) do nothing;
    else
      insert into public.enquiry_notifications (enquiry_id) values (new.id)
      on conflict (enquiry_id, channel) do nothing;
      perform public.dispatch_enquiry_notifications(new.id);
    end if;
  exception when others then
    -- Keep the enquiry no matter what; the cron job picks up anything left pending.
    raise warning 'enquiry notifications: could not queue enquiry %: %', new.id, sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists enquiries_queue_notification on public.enquiries;
create trigger enquiries_queue_notification after insert on public.enquiries
  for each row execute function public.queue_enquiry_notification();

-- ── Edge Function API (service_role only) ───────────────────────────────────

create or replace function public.enquiry_notify_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(p_secret, '') <> ''
     and p_secret = public.enquiry_notify_setting('enquiry_notify_secret')
$$;

-- Atomically takes due rows: pending rows whose time has come, and rows stuck
-- in 'sending' (the function crashed) once their lock has expired.
create or replace function public.claim_enquiry_notifications(p_enquiry_id uuid default null, p_limit integer default 10)
returns table (notification_id uuid, enquiry_id uuid, attempt integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.enquiry_notifications n
     set status = 'sending',
         attempts = n.attempts + 1,
         locked_until = now() + interval '2 minutes'
   where n.id in (
     select q.id from public.enquiry_notifications q
      where q.channel = 'email'
        and (p_enquiry_id is null or q.enquiry_id = p_enquiry_id)
        and ((q.status = 'pending' and q.next_attempt_at <= now())
          or (q.status = 'sending' and q.locked_until < now()))
      order by q.next_attempt_at
      limit greatest(1, least(coalesce(p_limit, 10), 50))
      for update skip locked
   )
  returning n.id, n.enquiry_id, n.attempts;
end $$;

-- Records the outcome of one claimed attempt.
create or replace function public.finish_enquiry_notification(
  p_notification_id uuid,
  p_ok boolean,
  p_error text default '',
  p_provider_message_id text default null,
  p_retryable boolean default true
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  n        public.enquiry_notifications;
  v_err    text := left(coalesce(p_error, ''), 2000);
  v_status text;
  -- Wait after attempt 1, 2, 3, …
  v_delays interval[] := array['1 minute', '5 minutes', '15 minutes', '1 hour', '3 hours', '6 hours', '12 hours']::interval[];
begin
  select * into n from public.enquiry_notifications where id = p_notification_id for update;
  if not found or n.status <> 'sending' then
    return coalesce(n.status, 'missing');
  end if;

  insert into public.enquiry_notification_attempts (notification_id, attempt, ok, error)
  values (n.id, n.attempts, p_ok, case when p_ok then '' else v_err end);

  if p_ok then
    update public.enquiry_notifications
       set status = 'sent', sent_at = now(), locked_until = null, last_error = '',
           provider_message_id = p_provider_message_id
     where id = n.id;
    return 'sent';
  end if;

  v_status := case when p_retryable and n.attempts < n.max_attempts then 'pending' else 'failed' end;
  update public.enquiry_notifications
     set status = v_status,
         locked_until = null,
         last_error = v_err,
         next_attempt_at = now() + coalesce(v_delays[n.attempts], interval '12 hours')
   where id = n.id;
  return v_status;
end $$;

-- ── Admin: retry by hand ────────────────────────────────────────────────────
-- Also works for enquiries saved before this migration. Never re-sends an
-- email that was already delivered.

create or replace function public.retry_enquiry_notification(p_enquiry_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'Only admins can resend notifications' using errcode = '42501';
  end if;
  if not exists (select 1 from public.enquiries where id = p_enquiry_id) then
    raise exception 'Enquiry not found' using errcode = 'P0002';
  end if;

  insert into public.enquiry_notifications as n (enquiry_id)
  values (p_enquiry_id)
  on conflict (enquiry_id, channel) do update
     set status = 'pending', attempts = 0, next_attempt_at = now(), locked_until = null
   where n.status in ('failed', 'pending', 'skipped')
  returning n.status into v_status;

  if v_status is null then
    select status into v_status from public.enquiry_notifications
     where enquiry_id = p_enquiry_id and channel = 'email';
    return v_status;  -- 'sent' or 'sending': nothing to do
  end if;

  perform public.dispatch_enquiry_notifications(p_enquiry_id);
  return 'pending';
end $$;

-- ── Retry job ───────────────────────────────────────────────────────────────

create or replace function public.retry_due_enquiry_notifications()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.enquiry_notifications
     where (status = 'pending' and next_attempt_at <= now())
        or (status = 'sending' and locked_until < now())
  ) then
    return public.dispatch_enquiry_notifications(null);
  end if;
  return false;
end $$;

do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule(
    'retry-enquiry-notifications',
    '*/5 * * * *',
    'select public.retry_due_enquiry_notifications()'
  );
exception when others then
  raise warning 'pg_cron unavailable (%): enable it under Database → Extensions and re-run this block to schedule retries.', sqlerrm;
end $$;

-- ── Function privileges ─────────────────────────────────────────────────────
-- Supabase grants EXECUTE on new public functions to anon/authenticated by
-- default; take that back for everything internal.

do $$
declare f text;
begin
  foreach f in array array[
    'public.enquiry_notify_setting(text)',
    'public.configure_enquiry_notifications(text)',
    'public.dispatch_enquiry_notifications(uuid)',
    'public.queue_enquiry_notification()',
    'public.enquiry_notify_secret_ok(text)',
    'public.claim_enquiry_notifications(uuid, integer)',
    'public.finish_enquiry_notification(uuid, boolean, text, text, boolean)',
    'public.retry_due_enquiry_notifications()',
    'public.retry_enquiry_notification(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function public.enquiry_notify_secret_ok(text) to service_role;
grant execute on function public.claim_enquiry_notifications(uuid, integer) to service_role;
grant execute on function public.finish_enquiry_notification(uuid, boolean, text, text, boolean) to service_role;
grant execute on function public.retry_enquiry_notification(uuid) to authenticated;

-- ── Realtime: admins see the email status change live ──────────────────────

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'enquiry_notifications'
  ) then
    alter publication supabase_realtime add table public.enquiry_notifications;
  end if;
end $$;

-- ════════ migrations/20261222000000_simple_enquiry_notifications.sql ════════
-- ════════════════════════════════════════════════════════════════════════════
-- Simple enquiry notifications: WhatsApp, sent straight from the database.
-- Replaces the Resend / Edge Function design of
-- 20261221000000_enquiry_email_notifications.sql (run that file first; this
-- one builds on its tables and removes the parts no longer needed).
--
-- Every new enquiry is sent to WhatsApp +91 6354565312 through CallMeBot
-- (callmebot.com): free; you get a key by sending it one WhatsApp message
-- from that phone. Automatic email is switched off (every email service needs
-- an account/key); all enquiries stay in Supabase and the admin dashboard.
--
-- How it works
--   An AFTER INSERT trigger on enquiries adds one WhatsApp row to
--   enquiry_notifications (never more than one per enquiry) and fires the
--   HTTP request with pg_net, which sends it right after the enquiry is
--   committed. A pg_cron job runs every minute: it reads the answer from
--   net._http_response, marks the row sent, or schedules a retry (1 min,
--   5 min, 15 min, 1 h, … up to 8 attempts). The enquiry itself is always
--   saved, whatever happens to the notification.
--
-- Safe to run more than once.
--
-- One-time setup (SQL Editor), after getting your CallMeBot key:
--   select public.setup_enquiry_notifications('YOUR_CALLMEBOT_KEY');
-- ════════════════════════════════════════════════════════════════════════════

-- ── Allow a WhatsApp channel (old email rows stay as history) ───────────────

alter table public.enquiry_notifications drop constraint if exists enquiry_notifications_channel_check;
alter table public.enquiry_notifications add constraint enquiry_notifications_channel_check
  check (channel in ('email', 'whatsapp'));

-- ── Who gets the WhatsApp (edit here to change it) ──────────────────────────

create or replace function public.enquiry_notify_recipient(p_channel text)
returns text
language sql
immutable
as $$
  select case p_channel when 'whatsapp' then '+916354565312' end
$$;

-- ── Settings, kept in Supabase Vault ────────────────────────────────────────
-- callmebot_apikey  the WhatsApp key from CallMeBot

create or replace function public.enquiry_notify_put(p_name text, p_value text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then
    perform vault.create_secret(p_value, p_name, 'Enquiry notifications setting');
  else
    perform vault.update_secret(v_id, p_value);
  end if;
end $$;

drop function if exists public.setup_enquiry_notifications(text, text);

create or replace function public.setup_enquiry_notifications(p_whatsapp_apikey text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_whatsapp_apikey, ''));
begin
  if v_key = '' or v_key ~ '\s' then
    raise exception 'Paste the CallMeBot API key exactly as WhatsApp sent it (digits only, no spaces).';
  end if;
  perform public.enquiry_notify_put('callmebot_apikey', v_key);
  -- Send whatever was waiting for this setup straight away.
  update public.enquiry_notifications set next_attempt_at = now()
   where status = 'pending' and channel = 'whatsapp';
  perform public.retry_due_enquiry_notifications();
  return 'Saved. New enquiries will be sent to WhatsApp ' || public.enquiry_notify_recipient('whatsapp') || '.';
end $$;

-- ── Message content ─────────────────────────────────────────────────────────

-- One line per product: "• JB 16A Plug (Model JB-16) – 3 pin × 20"
create or replace function public.enquiry_products_text(e public.enquiries)
returns text
language sql
stable
as $$
  select case
    when jsonb_array_length(coalesce(e.items, '[]'::jsonb)) = 0 then
      '• ' || coalesce(nullif(e.product, ''), 'General enquiry')
           || case when e.quantity <> '' then ' × ' || e.quantity else '' end
    else (
      select string_agg(
        '• ' || coalesce(nullif(i ->> 'label', ''), 'Product')
             || case when coalesce(i ->> 'model_number', '') <> ''
                      and position(i ->> 'model_number' in coalesce(i ->> 'label', '')) = 0
                     then ' (Model ' || (i ->> 'model_number') || ')' else '' end
             || case when coalesce(i ->> 'configuration', '') <> '' then ' – ' || (i ->> 'configuration') else '' end
             || ' × ' || coalesce(nullif(i ->> 'quantity', ''), nullif(e.quantity, ''), '—'),
        E'\n' order by n)
      from jsonb_array_elements(e.items) with ordinality as t(i, n)
    )
  end
$$;

-- ── Send one notification ───────────────────────────────────────────────────
-- Takes a due 'pending' row, fires the request with pg_net and marks the row
-- 'sending' with the request id; retry_due_enquiry_notifications() reads the
-- answer later. Never raises.

create or replace function public.send_enquiry_notification(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  n      public.enquiry_notifications;
  e      public.enquiries;
  v_key  text;
  v_text text;
  v_req  bigint;
begin
  select * into n from public.enquiry_notifications
   where id = p_id and status = 'pending' and next_attempt_at <= now()
   for update skip locked;
  if not found then return; end if;

  if n.channel <> 'whatsapp' then
    update public.enquiry_notifications
       set status = 'skipped', last_error = 'Automatic email is switched off.'
     where id = n.id;
    return;
  end if;

  select * into e from public.enquiries where id = n.enquiry_id;
  if not found then
    update public.enquiry_notifications set status = 'failed', last_error = 'Enquiry was deleted.' where id = n.id;
    return;
  end if;

  v_key := public.enquiry_notify_setting('callmebot_apikey');
  if coalesce(v_key, '') = '' then
    update public.enquiry_notifications
       set last_error = 'Waiting for setup: the WhatsApp (CallMeBot) key is not saved yet.',
           next_attempt_at = now() + interval '5 minutes'
     where id = n.id;
    return;
  end if;

  v_text := left(concat_ws(E'\n',
    '*New enquiry – Protect Electricals*',
    '',
    'Name: ' || e.full_name,
    nullif('Company: ' || e.company_name, 'Company: '),
    'Phone: ' || e.phone,
    nullif('Email: ' || e.email, 'Email: '),
    case when e.source = 'whatsapp' then '(Sent with the WhatsApp button: the customer may also message you directly.)' end,
    '',
    '*Products*',
    public.enquiry_products_text(e),
    '',
    '*Message*',
    e.message
  ), 1500);

  v_req := net.http_get(
    url := 'https://api.callmebot.com/whatsapp.php',
    params := jsonb_build_object('phone', public.enquiry_notify_recipient('whatsapp'), 'text', v_text, 'apikey', v_key),
    timeout_milliseconds := 30000
  );

  update public.enquiry_notifications
     set status = 'sending', attempts = attempts + 1,
         provider_message_id = v_req::text, locked_until = now() + interval '5 minutes'
   where id = n.id;
exception when others then
  raise warning 'enquiry notifications: could not send %: %', p_id, sqlerrm;
  begin
    update public.enquiry_notifications
       set last_error = left('Could not send: ' || sqlerrm, 500), next_attempt_at = now() + interval '5 minutes'
     where id = p_id and status = 'pending';
  exception when others then null;
  end;
end $$;

-- ── Read the answers, retry what failed (pg_cron, every minute) ─────────────

create or replace function public.retry_due_enquiry_notifications()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n         public.enquiry_notifications;
  v_found   boolean;
  v_code    integer;
  v_content text;
  v_timeout boolean;
  v_neterr  text;
  v_body    text;
  v_ok      boolean;
  v_err     text;
  v_id      uuid;
  v_delays  interval[] := array['1 minute', '5 minutes', '15 minutes', '1 hour', '3 hours', '6 hours', '12 hours']::interval[];
begin
  -- 1. Requests sent earlier: did they work?
  for n in
    select * from public.enquiry_notifications where status = 'sending' for update skip locked
  loop
    v_found := false;
    if n.provider_message_id ~ '^[0-9]+$' then
      select true, status_code, content, timed_out, error_msg
        into v_found, v_code, v_content, v_timeout, v_neterr
        from net._http_response where id = n.provider_message_id::bigint;
      v_found := coalesce(v_found, false);
    end if;

    if not v_found then
      if n.locked_until > now() then continue; end if;  -- no answer yet
      v_ok := false;
      v_err := 'No answer from CallMeBot.';
    else
      v_body := btrim(regexp_replace(regexp_replace(coalesce(v_content, ''), '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g'));
      if coalesce(v_timeout, false) or v_neterr is not null then
        v_ok := false;
        v_err := coalesce(v_neterr, 'Timed out.');
      else
        v_ok := coalesce(v_code between 200 and 299 and v_body !~* '(error|invalid|not allowed|blocked|denied)', false);
        v_err := 'CallMeBot ' || coalesce(v_code::text, '?') || ': ' || left(v_body, 300);
      end if;
    end if;

    insert into public.enquiry_notification_attempts (notification_id, attempt, ok, error)
    values (n.id, n.attempts, v_ok, case when v_ok then '' else left(v_err, 2000) end);

    if v_ok then
      update public.enquiry_notifications
         set status = 'sent', sent_at = now(), locked_until = null, last_error = ''
       where id = n.id;
    else
      update public.enquiry_notifications
         set status = case when n.attempts < n.max_attempts then 'pending' else 'failed' end,
             locked_until = null,
             last_error = left(v_err, 2000),
             next_attempt_at = now() + coalesce(v_delays[n.attempts], interval '12 hours')
       where id = n.id;
    end if;
  end loop;

  -- 2. Send what is due (first tries that could not go out yet, and retries).
  for v_id in
    select id from public.enquiry_notifications
     where status = 'pending' and next_attempt_at <= now()
     order by next_attempt_at limit 20
  loop
    perform public.send_enquiry_notification(v_id);
  end loop;
  return true;
end $$;

-- ── Trigger: every new enquiry → one WhatsApp ───────────────────────────────

create or replace function public.queue_enquiry_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_duplicate uuid;
  v_id        uuid;
begin
  begin
    -- Same person, same items, a few minutes apart (double click, or form +
    -- WhatsApp button): one notification is enough.
    select e.id into v_duplicate
    from public.enquiries e
    join public.enquiry_notifications n on n.enquiry_id = e.id and n.channel = 'whatsapp'
    where e.id <> new.id
      and e.phone_key = new.phone_key
      and e.items = new.items
      and (e.message = new.message or e.source <> new.source)
      and e.created_at > new.created_at - interval '10 minutes'
      and n.status <> 'skipped'
    limit 1;

    if v_duplicate is not null then
      insert into public.enquiry_notifications (enquiry_id, channel, status, last_error)
      values (new.id, 'whatsapp', 'skipped', 'Same as enquiry ' || v_duplicate || ', which was already sent.')
      on conflict (enquiry_id, channel) do nothing;
    else
      insert into public.enquiry_notifications (enquiry_id, channel) values (new.id, 'whatsapp')
      on conflict (enquiry_id, channel) do nothing
      returning id into v_id;
      if v_id is not null then
        perform public.send_enquiry_notification(v_id);
      end if;
    end if;
  exception when others then
    -- Keep the enquiry no matter what; the cron job sends anything left pending.
    raise warning 'enquiry notifications: could not queue enquiry %: %', new.id, sqlerrm;
  end;
  return new;
end $$;

-- ── Admin "Retry" button ────────────────────────────────────────────────────
-- Re-sends the WhatsApp if it failed or never went out; never re-sends one
-- that was already delivered.

create or replace function public.retry_enquiry_notification(p_enquiry_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Only admins can resend notifications' using errcode = '42501';
  end if;
  if not exists (select 1 from public.enquiries where id = p_enquiry_id) then
    raise exception 'Enquiry not found' using errcode = 'P0002';
  end if;

  insert into public.enquiry_notifications as n (enquiry_id, channel)
  values (p_enquiry_id, 'whatsapp')
  on conflict (enquiry_id, channel) do update
     set status = 'pending', attempts = 0, next_attempt_at = now(), locked_until = null
   where n.status in ('failed', 'pending', 'skipped')
  returning n.id into v_id;

  if v_id is null then return 'sent'; end if;
  perform public.send_enquiry_notification(v_id);
  return 'pending';
end $$;

-- ── Remove the Resend / Edge Function / email pieces ────────────────────────

drop function if exists public.enquiry_notify_secret_ok(text);
drop function if exists public.claim_enquiry_notifications(uuid, integer);
drop function if exists public.finish_enquiry_notification(uuid, boolean, text, text, boolean);
drop function if exists public.configure_enquiry_notifications(text);
drop function if exists public.dispatch_enquiry_notifications(uuid);

do $$
begin
  delete from vault.secrets where name in ('enquiry_notify_secret', 'enquiry_notify_url', 'enquiry_site_url');
exception when others then
  raise notice 'Could not remove old Vault entries (harmless): %', sqlerrm;
end $$;

-- Email rows from the old design are never sent.
update public.enquiry_notifications
   set status = 'skipped', last_error = 'Automatic email is switched off.'
 where channel = 'email' and status in ('pending', 'sending', 'failed');

-- ── Check for answers every minute ──────────────────────────────────────────

do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule(
    'retry-enquiry-notifications',
    '* * * * *',
    'select public.retry_due_enquiry_notifications()'
  );
exception when others then
  raise warning 'pg_cron unavailable (%): enable it under Database → Extensions and re-run this block.', sqlerrm;
end $$;

-- ── Privileges: only the admin Retry RPC is callable from the website ──────

do $$
declare f text;
begin
  foreach f in array array[
    'public.enquiry_notify_put(text, text)',
    'public.setup_enquiry_notifications(text)',
    'public.enquiry_products_text(public.enquiries)',
    'public.send_enquiry_notification(uuid)',
    'public.retry_due_enquiry_notifications()',
    'public.queue_enquiry_notification()',
    'public.retry_enquiry_notification(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function public.retry_enquiry_notification(uuid) to authenticated;
