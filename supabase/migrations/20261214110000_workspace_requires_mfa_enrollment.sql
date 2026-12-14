-- Workspace data requires MFA enrollment (or equivalent session assurance).
-- rpc_me stays available via identity membership so the SPA can show enroll UI.
-- Weekly privileged assurance (7-day trust / aal2 amr) is unchanged.

create or replace function public.current_membership_identity()
returns table (
  membership_id uuid,
  user_id uuid,
  organization_id uuid,
  role text,
  status text
)
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select m.id, m.user_id, m.organization_id, m.role::text, m.status::text
  from public.memberships m
  where m.user_id = auth.uid() and m.status = 'active'
  order by m.created_at asc
  limit 1;
$$;

revoke all on function public.current_membership_identity() from public, anon;
grant execute on function public.current_membership_identity() to authenticated;

comment on function public.current_membership_identity() is
  'Active membership for identity (rpc_me) without MFA enrollment gate.';

-- True when the caller may read/write ordinary workspace data under RLS.
-- Never-enrolled aal1 after approve is denied. Verified TOTP allows aal1 data
-- access; privileged RPCs still call require_privileged_mfa separately.
create or replace function public.workspace_session_allowed()
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
declare
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
  totp_age bigint;
begin
  if auth.uid() is null then
    return false;
  end if;

  if exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = auth.uid()
      and f.factor_type = 'totp'
      and f.status = 'verified'
  ) then
    return true;
  end if;

  -- Bound 7-day trust (minted only after MFA verify) or live aal2 window.
  if public.auth_session_trust_valid() then
    return true;
  end if;

  if aal = 'aal2' then
    totp_age := public.auth_jwt_totp_age_seconds();
    if totp_age is null or totp_age <= 7 * 24 * 60 * 60 then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function public.workspace_session_allowed() from public, anon;
grant execute on function public.workspace_session_allowed() to authenticated;

comment on function public.workspace_session_allowed() is
  'Workspace RLS gate: verified TOTP enrollment, bound device trust, or aal2 within 7-day amr.';

create or replace function public.current_membership()
returns table (
  membership_id uuid,
  user_id uuid,
  organization_id uuid,
  role text,
  status text
)
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select m.membership_id, m.user_id, m.organization_id, m.role, m.status
  from public.current_membership_identity() m
  where public.workspace_session_allowed();
$$;

comment on function public.current_membership() is
  'Active membership for RLS/RPCs; requires MFA enrollment or session assurance.';

-- Identity for shell bootstrap / enroll UX; does not grant workspace data access.
create or replace function public.rpc_me()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  m record;
  p public.profiles%rowtype;
  matrix jsonb := '{}'::jsonb;
  perm text;
  workspace_ok boolean := public.workspace_session_allowed();
begin
  select * into m from public.current_membership_identity();
  if m.user_id is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select * into p from public.profiles where id = auth.uid();

  perform public.ensure_role_permissions(m.organization_id);

  foreach perm in array public.rbac_permission_catalog() loop
    -- Permission matrix only when workspace session is allowed; otherwise empty.
    if workspace_ok then
      matrix := matrix || jsonb_build_object(perm, public.has_permission(perm));
    else
      matrix := matrix || jsonb_build_object(perm, false);
    end if;
  end loop;

  return jsonb_build_object(
    'id', p.id,
    'email', p.email,
    'first_name', p.first_name,
    'last_name', p.last_name,
    'name', trim(both from concat(p.first_name, ' ', p.last_name)),
    'phone', p.phone,
    'role', m.role,
    'mfa_workspace_ready', workspace_ok,
    'organization', (select jsonb_build_object(
      'id', o.id, 'name', o.name, 'currency', o.currency, 'timezone', o.timezone
    ) from public.organizations o where o.id = m.organization_id),
    'permissions', jsonb_build_object(
      'finance', workspace_ok and m.role in ('super_admin', 'ceo', 'manager'),
      'approve', workspace_ok and (public.has_permission('project.approve') or public.has_permission('report.approve')),
      'manage', workspace_ok and (
        public.has_permission('project.create')
        or public.has_permission('project.schedule.update')
        or public.has_permission('task.assign')
        or public.has_permission('project.recurrence.manage')
      ),
      'org_settings', workspace_ok and m.role in ('super_admin', 'ceo'),
      'audit', workspace_ok and m.role = 'super_admin',
      'client', m.role = 'client',
      'matrix', matrix
    )
  );
end;
$$;

revoke all on function public.rpc_me() from public, anon;
grant execute on function public.rpc_me() to authenticated;
