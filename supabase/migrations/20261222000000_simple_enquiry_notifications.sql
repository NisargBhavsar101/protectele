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
