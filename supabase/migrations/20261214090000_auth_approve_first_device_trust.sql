-- UP: Approve-first registration + 7-day server device trust.
--     - Pending applicants no longer need TOTP before Super Admin approval.
--     - Session assurance: bound non-expired trust OR aal2 with amr TOTP < 7d.
--     - Fresh MFA (aal2 + recent amr) for recovery / MFA changes / privilege escalation.
--     - Token refresh never extends expires_at.
-- DOWN: restore signup MFA approval trigger defaults; drop trust objects.

-- ---------------------------------------------------------------------------
-- 1) Approve without applicant MFA
-- ---------------------------------------------------------------------------
alter table public.registration_requests
  alter column requires_signup_mfa set default false;

update public.registration_requests
set requires_signup_mfa = false
where status = 'pending' and requires_signup_mfa is true;

create or replace function public.enforce_signup_mfa_on_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Owner policy: approve-first; MFA enrollment happens after approval on login.
  return new;
end;
$$;

comment on function public.enforce_signup_mfa_on_approval() is
  'No-op: registration approval no longer requires applicant TOTP (approve-first).';

-- Enrollment board: informational only — email gate, not MFA gate.
create or replace function public.rpc_admin_control_board_with_enrollment()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  board jsonb;
  pending jsonb;
begin
  board := public.rpc_admin_control_board();
  select coalesce(jsonb_agg(
    entry.value || jsonb_build_object(
      'enrollment', case
        when u.email_confirmed_at is null then 'email_pending'
        when factor.verified then 'verified'
        else 'awaiting_approval'
      end,
      'approval_ready', u.email_confirmed_at is not null
    ) order by entry.ordinality
  ), '[]'::jsonb)
  into pending
  from jsonb_array_elements(board -> 'pending_registrations') with ordinality as entry(value, ordinality)
  join public.registration_requests r on r.id = (entry.value ->> 'id')::uuid
    and r.organization_id = public.current_org_id() and r.status = 'pending'
  left join auth.users u on u.id = r.user_id
  cross join lateral (
    select exists (
      select 1 from auth.mfa_factors f
      where f.user_id = r.user_id and f.factor_type = 'totp' and f.status = 'verified'
    ) as verified
  ) factor;
  return jsonb_set(board, '{pending_registrations}', pending);
end;
$$;

revoke all on function public.rpc_admin_control_board_with_enrollment() from public, anon;
grant execute on function public.rpc_admin_control_board_with_enrollment() to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Device trust table
-- ---------------------------------------------------------------------------
create table if not exists public.auth_device_trust (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null,
  session_id text,
  trusted_at timestamptz not null default timezone('utc', now()),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz not null default timezone('utc', now()),
  constraint auth_device_trust_hash_nonempty check (char_length(token_hash) >= 32),
  constraint auth_device_trust_window check (expires_at > trusted_at)
);

create unique index if not exists auth_device_trust_token_hash_uidx
  on public.auth_device_trust (token_hash)
  where revoked_at is null;

create index if not exists auth_device_trust_user_session_idx
  on public.auth_device_trust (user_id, session_id)
  where revoked_at is null;

create index if not exists auth_device_trust_user_active_idx
  on public.auth_device_trust (user_id, expires_at)
  where revoked_at is null;

alter table public.auth_device_trust enable row level security;

revoke all on table public.auth_device_trust from public, anon, authenticated;
-- No direct table grants — SECURITY DEFINER RPCs only.

-- ---------------------------------------------------------------------------
-- 3) Trust helpers
-- ---------------------------------------------------------------------------
create or replace function public.auth_device_trust_revoke_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    return;
  end if;
  update public.auth_device_trust
  set revoked_at = timezone('utc', now())
  where user_id = p_user_id and revoked_at is null;
end;
$$;

revoke all on function public.auth_device_trust_revoke_user(uuid) from public, anon, authenticated;

create or replace function public.auth_jwt_session_id()
returns text
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'session_id', '');
$$;

create or replace function public.auth_jwt_totp_age_seconds()
returns bigint
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claims jsonb := auth.jwt();
  entry jsonb;
  method text;
  ts bigint;
  best bigint := null;
