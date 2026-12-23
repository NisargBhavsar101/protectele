-- NOTE: superseded by 20261222000000_simple_enquiry_notifications.sql, which
-- keeps these tables but replaces Resend/the Edge Function with WhatsApp
-- notifications (CallMeBot) sent straight from the database.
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
