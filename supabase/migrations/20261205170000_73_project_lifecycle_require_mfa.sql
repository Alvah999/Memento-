-- UP: MFA-gate project.approve lifecycle RPCs (parity with report decide / admin paths)
-- DOWN: remove perform public.require_privileged_mfa() from these bodies

create or replace function public.rpc_project_approve(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'planned' or p.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'in_progress',
        approved_at = timezone('utc', now()),
        approved_by_id = auth.uid(),
        updated_at = timezone('utc', now())
    where id = p.id;
  perform public.admin_write_audit('project.approve', 'project', p.id, p.name);
  return jsonb_build_object('id', p.id, 'status', 'in_progress');
end;
$$;

revoke all on function public.rpc_project_approve(uuid) from public, anon;
grant execute on function public.rpc_project_approve(uuid) to authenticated;

create or replace function public.rpc_project_request_revisions(p_project_id uuid, p_reason text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'review' or p.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'revision', updated_at = timezone('utc', now()) where id = p.id;
  perform public.admin_write_audit('project.request_revisions', 'project', p.id, left(p_reason, 500));
  return jsonb_build_object('id', p.id, 'status', 'revision');
end;
$$;

revoke all on function public.rpc_project_request_revisions(uuid, text) from public, anon;
grant execute on function public.rpc_project_request_revisions(uuid, text) to authenticated;

create or replace function public.rpc_project_complete(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'review' or p.archived then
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
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'done', completed_at = timezone('utc', now()), updated_at = timezone('utc', now())
    where id = p.id;
  perform public.admin_write_audit('project.complete', 'project', p.id, p.name);
  return jsonb_build_object('id', p.id, 'status', 'done');
end;
$$;

revoke all on function public.rpc_project_complete(uuid) from public, anon;
grant execute on function public.rpc_project_complete(uuid) to authenticated;
