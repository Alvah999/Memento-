-- UP: Bind task UPDATE to RBAC; scope admin login attempts to caller org
-- DOWN: restore is_manager-style task patch + global login_attempts list

create or replace function public.tasks_enforce_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.current_role();
begin
  -- Lifecycle / identity fields are never free-form UPDATEable (use start/submit/approve RPCs).
  if new.status is distinct from old.status
     or new.project_id is distinct from old.project_id
     or new.parent_id is distinct from old.parent_id
     or new.created_by_id is distinct from old.created_by_id
     or new.completed_at is distinct from old.completed_at
     or coalesce(new.archived, false) is distinct from coalesce(old.archived, false)
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if role = 'client' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Reassignment requires task.assign (matrix-aware; super_admin passes).
  if new.primary_assignee_id is distinct from old.primary_assignee_id then
    if not public.has_permission('task.assign') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if new.primary_assignee_id is not null
       and not exists (
         select 1 from public.project_members pm
         where pm.project_id = new.project_id and pm.user_id = new.primary_assignee_id
       )
    then
      raise exception 'not_member' using errcode = '22023';
    end if;
  end if;

  -- Schedule / estimate edits require project.schedule.update.
  if new.due_date is distinct from old.due_date
     or new.start_date is distinct from old.start_date
     or new.estimated_hours is distinct from old.estimated_hours
  then
    if not public.has_permission('project.schedule.update') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Title/priority: managers with assign or schedule, or super_admin via has_permission any manage key.
  if new.title is distinct from old.title
     or new.priority is distinct from old.priority
  then
    if not (
      public.has_permission('task.assign')
      or public.has_permission('project.schedule.update')
      or public.is_task_assignee(old.id)
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    -- Assignees may not rename/reprioritize; only privileged roles.
    if public.is_task_assignee(old.id)
       and not (
         public.has_permission('task.assign')
         or public.has_permission('project.schedule.update')
       )
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Description-only remains allowed for assignees without elevate perms.
  if new.description is distinct from old.description
     and not (
       public.has_permission('task.assign')
       or public.has_permission('project.schedule.update')
       or public.is_task_assignee(old.id)
     )
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (
    public.can_view_project(project_id)
    and (
      public.has_permission('task.assign')
      or public.has_permission('project.schedule.update')
      or public.is_task_assignee(id)
    )
  )
  with check (
    public.can_view_project(project_id)
    and (
      public.has_permission('task.assign')
      or public.has_permission('project.schedule.update')
      or public.is_task_assignee(id)
    )
  );

-- Scope control-board login telemetry to emails tied to the caller's organization.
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
begin
  perform public.admin_require_super();
  select value into notify_channel from public.app_runtime_config where key = 'admin_notify_channel';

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
    'pending_registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rr.id,
        'status', rr.status,
        'created_at', rr.created_at,
        'user_id', rr.user_id,
        'email', p.email,
        'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'phone', p.phone,
        'avatar', left(upper(coalesce(nullif(p.first_name, ''), p.email)), 1)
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
