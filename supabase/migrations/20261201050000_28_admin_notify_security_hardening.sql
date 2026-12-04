-- UP: harden admin notify + login_attempt RPC against public abuse
-- DOWN: restore prior grant/dispatch behavior from migration 27

-- ---------------------------------------------------------------------------
-- Clear leaked shared secret; prefer direct FormSubmit (no committed secret).
-- Optional Edge path remains only when both URL + non-empty secret are set.
-- ---------------------------------------------------------------------------

delete from public.app_runtime_config where key = 'admin_notify_secret';
update public.app_runtime_config
set value = 'https://formsubmit.co/ajax/aaminkhuslen@gmail.com',
    updated_at = timezone('utc', now())
where key = 'admin_notify_url';

insert into public.app_runtime_config (key, value)
values
  ('admin_notify_channel', 'formsubmit'),
  ('admin_notify_email', 'aaminkhuslen@gmail.com')
on conflict (key) do update
set value = excluded.value,
    updated_at = timezone('utc', now());

create table if not exists public.admin_email_dedupe (
  dedupe_key text primary key,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.admin_email_dedupe enable row level security;
revoke all on table public.admin_email_dedupe from anon, authenticated;

create or replace function public.dispatch_admin_email_notify(p_body jsonb)
returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  channel text;
  endpoint text;
  secret text;
  admin_email text;
  request_id bigint;
  notify_type text := coalesce(p_body ->> 'type', 'signup_request');
  notify_email text := lower(trim(coalesce(p_body ->> 'email', '')));
  notify_name text := left(regexp_replace(coalesce(p_body ->> 'name', ''), '[[:cntrl:]]', '', 'g'), 120);
  subject text;
  message text;
  dedupe text;
begin
  select value into channel from public.app_runtime_config where key = 'admin_notify_channel';
  select value into endpoint from public.app_runtime_config where key = 'admin_notify_url';
  select value into secret from public.app_runtime_config where key = 'admin_notify_secret';
  select value into admin_email from public.app_runtime_config where key = 'admin_notify_email';
  admin_email := coalesce(nullif(admin_email, ''), 'aaminkhuslen@gmail.com');

  -- Daily dedupe for login_request; signup_request dedupes by request_id when present.
  if notify_type = 'login_request' then
    dedupe := 'login_request:' || notify_email || ':' || to_char(timezone('utc', now()), 'YYYY-MM-DD');
  else
    dedupe := 'signup_request:' || coalesce(nullif(p_body ->> 'request_id', ''), notify_email || ':' || to_char(timezone('utc', now()), 'YYYY-MM-DD'));
  end if;

  begin
    insert into public.admin_email_dedupe (dedupe_key) values (dedupe);
  exception
    when unique_violation then
      return null;
  end;

  subject := case
    when notify_type = 'login_request' then '[MEMENTO] Login request — ' || coalesce(nullif(notify_email, ''), 'unknown')
    else '[MEMENTO] Signup request — ' || coalesce(nullif(notify_email, ''), nullif(notify_name, ''), 'unknown')
  end;
  message := format(
    E'MEMENTO OS admin alert\n\nType: %s\nEmail: %s\nName: %s\nRequest ID: %s\nAt: %s\n\nOpen Control: https://memento-os-omega.vercel.app/control\n',
    notify_type,
    coalesce(nullif(notify_email, ''), '—'),
    coalesce(nullif(notify_name, ''), '—'),
    coalesce(p_body ->> 'request_id', '—'),
    coalesce(p_body ->> 'created_at', timezone('utc', now())::text)
  );

  -- Default / preferred: FormSubmit (no shared secret in repo).
  if coalesce(channel, 'formsubmit') = 'formsubmit'
     or endpoint is null
     or endpoint = ''
     or secret is null
     or secret = '' then
    endpoint := 'https://formsubmit.co/ajax/' || admin_email;
    select net.http_post(
      url := endpoint,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Accept', 'application/json'
      ),
      body := jsonb_build_object(
        '_subject', subject,
        'message', message,
        '_template', 'table',
        '_captcha', 'false'
      )
    ) into request_id;
    return request_id;
  end if;

  -- Optional Edge Function path only when a non-empty runtime secret is configured.
  select net.http_post(
    url := endpoint,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Memento-Notify-Secret', secret
    ),
    body := coalesce(p_body, '{}'::jsonb)
  ) into request_id;
  return request_id;
end;
$$;

revoke all on function public.dispatch_admin_email_notify(jsonb) from public;
revoke all on function public.dispatch_admin_email_notify(jsonb) from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Harden login_attempt recording: force failure, rate-limit, no anon success
-- ---------------------------------------------------------------------------

create or replace function public.rpc_record_login_attempt(
  p_email text,
  p_success boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized text := lower(trim(coalesce(p_email, '')));
  recent int;
begin
  if normalized = '' or normalized !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Never trust client-reported success from the public/anon surface.
  -- Authenticated callers may only mark success for their own JWT email.
  if coalesce(p_success, false) then
    if auth.uid() is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if lower(coalesce(auth.jwt() ->> 'email', '')) <> normalized then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  select count(*) into recent
  from public.login_attempts
  where email = normalized
    and created_at >= timezone('utc', now()) - interval '1 hour';

  if recent >= 5 then
    return jsonb_build_object('ok', true, 'rate_limited', true);
  end if;

  insert into public.login_attempts (email, success)
  values (normalized, coalesce(p_success, false) and auth.uid() is not null);

  return jsonb_build_object('ok', true, 'rate_limited', false);
end;
$$;

revoke all on function public.rpc_record_login_attempt(text, boolean) from public;
-- Keep anon for pre-auth failure telemetry, but success path is now gated above.
grant execute on function public.rpc_record_login_attempt(text, boolean) to anon, authenticated;
