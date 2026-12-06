-- UP: rpc_me must be VOLATILE (may seed role_permissions); keep has_permission read-only
-- DOWN: restore STABLE rpc_me with ensure_role_permissions inside the hot path

-- Read path must not write (PostgREST uses READ ONLY for STABLE RPCs).
create or replace function public.has_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  allowed boolean;
begin
  select * into m from public.current_membership();
  if m.user_id is null or m.status is distinct from 'active' then
    return false;
  end if;
  if m.role = 'super_admin' then
    return true;
  end if;
  if m.role = 'client' then
    return false;
  end if;
  if p_permission is null or p_permission = '' then
    return false;
  end if;

  select rp.allowed into allowed
  from public.role_permissions rp
  where rp.organization_id = m.organization_id
    and rp.role = m.role
    and rp.permission = p_permission;

  if allowed is null then
    return public.rbac_default_allowed(m.role, p_permission);
  end if;
  return allowed;
end;
$$;

revoke all on function public.has_permission(text) from public;
grant execute on function public.has_permission(text) to authenticated;

-- Seed matrix when a new organization appears.
create or replace function public.trg_organizations_ensure_rbac()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_role_permissions(new.id);
  return new;
end;
$$;

drop trigger if exists organizations_ensure_rbac on public.organizations;
create trigger organizations_ensure_rbac
  after insert on public.organizations
  for each row execute function public.trg_organizations_ensure_rbac();

-- rpc_me is VOLATILE so PostgREST opens a read/write txn if seeding is needed.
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
begin
  select * into m from public.current_membership();
  if m.user_id is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select * into p from public.profiles where id = auth.uid();

  perform public.ensure_role_permissions(m.organization_id);

  foreach perm in array public.rbac_permission_catalog() loop
    matrix := matrix || jsonb_build_object(perm, public.has_permission(perm));
  end loop;

  return jsonb_build_object(
    'id', p.id,
    'email', p.email,
    'first_name', p.first_name,
    'last_name', p.last_name,
    'name', trim(both from concat(p.first_name, ' ', p.last_name)),
    'phone', p.phone,
    'role', m.role,
    'organization', (select jsonb_build_object(
      'id', o.id, 'name', o.name, 'currency', o.currency, 'timezone', o.timezone
    ) from public.organizations o where o.id = m.organization_id),
    'permissions', jsonb_build_object(
      'finance', m.role in ('super_admin', 'ceo', 'manager'),
      'approve', public.has_permission('project.approve') or public.has_permission('report.approve'),
      'manage', public.has_permission('project.create')
        or public.has_permission('project.schedule.update')
        or public.has_permission('task.assign')
        or public.has_permission('project.recurrence.manage'),
      'org_settings', m.role in ('super_admin', 'ceo'),
      'audit', m.role = 'super_admin',
      'client', m.role = 'client',
      'matrix', matrix
    )
  );
end;
$$;

revoke all on function public.rpc_me() from public, anon;
grant execute on function public.rpc_me() to authenticated;
