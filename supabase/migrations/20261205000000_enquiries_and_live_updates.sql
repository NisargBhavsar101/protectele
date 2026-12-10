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
