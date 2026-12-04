-- UP: Gate project start/complete on dynamic RBAC (not static is_manager)
-- DOWN: restore is_manager()-only checks from migration 19

create or replace function public.rpc_project_start(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not public.has_permission('project.schedule.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'planned' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'in_progress' where id = p.id;
  return jsonb_build_object('id', p.id, 'status', 'in_progress');
end;
$$;

revoke all on function public.rpc_project_start(uuid) from public, anon;
grant execute on function public.rpc_project_start(uuid) to authenticated;

create or replace function public.rpc_project_complete(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not (
    public.has_permission('project.schedule.update')
    or public.has_permission('project.approve')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'in_progress' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks t
    where t.project_id = p.id
      and t.parent_id is null
      and coalesce(t.archived, false) = false
      and t.status <> 'done'
  ) then
    raise exception 'open_tasks' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.approvals a
    join public.tasks t on t.id = a.task_id
    where t.project_id = p.id and a.status = 'pending'
  ) then
    raise exception 'pending_approval' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'done', completed_at = timezone('utc', now())
    where id = p.id;
  return jsonb_build_object('id', p.id, 'status', 'done');
end;
$$;

revoke all on function public.rpc_project_complete(uuid) from public, anon;
grant execute on function public.rpc_project_complete(uuid) to authenticated;
