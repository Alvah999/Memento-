begin;
do $$
declare
  org uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  applicant uuid := gen_random_uuid();
  trusted uuid := gen_random_uuid();
  new_device uuid := gen_random_uuid();
  factor uuid := gen_random_uuid();
  claim_id uuid := gen_random_uuid();
  request_id uuid;
  role_name public.org_role;
begin
  insert into public.organizations (id, name, slug)
    values (org, 'Weekly MFA smoke', 'weekly-mfa-' || org);
  insert into auth.users (id, email, email_confirmed_at)
    values (actor, actor || '@example.test', now()), (applicant, applicant || '@example.test', null);
  insert into public.memberships (user_id, organization_id, role, status)
    values (actor, org, 'super_admin', 'active');
  insert into auth.mfa_factors (id, user_id, status, factor_type, created_at, updated_at)
    values (factor, actor, 'verified', 'totp', now(), now());
  insert into auth.sessions (id, user_id, factor_id, aal, created_at, updated_at) values
    (trusted, actor, factor, 'aal2', now(), now()), (new_device, actor, null, 'aal1', now(), now());
  insert into auth.mfa_amr_claims (id, session_id, authentication_method, created_at, updated_at)
    values (claim_id, trusted, 'totp', now(), now());
  select id into request_id from public.registration_requests where user_id = applicant and status = 'pending';
  update public.registration_requests set organization_id = org where id = request_id;

  perform set_config('request.jwt.claims',
    json_build_object('sub', actor, 'role', 'authenticated', 'aal', 'aal1', 'session_id', new_device)::text, true);
  perform set_config('request.path', '/rpc/rpc_me', true);
  begin
    perform public.require_workspace_mfa_for_request();
    raise exception 'new device accessed the workspace without MFA';
  exception when insufficient_privilege then
    if sqlerrm <> 'mfa_required' then raise; end if;
  end;
  perform set_config('request.path', '/rpc/rpc_workspace_mfa_status', true);
  perform public.require_workspace_mfa_for_request();
  if not (public.rpc_workspace_mfa_status() @> '{"active":true,"verified":false}'::jsonb) then
    raise exception 'MFA bootstrap must be available to the approved user';
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', actor, 'role', 'authenticated', 'aal', 'aal2', 'session_id', trusted)::text, true);
  perform set_config('request.path', '/rpc/rpc_registration_decide', true);
  perform public.require_workspace_mfa_for_request();
  begin
    perform public.rpc_registration_decide(request_id, 'approve', 'employee');
    raise exception 'unconfirmed signup was approved';
  exception when invalid_parameter_value then
    if sqlerrm <> 'signup_email_confirmation_required' then raise; end if;
  end;
  update auth.users set email_confirmed_at = now() where id = applicant;
  perform public.rpc_registration_decide(request_id, 'approve', 'employee');
  if not exists (select 1 from public.memberships where user_id = applicant and status = 'active')
     or exists (select 1 from auth.mfa_factors where user_id = applicant) then
    raise exception 'confirmed applicant approval still depends on MFA enrollment';
  end if;

  update auth.mfa_amr_claims set updated_at = now() - interval '6 days' where id = claim_id;
  perform public.require_workspace_mfa_for_request();
  perform set_config('request.path', '/rpc/rpc_admin_set_membership', true);
  begin
    perform public.require_workspace_mfa_for_request();
    raise exception 'sensitive security change reused the weekly window';
  exception when insufficient_privilege then
    if sqlerrm <> 'fresh_mfa_required' then raise; end if;
  end;

  perform set_config('request.path', '/projects', true);
  foreach role_name in array array['ceo','manager','employee','super_admin']::public.org_role[] loop
    update public.memberships set role = role_name where user_id = actor;
    perform public.require_workspace_mfa_for_request();
  end loop;
  update auth.mfa_amr_claims set updated_at = now() - interval '7 days' where id = claim_id;
  begin
    perform public.require_workspace_mfa_for_request();
    raise exception 'expired TOTP unlocked the workspace';
  exception when insufficient_privilege then
    if sqlerrm <> 'mfa_required' then raise; end if;
  end;

  update auth.mfa_amr_claims set updated_at = now() where id = claim_id;
  perform public.require_workspace_mfa_for_request();
  delete from auth.sessions where id = trusted;
  if public.workspace_mfa_current() then
    raise exception 'revoked session retained weekly trust';
  end if;
end $$;
rollback;
