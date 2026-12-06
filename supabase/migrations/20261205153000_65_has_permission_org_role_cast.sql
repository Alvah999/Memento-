-- UP: Fix has_permission org_role vs text comparisons.
--     current_membership() returns role/status as text; role_permissions.role
--     and rbac_default_allowed(p_role) use org_role enum. Uncast equality
--     raises: operator does not exist: org_role = text (blocks CEO approve).
-- DOWN: restore uncast equality (not recommended).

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
  role_enum public.org_role;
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

  begin
    role_enum := m.role::public.org_role;
  exception
    when invalid_text_representation then
      return false;
  end;

  select rp.allowed into allowed
  from public.role_permissions rp
  where rp.organization_id = m.organization_id
    and rp.role = role_enum
    and rp.permission = p_permission;

  if allowed is null then
    return public.rbac_default_allowed(role_enum, p_permission);
  end if;
  return allowed;
end;
$$;

revoke all on function public.has_permission(text) from public;
grant execute on function public.has_permission(text) to authenticated;
