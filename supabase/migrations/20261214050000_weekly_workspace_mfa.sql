-- Read assurance from the current Supabase session. A refresh preserves the
-- session ID and does not write a new TOTP authentication event.
create function public.workspace_totp_verified_at()
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select max(a.updated_at)
  from auth.sessions s
  join auth.mfa_amr_claims a on a.session_id = s.id and a.authentication_method = 'totp'
  join auth.mfa_factors f on f.id = s.factor_id and f.user_id = s.user_id
  where (select auth.jwt() ->> 'aal') = 'aal2'
    and s.id = (select nullif(auth.jwt() ->> 'session_id', '')::uuid)
    and s.user_id = (select auth.uid())
    and s.aal = 'aal2'
    and (s.not_after is null or s.not_after > now())
    and f.status = 'verified' and f.factor_type = 'totp';
$$;

create function public.workspace_mfa_current()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_role() in ('super_admin','ceo','manager','employee')
    and public.workspace_totp_verified_at() > now() - interval '7 days', false);
$$;

create function public.require_recent_workspace_mfa()
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  verified_at timestamptz := public.workspace_totp_verified_at();
begin
  if verified_at is null or verified_at <= now() - interval '5 minutes' then
    raise exception 'fresh_mfa_required' using errcode = '42501';
  end if;
end;
$$;

create function public.rpc_workspace_mfa_status()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  active boolean := coalesce(public.current_role() in ('super_admin','ceo','manager','employee'), false);
  expires_at timestamptz := case when active then public.workspace_totp_verified_at() + interval '7 days' end;
begin
  return jsonb_build_object(
    'active', active,
    'verified', coalesce(expires_at > now(), false),
    'expires_at', expires_at
  );
end;
$$;

-- PostgREST gates tables and RPCs before their existing authorization rules run.
-- The allowlist is limited to the caller's own onboarding state and login logging.
create function public.require_workspace_mfa_for_request()
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  path text := current_setting('request.path', true);
begin
  if (auth.jwt() ->> 'role') is distinct from 'authenticated'
     or path in ('/rpc/rpc_workspace_mfa_status', '/rpc/rpc_registration_status',
       '/rpc/rpc_submit_registration', '/rpc/rpc_record_login_attempt') then
    return;
  end if;
  if public.current_role() = 'client' then
    -- Historical client access continues to use its existing restricted RLS.
    return;
  end if;
  if public.current_role() is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if not public.workspace_mfa_current() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if path in ('/rpc/rpc_admin_set_membership', '/rpc/rpc_admin_set_brand_memberships',
      '/rpc/rpc_admin_save_workspace_member',
      '/rpc/rpc_admin_user_action', '/rpc/rpc_admin_set_role_permissions',
      '/rpc/rpc_admin_reset_role_permissions', '/rpc/rpc_admin_revoke_workspace_sessions',
      '/rpc/rpc_admin_table_delete', '/rpc/rpc_admin_table_upsert') then
    perform public.require_recent_workspace_mfa();
  end if;
end;
$$;

revoke all on function public.workspace_totp_verified_at(), public.workspace_mfa_current(),
  public.require_recent_workspace_mfa(), public.rpc_workspace_mfa_status(),
  public.require_workspace_mfa_for_request() from public, anon, authenticated;
grant execute on function public.workspace_mfa_current(), public.require_recent_workspace_mfa(),
  public.rpc_workspace_mfa_status() to authenticated;
grant execute on function public.require_workspace_mfa_for_request() to anon, authenticated, service_role;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_roles r
    cross join lateral unnest(r.rolconfig) as cfg(value)
    where r.rolname = 'authenticator' and cfg.value like 'pgrst.db_pre_request=%'
      and cfg.value <> 'pgrst.db_pre_request=public.require_workspace_mfa_for_request'
  ) then
    raise exception 'existing Data API authorization hook must be retained';
  end if;
  alter role authenticator set pgrst.db_pre_request = 'public.require_workspace_mfa_for_request';
end;
$$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

-- Storage and Postgres Changes do not invoke the Data API request hook.
create policy workspace_mfa_messages on public.messages as restrictive for all to authenticated
  using ((select public.workspace_mfa_current()) or (select public.current_role()) = 'client')
  with check ((select public.workspace_mfa_current()) or (select public.current_role()) = 'client');

create policy workspace_mfa_files on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('materials', 'backups', 'finance-evidence')
    or (select public.workspace_mfa_current()) or (select public.current_role()) = 'client')
  with check (bucket_id not in ('materials', 'backups', 'finance-evidence')
    or (select public.workspace_mfa_current()) or (select public.current_role()) = 'client');

-- Approval still requires confirmed email, Super Admin authority and AAL2.
-- Authenticator enrollment is now the approved user's first-login step.
drop trigger enforce_signup_mfa_on_approval on public.registration_requests;
alter table public.registration_requests alter column requires_signup_mfa set default false;

create function public.enforce_signup_email_on_approval()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status <> 'approved' and not exists (
    select 1 from auth.users u where u.id = old.user_id and u.email_confirmed_at is not null
  ) then
    raise exception 'signup_email_confirmation_required' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_signup_email_on_approval() from public, anon, authenticated;
create trigger enforce_signup_email_on_approval before update on public.registration_requests
  for each row execute function public.enforce_signup_email_on_approval();
