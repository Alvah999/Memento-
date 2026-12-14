-- Device trust: approve-first, expiry, replay, revocation, bypass, fresh-MFA boundary.
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f9';
  brand uuid := '00000000-0000-4000-8000-0000000000b9';
  sa uuid := '00000000-0000-4000-8000-000000000161';
  applicant uuid := '00000000-0000-4000-8000-000000000162';
  req_id uuid := '00000000-0000-4000-8000-000000000163';
  hash1 text := encode(sha256('trust-secret-one'::bytea), 'hex');
  hash2 text := encode(sha256('trust-secret-two'::bytea), 'hex');
  hash3 text := encode(sha256('trust-secret-three'::bytea), 'hex');
  sid text := 'session-trust-sa-1';
  trust_status jsonb;
  failures text[] := array[]::text[];
begin
  insert into public.organizations (id, name, slug)
  values (org, 'Trust Smoke Org', 'trust-smoke-org')
  on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
  values (brand, org, 'Trust Smoke Brand')
  on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (sa, 'trust-sa@example.test', now(), '{"first_name":"Trust","last_name":"Admin"}'),
    (applicant, 'trust-applicant@example.test', now(), '{"first_name":"Trust","last_name":"Applicant"}')
  on conflict (id) do nothing;

  insert into public.profiles (id, email, first_name, last_name, is_active) values
    (sa, 'trust-sa@example.test', 'Trust', 'Admin', true),
    (applicant, 'trust-applicant@example.test', 'Trust', 'Applicant', true)
  on conflict (id) do update set is_active = true;

  insert into public.memberships (user_id, organization_id, role, status) values
    (sa, org, 'super_admin', 'active')
  on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);

  insert into public.registration_requests (id, user_id, organization_id, status, requires_signup_mfa)
  values (req_id, applicant, org, 'pending', true)
  on conflict (id) do update set status = 'pending', requires_signup_mfa = true, decided_at = null;

  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', sa, 'role', 'authenticated', 'aal', 'aal2', 'session_id', sid,
      'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', trunc(extract(epoch from clock_timestamp()))::bigint))
    )::text,
    true
  );
  insert into public.auth_device_trust (user_id, token_hash, session_id, trusted_at, expires_at)
  values (sa, hash1, sid, timezone('utc', now()), timezone('utc', now()) + interval '7 days');

  begin
    perform public.rpc_registration_decide(req_id, 'approve', 'employee', '', null, null);
  exception when others then
    failures := failures || ('approve without applicant MFA: ' || sqlerrm);
  end;

  if not exists (
    select 1 from public.memberships m
    where m.user_id = applicant and m.organization_id = org and m.status = 'active'
  ) then
    failures := failures || array['applicant membership missing after approve'];
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', sa, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 'unbound-session')::text,
    true
  );
  begin
    perform public.require_privileged_mfa();
    failures := failures || array['unbound aal1 incorrectly passed assurance'];
  exception when others then
    if sqlerrm is distinct from 'mfa_required' then
      failures := failures || ('unbound aal1 unexpected: ' || sqlerrm);
    end if;
  end;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', sa, 'role', 'authenticated', 'aal', 'aal1', 'session_id', sid)::text,
    true
  );
  begin
    perform public.require_privileged_mfa();
  exception when others then
    failures := failures || ('bound trust aal1 failed: ' || sqlerrm);
  end;

  update public.auth_device_trust
  set trusted_at = timezone('utc', now()) - interval '8 days',
      expires_at = timezone('utc', now()) - interval '1 hour'
  where user_id = sa and token_hash = hash1;
  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', sa, 'role', 'authenticated', 'aal', 'aal2', 'session_id', sid,
      'amr', jsonb_build_array(jsonb_build_object(
        'method', 'totp',
        'timestamp', trunc(extract(epoch from (clock_timestamp() - interval '8 days')))::bigint
      ))
    )::text,
    true
  );
  begin
    perform public.require_privileged_mfa();
    failures := failures || array['expired aal2 incorrectly passed assurance'];
  exception when others then
    if sqlerrm is distinct from 'mfa_required' then
      failures := failures || ('expired aal2 unexpected: ' || sqlerrm);
    end if;
  end;

  insert into public.auth_device_trust (user_id, token_hash, session_id, trusted_at, expires_at, revoked_at)
  values (
    sa, hash2, 'old-session',
    timezone('utc', now()) - interval '1 day',
    timezone('utc', now()) + interval '6 days',
    timezone('utc', now())
  );
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', sa, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 'replay-session')::text,
    true
  );
  begin
    perform public.rpc_auth_device_trust_bind(hash2, hash3);
    failures := failures || array['revoked hash replay incorrectly succeeded'];
  exception when others then
    if sqlerrm is distinct from 'mfa_required' then
      failures := failures || ('revoked replay unexpected: ' || sqlerrm);
    end if;
  end;

  insert into public.auth_device_trust (user_id, token_hash, session_id, trusted_at, expires_at)
  values (sa, hash3, sid, timezone('utc', now()), timezone('utc', now()) + interval '7 days');
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', sa, 'role', 'authenticated', 'aal', 'aal1', 'session_id', sid)::text,
    true
  );
  begin
    perform public.require_fresh_mfa(600);
    failures := failures || array['fresh MFA incorrectly accepted trust-only aal1'];
  exception when others then
    if sqlerrm is distinct from 'mfa_required' then
      failures := failures || ('fresh MFA unexpected: ' || sqlerrm);
    end if;
  end;

  -- Approved applicant with retained aal1 and no TOTP must not open workspace RLS.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', applicant, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 'applicant-pre-mfa')::text,
    true
  );
  if public.workspace_session_allowed() then
    failures := failures || array['applicant aal1 incorrectly allowed workspace before MFA'];
  end if;
  if exists (select 1 from public.current_membership()) then
    failures := failures || array['applicant current_membership visible before MFA'];
  end if;
  if not exists (select 1 from public.current_membership_identity()) then
    failures := failures || array['applicant identity membership missing after approve'];
  end if;
  begin
    trust_status := public.rpc_me();
    if coalesce((trust_status ->> 'mfa_workspace_ready')::boolean, true) then
      failures := failures || array['rpc_me reported workspace ready before MFA'];
    end if;
  exception when others then
    failures := failures || ('applicant rpc_me before MFA: ' || sqlerrm);
  end;

  perform public.auth_device_trust_revoke_user(sa);
  if exists (select 1 from public.auth_device_trust where user_id = sa and revoked_at is null) then
    failures := failures || array['revoke_user left active trust rows'];
  end if;
  trust_status := public.rpc_auth_device_trust_status(hash3);
  if coalesce((trust_status ->> 'valid')::boolean, true) then
    failures := failures || array['status reported valid after revoke'];
  end if;

  if array_length(failures, 1) is not null then
    raise exception 'auth_device_trust_smoke failures: %', array_to_string(failures, ' | ');
  end if;
end;
$do$;
rollback;
