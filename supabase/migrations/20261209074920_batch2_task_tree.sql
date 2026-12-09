alter table public.tasks add column sort_order integer not null default 0 check (sort_order >= 0);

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
     or ((new.parent_id is distinct from old.parent_id or new.sort_order is distinct from old.sort_order) and current_setting('app.task_tree_rpc', true) is distinct from '1')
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
create function public.rpc_move_task_tree(
  p_task_id uuid, p_parent_id uuid, p_before_id uuid, p_previous_parent uuid, p_previous_order integer
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  task public.tasks;
  project public.projects;
  sibling_ids uuid[];
  new_order integer;
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select p.* into project from public.projects p join public.tasks t on t.project_id = p.id
    where t.id = p_task_id and p.organization_id = public.current_org_id()
    for update of p;
  if not found or not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into task from public.tasks where id = p_task_id for update;
  if not found or project.archived or project.status = 'done' or task.archived or task.status in ('done', 'in_review') then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if task.parent_id is distinct from p_previous_parent or task.sort_order is distinct from p_previous_order then
    raise exception 'edit_conflict' using errcode = '40001';
  end if;
  if p_parent_id is not null then
    if not exists (
      select 1 from public.tasks where id = p_parent_id and project_id = project.id
      and not archived and status not in ('done', 'in_review')
    ) or exists (
      with recursive chain(id, parent_id) as (
        select t.id, t.parent_id from public.tasks t where t.id = p_parent_id
        union
        select t.id, t.parent_id from public.tasks t join chain c on c.parent_id = t.id
        where t.project_id = project.id
      )
      select 1 from chain where id = p_task_id
    ) then
      raise exception 'invalid_subtask_parent' using errcode = '22023';
    end if;
  end if;
  select coalesce(array_agg(t.id order by t.sort_order, t.created_at, t.id), '{}'::uuid[])
    into sibling_ids from public.tasks t
    where t.project_id = project.id and t.parent_id is not distinct from p_parent_id
      and t.id <> p_task_id and not t.archived;
  new_order := case when p_before_id is null then cardinality(sibling_ids) + 1
                    else array_position(sibling_ids, p_before_id) end;
  if new_order is null then raise exception 'invalid_subtask_parent' using errcode = '22023'; end if;
  perform pg_catalog.set_config('app.task_tree_rpc', '1', true);
  update public.tasks t
    set sort_order = case when s.position >= new_order then s.position + 1 else s.position end
    from unnest(sibling_ids) with ordinality s(id, position)
    where t.id = s.id
      and t.sort_order <> case when s.position >= new_order then s.position + 1 else s.position end;
  update public.tasks set parent_id = p_parent_id, sort_order = new_order where id = p_task_id;
  perform pg_catalog.set_config('app.task_tree_rpc', '', true);
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
  values (project.organization_id, auth.uid(), 'task.move', 'task', task.id, task.title);
end;
$$;
revoke all on function public.rpc_move_task_tree(uuid, uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.rpc_move_task_tree(uuid, uuid, uuid, uuid, integer) to authenticated;
