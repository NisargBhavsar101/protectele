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
