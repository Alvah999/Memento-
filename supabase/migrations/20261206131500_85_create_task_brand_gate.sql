-- UP: Brand-manage gate for task create (parity with Django TaskListView.post /
--     rpc_task_reassign / tasks_enforce_patch). Closes table-vs-RPC gap on
--     rpc_create_task + tasks_insert.
-- DOWN: restore rpc_create_task from mig 42; restore tasks_insert from mig 37.

create or replace function public.rpc_create_task(
  p_project_id uuid,
  p_title text,
  p_due_date date,
  p_assignee_id uuid,
  p_description text default '',
  p_priority text default 'medium',
  p_start_date date default null,
  p_estimated_hours numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  t public.tasks;
  hours numeric := coalesce(p_estimated_hours, 0);
  actor_role text := public.current_role();
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if trim(coalesce(p_title, '')) = '' or p_due_date is null or p_assignee_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = p.id and pm.user_id = p_assignee_id
  ) then
    raise exception 'not_member' using errcode = '22023';
  end if;
  if hours < 0 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_due_date < p.start_date then
    raise exception 'validation' using errcode = '22023';
  end if;

  insert into public.tasks (
    project_id, title, description, priority, start_date, due_date,
    estimated_hours, primary_assignee_id, created_by_id, status
  ) values (
    p.id,
    trim(p_title),
    coalesce(p_description, ''),
    coalesce(nullif(p_priority, ''), 'medium')::public.priority_level,
    coalesce(p_start_date, p.start_date),
    p_due_date,
    hours,
    p_assignee_id,
    auth.uid(),
    'todo'
  )
  returning * into t;

  if not exists (
    select 1 from public.notifications n where n.dedup_key = 'assign:' || t.id::text
  ) then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      p_assignee_id,
      'assignment',
      format('Танд «%s» ажил оноогдлоо.', t.title),
      '/tasks?task=' || t.id::text,
      'assign:' || t.id::text
    );
  end if;

  return jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status);
end;
$$;

revoke all on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric) from public, anon;
grant execute on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric) to authenticated;

comment on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric) is
  'Create task with assignee; requires task.assign + brand manage (Django parity).';

-- Direct PostgREST INSERT must match RPC brand gate (SECURITY DEFINER RPC bypasses this).
drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated
  with check (
    public.can_view_project(project_id)
    and public.has_permission('task.assign')
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and p.organization_id = public.current_org_id()
        and not coalesce(p.archived, false)
        and p.status is distinct from 'done'
        and (
          public.current_role() in ('super_admin', 'ceo')
          or public.can_manage_brand(p.brand_id)
        )
    )
  );
