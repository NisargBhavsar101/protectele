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
