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
