-- UP: require aal2 MFA for admin control RPCs (parity with other privileged mutations)
-- DOWN: remove perform public.require_privileged_mfa() from both functions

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

revoke all on function public.rpc_admin_control_board() from public;
revoke all on function public.rpc_admin_control_board() from anon;
grant execute on function public.rpc_admin_control_board() to authenticated;

revoke all on function public.rpc_admin_set_membership(uuid, text, text) from public;
revoke all on function public.rpc_admin_set_membership(uuid, text, text) from anon;
grant execute on function public.rpc_admin_set_membership(uuid, text, text) to authenticated;
