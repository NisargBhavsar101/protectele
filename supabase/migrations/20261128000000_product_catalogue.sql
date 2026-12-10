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
