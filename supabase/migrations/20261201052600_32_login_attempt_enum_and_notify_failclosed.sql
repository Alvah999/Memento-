-- UP: close login-attempt enumeration + remove committed FormSubmit capability
-- DOWN: restore rpc_record_login_attempt from 29 and FormSubmit fallback from 28

-- ---------------------------------------------------------------------------
-- Probe table so unknown emails share the same rate-limit path as known ones.
-- ---------------------------------------------------------------------------

create table if not exists public.login_attempt_probes (
  email text primary key,
  attempt_count int not null default 0,
  window_started_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.login_attempt_probes enable row level security;
revoke all on table public.login_attempt_probes from anon, authenticated;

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
  recent_global int;
  probe public.login_attempt_probes%rowtype;
  known boolean;
begin
  if normalized = '' or normalized !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Never trust client-reported success from the public/anon surface.
  if coalesce(p_success, false) then
    if auth.uid() is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if lower(coalesce(auth.jwt() ->> 'email', '')) <> normalized then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Global cap first (covers unknown + known; no existence leak).
  select count(*) into recent_global
  from public.login_attempt_probes
  where updated_at >= timezone('utc', now()) - interval '1 hour';

  if recent_global >= 60 then
    return jsonb_build_object('ok', true);
  end if;

  insert into public.login_attempt_probes as lap (email, attempt_count, window_started_at, updated_at)
  values (normalized, 1, timezone('utc', now()), timezone('utc', now()))
  on conflict (email) do update
  set
    attempt_count = case
      when lap.window_started_at < timezone('utc', now()) - interval '1 hour' then 1
      else lap.attempt_count + 1
    end,
    window_started_at = case
      when lap.window_started_at < timezone('utc', now()) - interval '1 hour' then timezone('utc', now())
      else lap.window_started_at
    end,
    updated_at = timezone('utc', now())
  returning * into probe;

  if probe.attempt_count > 5 then
    return jsonb_build_object('ok', true);
  end if;

  select exists (
    select 1 from public.profiles p where lower(p.email) = normalized
  ) into known;

  -- Unknown emails: same response, no login_attempts insert.
  if not known then
    return jsonb_build_object('ok', true);
  end if;

  insert into public.login_attempts (email, success)
  values (normalized, coalesce(p_success, false) and auth.uid() is not null);

  -- Identical response shape for known / unknown / rate-limited.
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.rpc_record_login_attempt(text, boolean) from public;
grant execute on function public.rpc_record_login_attempt(text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin notify: fail closed unless runtime endpoint is explicitly configured.
-- Do not reconstruct FormSubmit URLs from email (that capability must not live
-- in source). Prefer Edge + secret; optional formsubmit only via opaque URL.
-- ---------------------------------------------------------------------------

-- Clear previously committed FormSubmit capability from runtime config.
update public.app_runtime_config
set value = '',
    updated_at = timezone('utc', now())
where key = 'admin_notify_url'
  and value ilike '%formsubmit.co%';

update public.app_runtime_config
set value = 'disabled',
    updated_at = timezone('utc', now())
where key = 'admin_notify_channel';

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

  endpoint := nullif(trim(coalesce(endpoint, '')), '');
  secret := nullif(trim(coalesce(secret, '')), '');
  channel := lower(nullif(trim(coalesce(channel, '')), ''));

  -- Fail closed when notifications are disabled or no endpoint is configured.
  if channel is null or channel = 'disabled' or endpoint is null then
    return null;
  end if;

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
    E'MEMENTO OS admin alert\n\nType: %s\nEmail: %s\nName: %s\nRequest ID: %s\nAt: %s\n\nOpen Control: https://mementosadmin.vercel.app/control\n',
    notify_type,
    coalesce(nullif(notify_email, ''), '—'),
    coalesce(nullif(notify_name, ''), '—'),
    coalesce(p_body ->> 'request_id', '—'),
    coalesce(p_body ->> 'created_at', timezone('utc', now())::text)
  );

  -- Edge path: requires non-empty shared secret (never committed).
  if channel = 'edge' then
    if secret is null then
      return null;
    end if;
    select net.http_post(
      url := endpoint,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Memento-Notify-Secret', secret
      ),
      body := coalesce(p_body, '{}'::jsonb)
    ) into request_id;
    return request_id;
  end if;

  -- Opaque webhook channel (e.g. FormSubmit) only when URL was set outside source.
  if channel in ('webhook', 'formsubmit') then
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

  return null;
end;
$$;

revoke all on function public.dispatch_admin_email_notify(jsonb) from public;
revoke all on function public.dispatch_admin_email_notify(jsonb) from anon, authenticated;
