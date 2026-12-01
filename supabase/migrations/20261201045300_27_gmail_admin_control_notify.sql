-- UP: Gmail super-admin control RPCs + signup/login request inbox + email webhook hooks
-- DOWN: drop new functions/triggers; leave membership data as-is

create extension if not exists pg_net with schema extensions;

create table if not exists public.app_runtime_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.app_runtime_config enable row level security;

revoke all on table public.app_runtime_config from anon, authenticated;

create or replace function public.dispatch_admin_email_notify(p_body jsonb)
returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  endpoint text;
  secret text;
  request_id bigint;
begin
  select value into endpoint from public.app_runtime_config where key = 'admin_notify_url';
  select value into secret from public.app_runtime_config where key = 'admin_notify_secret';
  if endpoint is null or endpoint = '' or secret is null or secret = '' then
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
end;
$$;

revoke all on function public.dispatch_admin_email_notify(jsonb) from public;
revoke all on function public.dispatch_admin_email_notify(jsonb) from anon, authenticated;

-- ---------------------------------------------------------------------------
-- In-app inbox for every active Super Admin when signup/login requests arrive
-- ---------------------------------------------------------------------------

create or replace function public.notify_super_admins(
  p_kind text,
  p_message text,
  p_url text default '/control',
  p_dedup_key text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select m.user_id, p_kind, p_message, coalesce(nullif(p_url, ''), '/control'), p_dedup_key
  from public.memberships m
  where m.role = 'super_admin'
    and m.status = 'active'
  on conflict do nothing;
exception
  when unique_violation then
    null;
end;
$$;

create or replace function public.trg_registration_request_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requester text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    select coalesce(nullif(trim(both from p.first_name || ' ' || p.last_name), ''), p.email)
      into requester
    from public.profiles p
    where p.id = new.user_id;

    perform public.notify_super_admins(
      'registration_request',
      format('New signup request: %s', coalesce(requester, new.user_id::text)),
      '/control',
      'registration:' || new.id::text
    );

    begin
      perform public.dispatch_admin_email_notify(jsonb_build_object(
        'type', 'signup_request',
        'request_id', new.id,
        'user_id', new.user_id,
        'email', (select email from public.profiles where id = new.user_id),
        'name', requester,
        'created_at', new.created_at
      ));
    exception
      when others then
        -- Missing settings / net extension / network must never block signup.
        null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_registration_request_notify on public.registration_requests;
create trigger trg_registration_request_notify
  after insert on public.registration_requests
  for each row execute function public.trg_registration_request_notify();

create or replace function public.trg_login_attempt_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and new.success is false then
    -- Only escalate when the email has a pending signup (access request), not every bad password.
    if exists (
      select 1
      from public.profiles p
      join public.registration_requests rr on rr.user_id = p.id
      where lower(p.email) = lower(new.email)
        and rr.status = 'pending'
    ) then
      perform public.notify_super_admins(
        'login_request',
        format('Pending user tried to sign in: %s', new.email),
        '/control',
        'login_request:' || lower(new.email) || ':' || date_trunc('hour', timezone('utc', now()))::text
      );

      begin
        perform public.dispatch_admin_email_notify(jsonb_build_object(
          'type', 'login_request',
          'email', new.email,
          'created_at', new.created_at
        ));
      exception
        when others then
          null;
      end;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_login_attempt_notify on public.login_attempts;
create trigger trg_login_attempt_notify
  after insert on public.login_attempts
  for each row execute function public.trg_login_attempt_notify();

-- ---------------------------------------------------------------------------
-- Record gated login attempts from the SPA (pending / rejected / suspended)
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
begin
  if normalized = '' or normalized !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.login_attempts (email, success)
  values (normalized, coalesce(p_success, false));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.rpc_record_login_attempt(text, boolean) from public;
revoke all on function public.rpc_record_login_attempt(text, boolean) from anon;
grant execute on function public.rpc_record_login_attempt(text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Super Admin control plane RPCs
-- ---------------------------------------------------------------------------

create or replace function public.rpc_admin_control_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
begin
  -- Null-safe + MFA: pending/rejected JWTs must not pass; require aal2 for super_admin.
  perform public.require_privileged_mfa();
  if coalesce(public.current_role(), '') is distinct from 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'organization', (
      select jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'email', o.email,
        'phone', o.phone,
        'timezone', o.timezone,
        'currency', o.currency
      )
      from public.organizations o
      where o.id = org
    ),
    'pending_registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rr.id,
        'status', rr.status,
        'created_at', rr.created_at,
        'user_id', rr.user_id,
        'email', p.email,
        'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'phone', p.phone
      ) order by rr.created_at desc)
      from public.registration_requests rr
      join public.profiles p on p.id = rr.user_id
      where rr.organization_id = org and rr.status = 'pending'
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'membership_id', m.id,
        'user_id', m.user_id,
        'email', p.email,
        'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'role', m.role,
        'status', m.status,
        'created_at', m.created_at
      ) order by p.email)
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.organization_id = org
    ), '[]'::jsonb),
    'recent_login_attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', la.id,
        'email', la.email,
        'success', la.success,
        'created_at', la.created_at
      ) order by la.created_at desc)
      from (
        select id, email, success, created_at
        from public.login_attempts
        order by created_at desc
        limit 40
      ) la
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.rpc_admin_set_membership(
  p_user_id uuid,
  p_role text,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  target public.memberships%rowtype;
begin
  perform public.require_privileged_mfa();
  if coalesce(public.current_role(), '') is distinct from 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role not in ('super_admin', 'ceo', 'manager', 'employee', 'client') then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_status not in ('active', 'suspended', 'deactivated') then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() and (p_role <> 'super_admin' or p_status <> 'active') then
    raise exception 'cannot_demote_self' using errcode = 'P0001';
  end if;

  select * into target
  from public.memberships
  where user_id = p_user_id and organization_id = org
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  -- Keep at least one active super_admin.
  if target.role = 'super_admin' and target.status = 'active'
     and (p_role <> 'super_admin' or p_status <> 'active') then
    if (
      select count(*) from public.memberships
      where organization_id = org and role = 'super_admin' and status = 'active'
    ) <= 1 then
      raise exception 'last_super_admin' using errcode = 'P0001';
    end if;
  end if;

  update public.memberships
  set role = p_role::public.org_role,
      status = p_status::public.membership_status
  where id = target.id;

  return jsonb_build_object(
    'user_id', p_user_id,
    'role', p_role,
    'status', p_status
  );
end;
$$;

revoke all on function public.notify_super_admins(text, text, text, text) from public;
revoke all on function public.notify_super_admins(text, text, text, text) from anon, authenticated;

revoke all on function public.rpc_admin_control_board() from public;
revoke all on function public.rpc_admin_control_board() from anon;
grant execute on function public.rpc_admin_control_board() to authenticated;

revoke all on function public.rpc_admin_set_membership(uuid, text, text) from public;
revoke all on function public.rpc_admin_set_membership(uuid, text, text) from anon;
grant execute on function public.rpc_admin_set_membership(uuid, text, text) to authenticated;

-- Unique dedupe for inbox spam control (optional; ignore if already present)
do $$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'notifications_dedup_key_uidx'
  ) then
    create unique index notifications_dedup_key_uidx
      on public.notifications (recipient_id, dedup_key)
      where dedup_key is not null and dedup_key <> '';
  end if;
end $$;
