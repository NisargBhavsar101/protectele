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