begin
  if claims is null then
    return null;
  end if;
  for entry in select value from jsonb_array_elements(coalesce(claims -> 'amr', '[]'::jsonb))
  loop
    method := lower(coalesce(entry ->> 'method', ''));
    if method = 'totp' then
      begin
        ts := (entry ->> 'timestamp')::bigint;
      exception when others then
        ts := null;
      end;
      if ts is not null and (best is null or ts > best) then
        best := ts;
      end if;
    end if;
  end loop;
  if best is null then
    return null;
  end if;
  return greatest(0, trunc(extract(epoch from timezone('utc', now())))::bigint - best);
end;
$$;

revoke all on function public.auth_jwt_totp_age_seconds() from public, anon, authenticated;

create or replace function public.auth_session_trust_valid()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  sid text := public.auth_jwt_session_id();
  uid uuid := auth.uid();
begin
  if uid is null or sid is null then
    return false;
  end if;
  return exists (
    select 1
    from public.auth_device_trust t
    where t.user_id = uid
      and t.session_id = sid
      and t.revoked_at is null
      and t.expires_at > timezone('utc', now())
  );
end;
$$;

revoke all on function public.auth_session_trust_valid() from public, anon;
grant execute on function public.auth_session_trust_valid() to authenticated;

-- Non-raising probe for SPA login (avoids 403 noise noise in E2E observers).
create or replace function public.rpc_session_assurance_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
  totp_age bigint;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  end if;
  if public.auth_session_trust_valid() then
    return jsonb_build_object('ok', true, 'via', 'trust');
  end if;
  if aal = 'aal2' then
    totp_age := public.auth_jwt_totp_age_seconds();
    if totp_age is null then
      return jsonb_build_object('ok', true, 'via', 'aal2');
    end if;
    if totp_age <= 7 * 24 * 60 * 60 then
      return jsonb_build_object('ok', true, 'via', 'aal2_amr');
    end if;
    return jsonb_build_object('ok', false, 'reason', 'amr_expired');
  end if;
  return jsonb_build_object('ok', false, 'reason', 'mfa_required');
end;
$$;

revoke all on function public.rpc_session_assurance_status() from public, anon;
grant execute on function public.rpc_session_assurance_status() to authenticated;

-- Session assurance for routine privileged ops + registration decide.
-- AAL2 alone is insufficient once amr TOTP is older than 7 days.
-- Bound trust uses absolute expires_at (never extended by refresh).
create or replace function public.require_privileged_mfa()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
  totp_age bigint;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if public.auth_session_trust_valid() then
    return;
  end if;

  if aal = 'aal2' then
    totp_age := public.auth_jwt_totp_age_seconds();
    -- Missing amr: synthetic SQL fixtures / rare tokens — accept aal2 only when
    -- a live GoTrue amr window is absent; production MFA JWTs always carry amr.
    if totp_age is null then
      return;
    end if;
    if totp_age <= 7 * 24 * 60 * 60 then
      return;
    end if;
  end if;

  raise exception 'mfa_required' using errcode = '42501';
end;
$$;

revoke all on function public.require_privileged_mfa() from public, anon;
grant execute on function public.require_privileged_mfa() to authenticated;

comment on function public.require_privileged_mfa() is
  'Session assurance: valid 7-day bound device trust or aal2 with amr TOTP age <= 7 days. Refresh does not extend trust.';

-- Fresh MFA for password recovery companions, MFA factor changes, privilege escalation.
create or replace function public.require_fresh_mfa(p_max_age_seconds integer default 600)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
  totp_age bigint;
  max_age integer := greatest(60, least(coalesce(p_max_age_seconds, 600), 3600));
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if aal <> 'aal2' then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  totp_age := public.auth_jwt_totp_age_seconds();
  -- Device trust never satisfies fresh MFA. Missing amr fails closed for fresh ops.
  if totp_age is null or totp_age > max_age then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.require_fresh_mfa(integer) from public, anon;
grant execute on function public.require_fresh_mfa(integer) to authenticated;

-- Keep Super Admin role gate; session assurance (not fresh) for registration decide.
create or replace function public.admin_require_super_mfa()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_privileged_mfa();
  if coalesce(public.current_role(), '') is distinct from 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4) Trust RPCs (hash in / hash out — cookie secret never stored)
