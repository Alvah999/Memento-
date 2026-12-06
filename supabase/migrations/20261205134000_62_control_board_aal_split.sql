-- UP: AAL1 Super Admin may triage pending registrations only.
--     Org PII (phones, member directory, login attempts, audit, org contacts)
--     requires aal2. Keeps rpc_admin_control_board callable without MFA.
-- DOWN: restore full-board payload for all Super Admin sessions.

create or replace function public.rpc_admin_control_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  notify_channel text;
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
  elevated boolean := (aal = 'aal2');
  pending jsonb;
begin
  perform public.admin_require_super();
  select value into notify_channel from public.app_runtime_config where key = 'admin_notify_channel';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', rr.id,
    'status', rr.status,
    'created_at', rr.created_at,
    'user_id', rr.user_id,
    'email', p.email,
    'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
    'phone', case when elevated then p.phone else null end,
    'avatar', left(upper(coalesce(nullif(p.first_name, ''), p.email)), 1)
  ) order by rr.created_at desc), '[]'::jsonb)
  into pending
  from public.registration_requests rr
  join public.profiles p on p.id = rr.user_id
  where rr.organization_id = org and rr.status = 'pending';

  if not elevated then
    return jsonb_build_object(
      'mfa_elevated', false,
      'organization', (
        select jsonb_build_object(
          'id', o.id,
          'name', o.name
        )
        from public.organizations o
        where o.id = org
      ),
      'notify', jsonb_build_object(
        'channel', coalesce(notify_channel, 'disabled'),
        'admin_path', '/admin'
      ),
      'stats', jsonb_build_object(
        'pending_requests', (select count(*) from public.registration_requests where organization_id = org and status = 'pending')
      ),
      'pending_registrations', pending,
      'members', '[]'::jsonb,
      'brands', coalesce((
        select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name)
        from public.brands b where b.organization_id = org
      ), '[]'::jsonb),
      'recent_login_attempts', '[]'::jsonb,
      'recent_audit', '[]'::jsonb
    );
  end if;

  return jsonb_build_object(
    'mfa_elevated', true,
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
    'notify', jsonb_build_object(
      'channel', coalesce(notify_channel, 'disabled'),
      'admin_path', '/admin'
    ),
    'stats', jsonb_build_object(
      'pending_requests', (select count(*) from public.registration_requests where organization_id = org and status = 'pending'),
      'members', (select count(*) from public.memberships where organization_id = org),
      'active_members', (select count(*) from public.memberships where organization_id = org and status = 'active'),
      'brands', (select count(*) from public.brands where organization_id = org),
      'projects', (select count(*) from public.projects where organization_id = org),
      'files', (
        select count(*) from public.attachments a
        where a.organization_id = org
      ),
      'audit_events', (select count(*) from public.audit_logs where organization_id = org)
    ),
    'pending_registrations', pending,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'membership_id', m.id,
        'user_id', m.user_id,
        'email', p.email,
        'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'role', m.role,
        'status', m.status,
        'created_at', m.created_at,
        'avatar', left(upper(coalesce(nullif(p.first_name, ''), p.email)), 1)
      ) order by p.email)
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.organization_id = org
    ), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name)
      from public.brands b where b.organization_id = org
    ), '[]'::jsonb),
    'recent_login_attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', la.id,
        'email', la.email,
        'success', la.success,
        'created_at', la.created_at
      ) order by la.created_at desc)
      from (
        select la.id, la.email, la.success, la.created_at
        from public.login_attempts la
        where lower(la.email) in (
          select lower(p.email)
          from public.profiles p
          join public.memberships m on m.user_id = p.id
          where m.organization_id = org
          union
          select lower(p.email)
          from public.registration_requests rr
          join public.profiles p on p.id = rr.user_id
          where rr.organization_id = org
        )
        order by la.created_at desc
        limit 40
      ) la
    ), '[]'::jsonb),
    'recent_audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'action', a.action,
        'entity_type', a.entity_type,
        'entity_id', a.entity_id,
        'message', a.message,
        'created_at', a.created_at
      ) order by a.created_at desc)
      from (
        select id, action, entity_type, entity_id, message, created_at
        from public.audit_logs
        where organization_id = org
        order by created_at desc
        limit 40
      ) a
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_admin_control_board() from public, anon;
grant execute on function public.rpc_admin_control_board() to authenticated;

-- Super Admin profile SELECT only for pending applicants (not all historical requests).
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
for select to authenticated
using (
  id = auth.uid()
  or (public.is_manager() and public.organization_id_shared(id))
  or (
    public.current_role() = 'employee'
    and public.organization_id_shared(id)
    and exists (
      select 1
      from public.memberships m
      where m.user_id = profiles.id
        and m.organization_id = public.current_org_id()
        and m.status = 'active'
        and m.role <> 'client'
    )
  )
  or (
    public.current_role() = 'super_admin'
    and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and exists (
      select 1
      from public.registration_requests rr
      where rr.user_id = profiles.id
        and rr.organization_id = public.current_org_id()
        and rr.status = 'pending'
    )
  )
);
