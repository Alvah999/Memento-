create or replace function public.tasks_enforce_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.current_role();
  p public.projects;
begin
  -- Lifecycle / identity fields are never free-form UPDATEable (use start/submit/approve RPCs).
  if ((new.status is distinct from old.status or new.completed_at is distinct from old.completed_at) and current_setting('app.task_rpc', true) is distinct from '1')
     or new.project_id is distinct from old.project_id
     or new.parent_id is distinct from old.parent_id
     or new.created_by_id is distinct from old.created_by_id
     or coalesce(new.archived, false) is distinct from coalesce(old.archived, false)
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if role = 'client' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Reassignment: task.assign + brand manage + open project (rpc_task_reassign parity).
  if new.primary_assignee_id is distinct from old.primary_assignee_id then
    if not public.has_permission('task.assign') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select * into p from public.projects where id = new.project_id;
    if not found
       or p.organization_id is distinct from public.current_org_id()
       or not public.can_view_project(p.id)
    then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if p.archived or p.status = 'done' or coalesce(new.archived, false) then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    if role not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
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
-- Only a scoped start RPC can activate work after the project approval.
create or replace function public.rpc_task_start(p_task_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
  task public.tasks;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select p.* into project from public.projects p
  join public.tasks t on t.project_id = p.id
  where t.id = p_task_id and public.can_view_project(p.id)
  for share of p;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into task from public.tasks where id = p_task_id for update;
  if not found or task.archived then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if public.current_role() = 'employee' and not public.is_task_assignee(task.id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if project.archived or project.status not in ('in_progress', 'revision')
     or task.status not in ('todo', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('app.task_rpc', '1', true);
  update public.tasks set status = 'in_progress' where id = task.id;
  perform pg_catalog.set_config('app.task_rpc', '', true);
  return jsonb_build_object('id', task.id, 'status', 'in_progress');
end;
$$;