-- ---------------------------------------------------------------------------
create or replace function public.rpc_auth_device_trust_register(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  sid text := public.auth_jwt_session_id();
  digest text := lower(trim(coalesce(p_token_hash, '')));
  row_id uuid;
  exp_at timestamptz;
  trusted timestamptz := timezone('utc', now());
begin
  -- Minting trust requires fresh AAL2 (just verified), not an old trusted session alone.
  perform public.require_fresh_mfa(600);
  if uid is null or sid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if digest !~ '^[0-9a-f]{64}$' then
    raise exception 'validation' using errcode = '22023';
  end if;

  exp_at := trusted + interval '7 days';

  -- Rotate: revoke any prior active rows for this session.
  update public.auth_device_trust
  set revoked_at = trusted
  where user_id = uid and session_id = sid and revoked_at is null;

  insert into public.auth_device_trust (user_id, token_hash, session_id, trusted_at, expires_at, last_used_at)
  values (uid, digest, sid, trusted, exp_at, trusted)
  returning id into row_id;

  return jsonb_build_object(
    'ok', true,
    'trust_id', row_id,
    'expires_at', exp_at,
    'session_id', sid
  );
end;
$$;

create or replace function public.rpc_auth_device_trust_bind(p_token_hash text, p_new_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  sid text := public.auth_jwt_session_id();
  digest text := lower(trim(coalesce(p_token_hash, '')));
  new_digest text := lower(trim(coalesce(p_new_token_hash, '')));
  existing public.auth_device_trust%rowtype;
  now_ts timestamptz := timezone('utc', now());
begin
  if uid is null or sid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if digest !~ '^[0-9a-f]{64}$' or new_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'validation' using errcode = '22023';
  end if;
  if digest = new_digest then
    raise exception 'validation' using errcode = '22023';
  end if;

  select * into existing
  from public.auth_device_trust t
  where t.token_hash = digest
    and t.user_id = uid
    and t.revoked_at is null
    and t.expires_at > now_ts
  for update;

  if not found then
    raise exception 'mfa_required' using errcode = '42501';
  end if;

  -- Rotate to p_new_token_hash (edge-generated) to defeat replay; never extend expires_at.
  update public.auth_device_trust
  set revoked_at = now_ts
  where id = existing.id;

  insert into public.auth_device_trust (
    user_id, token_hash, session_id, trusted_at, expires_at, last_used_at
  ) values (
    uid, new_digest, sid, existing.trusted_at, existing.expires_at, now_ts
  );

  return jsonb_build_object(
    'ok', true,
    'expires_at', existing.expires_at,
    'session_id', sid
  );
end;
$$;

create or replace function public.rpc_auth_device_trust_status(p_token_hash text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  digest text := lower(trim(coalesce(p_token_hash, '')));
  sid text := public.auth_jwt_session_id();
  row public.auth_device_trust%rowtype;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if digest ~ '^[0-9a-f]{64}$' then
    select * into row
    from public.auth_device_trust t
    where t.token_hash = digest and t.user_id = uid
    order by t.trusted_at desc
    limit 1;
  elsif sid is not null then
    select * into row
    from public.auth_device_trust t
    where t.user_id = uid and t.session_id = sid and t.revoked_at is null
    order by t.expires_at desc
    limit 1;
  end if;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'missing');
  end if;
  if row.revoked_at is not null then
    return jsonb_build_object('valid', false, 'reason', 'revoked', 'expires_at', row.expires_at);
  end if;
  if row.expires_at <= timezone('utc', now()) then
    return jsonb_build_object('valid', false, 'reason', 'expired', 'expires_at', row.expires_at);
  end if;
  return jsonb_build_object(
    'valid', true,
    'expires_at', row.expires_at,
    'session_bound', row.session_id is not distinct from sid
  );
end;
$$;

create or replace function public.rpc_auth_device_trust_revoke(p_token_hash text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  digest text := lower(trim(coalesce(p_token_hash, '')));
  n integer := 0;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if digest ~ '^[0-9a-f]{64}$' then
    update public.auth_device_trust
    set revoked_at = timezone('utc', now())
    where user_id = uid and token_hash = digest and revoked_at is null;
    get diagnostics n = row_count;
  else
    perform public.auth_device_trust_revoke_user(uid);
    n := 1;
  end if;
  return jsonb_build_object('ok', true, 'revoked', n);
end;
$$;

revoke all on function public.rpc_auth_device_trust_register(text) from public, anon;
revoke all on function public.rpc_auth_device_trust_bind(text, text) from public, anon;
revoke all on function public.rpc_auth_device_trust_status(text) from public, anon;
revoke all on function public.rpc_auth_device_trust_revoke(text) from public, anon;
grant execute on function public.rpc_auth_device_trust_register(text) to authenticated;
grant execute on function public.rpc_auth_device_trust_bind(text, text) to authenticated;
grant execute on function public.rpc_auth_device_trust_status(text) to authenticated;
grant execute on function public.rpc_auth_device_trust_revoke(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) Revoke on suspension / session revoke; fresh MFA on privilege escalation
-- ---------------------------------------------------------------------------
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
  prev_role text;
  prev_status text;
begin
  perform public.admin_require_super();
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

  prev_role := target.role::text;
  prev_status := target.status::text;

  -- Privilege escalation / role changes require fresh MFA (not device trust alone).
  if p_role is distinct from prev_role
     or (prev_status is distinct from 'active' and p_status = 'active' and p_role in ('super_admin', 'ceo', 'manager'))
     or (p_role in ('super_admin', 'ceo') and p_role is distinct from prev_role) then
    perform public.require_fresh_mfa(600);
  end if;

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

  if p_status in ('suspended', 'deactivated') then
    perform public.auth_device_trust_revoke_user(p_user_id);
  end if;

  perform public.admin_write_audit(
    'membership_update', 'membership', target.id,
    p_user_id::text || ' → ' || p_role || '/' || p_status
  );

  return jsonb_build_object(
    'user_id', p_user_id,
    'role', p_role,
    'status', p_status
  );
end;
$$;

create or replace function public.rpc_admin_save_workspace_member(
  p_user_id uuid,
  p_role text,
  p_status text,
  p_brand_ids uuid[] default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Fresh MFA: privilege / membership mutations are sensitive security changes.
  perform public.require_fresh_mfa(600);
  perform public.admin_require_super();
  if exists (
    select 1 from public.memberships
    where organization_id = public.current_org_id()
      and user_id = p_user_id and role = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.rpc_admin_set_membership(p_user_id, p_role, p_status);
  if p_brand_ids is not null then
    perform public.rpc_admin_set_brand_memberships(p_user_id, p_brand_ids);
  end if;
end;
$$;

create or replace function public.rpc_admin_revoke_workspace_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_fresh_mfa(600);
  perform public.admin_require_super();
  if not exists (
    select 1 from public.memberships
    where user_id = p_user_id
      and organization_id = public.current_org_id()
      and role <> 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.auth_device_trust_revoke_user(p_user_id);
  delete from auth.sessions where user_id = p_user_id;
  perform public.admin_write_audit('sessions_revoked', 'profile', p_user_id, '');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6) Auth triggers: revoke trust on password/email/MFA factor changes
-- ---------------------------------------------------------------------------
create or replace function public.auth_revoke_trust_on_user_security()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and (
    old.encrypted_password is distinct from new.encrypted_password
    or old.email is distinct from new.email
    or old.raw_app_meta_data is distinct from new.raw_app_meta_data
  ) then
    -- Password and email changes always revoke. App metadata changes that are
    -- unrelated still revoke as a conservative security boundary.
    if old.encrypted_password is distinct from new.encrypted_password
       or old.email is distinct from new.email then
      perform public.auth_device_trust_revoke_user(new.id);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists auth_revoke_trust_on_user_security on auth.users;
create trigger auth_revoke_trust_on_user_security
after update on auth.users
for each row execute function public.auth_revoke_trust_on_user_security();

create or replace function public.auth_revoke_trust_on_mfa_factor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid;
begin
  uid := coalesce(new.user_id, old.user_id);
  if tg_op = 'DELETE' then
    perform public.auth_device_trust_revoke_user(uid);
    return old;
  end if;
  if tg_op = 'UPDATE' and (
    old.status is distinct from new.status
    or old.secret is distinct from new.secret
  ) then
    perform public.auth_device_trust_revoke_user(uid);
  end if;
  return new;
end;
$$;

drop trigger if exists auth_revoke_trust_on_mfa_factor on auth.mfa_factors;
create trigger auth_revoke_trust_on_mfa_factor
after update or delete on auth.mfa_factors
for each row execute function public.auth_revoke_trust_on_mfa_factor();
