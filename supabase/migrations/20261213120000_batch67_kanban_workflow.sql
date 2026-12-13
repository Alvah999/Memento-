-- Batch 06.7: auto project Reviewing when all tasks are manager-approved;
-- Manager/CEO Upgrading with selective task revisions; CEO reopen Finished.
-- Additive only. MFA / RBAC gates preserved.

-- ---------------------------------------------------------------------------
-- Auto-promote Active/Upgrading → Reviewing when every root task is done.
-- Zero-task projects are intentionally skipped (manual submit only).
-- ---------------------------------------------------------------------------
create or replace function public.maybe_auto_project_review(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  root_count int;
  open_count int;
begin
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.archived then
    return;
  end if;
  if p.status not in ('in_progress', 'revision') then
    return;
  end if;

  select count(*) into root_count
  from public.tasks t
  where t.project_id = p.id
    and t.parent_id is null
    and not coalesce(t.archived, false);

  if root_count = 0 then
    return;
  end if;

  select count(*) into open_count
  from public.tasks t
  where t.project_id = p.id
    and t.parent_id is null
    and not coalesce(t.archived, false)
    and t.status <> 'done';

  if open_count > 0 then
    return;
  end if;

  if exists (
    select 1
    from public.approvals a
    join public.tasks t on t.id = a.task_id
    where t.project_id = p.id
      and a.status = 'pending'
  ) then
    return;
  end if;

  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'review',
        updated_at = timezone('utc', now())
    where id = p.id
      and status in ('in_progress', 'revision');
  perform set_config('app.project_rpc', '', true);

  -- Audit only when a session org is present (direct SQL / trigger without JWT skips it).
  if found and public.current_org_id() is not null then
    perform public.admin_write_audit('project.auto_review', 'project', p.id, p.name);
  end if;
end;
$$;

revoke all on function public.maybe_auto_project_review(uuid) from public, anon, authenticated;

create or replace function public.trg_task_maybe_project_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.status = 'done'
     and old.status is distinct from 'done'
  then
    perform public.maybe_auto_project_review(new.project_id);
  end if;
  return new;
end;
$$;

revoke all on function public.trg_task_maybe_project_review() from public, anon, authenticated;

drop trigger if exists trg_task_maybe_project_review on public.tasks;
create trigger trg_task_maybe_project_review
  after update of status on public.tasks
  for each row
  execute function public.trg_task_maybe_project_review();

-- ---------------------------------------------------------------------------
-- Request revisions: Manager or CEO; optional selective task return.
-- ---------------------------------------------------------------------------
drop function if exists public.rpc_project_request_revisions(uuid, text);

create or replace function public.rpc_project_request_revisions(
  p_project_id uuid,
  p_reason text default '',
  p_task_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  project public.projects;
  note text := trim(coalesce(p_reason, ''));
  next_status public.project_status;
  selected_task uuid;
  returned int := 0;
begin
  perform public.require_privileged_mfa();
  if not (
    public.has_permission('project.approve')
    or public.has_permission('project.schedule.update')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(note) not between 1 and 500 then
    raise exception 'validation' using errcode = '22023';
  end if;

  select * into project from public.projects where id = p_project_id for update;
  if not found or project.organization_id <> public.current_org_id()
     or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  -- Intake rejection (CEO): keep planned + feedback.
  -- Review / Active → Upgrading; Finished reopen uses rpc_project_reopen.
  if project.status = 'planned' then
    if not public.has_permission('project.approve') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    next_status := 'planned';
  elsif project.status in ('review', 'in_progress', 'revision') then
    next_status := 'revision';
  else
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = next_status,
        updated_at = timezone('utc', now())
    where id = project.id;
  perform set_config('app.project_rpc', '', true);

  insert into public.project_review_feedback (project_id, note)
    values (project.id, note)
    on conflict (project_id) do update set note = excluded.note;

  -- Selective task revisions: only listed tasks leave Finished; others stay done.
  if p_task_ids is not null and cardinality(p_task_ids) > 0 then
    perform set_config('app.task_rpc', '1', true);
    foreach selected_task in array p_task_ids loop
      update public.tasks t
        set status = 'revision',
            completed_at = null,
            updated_at = timezone('utc', now())
      where t.id = selected_task
        and t.project_id = project.id
        and t.parent_id is null
        and not coalesce(t.archived, false)
        and t.status in ('done', 'in_review', 'revision', 'in_progress');
      if found then
        returned := returned + 1;
        update public.approvals a
          set status = 'revision',
              reason = note,
              decided_by_id = auth.uid(),
              decided_at = timezone('utc', now())
          where a.task_id = selected_task
            and a.status = 'pending';
      end if;
    end loop;
    perform set_config('app.task_rpc', '', true);
  end if;

  perform public.admin_write_audit(
    'project.request_revisions',
    'project',
    project.id,
    left(note || case when returned > 0 then format(' (%s tasks)', returned) else '' end, 500)
  );

  if project.primary_manager_id is not null and project.primary_manager_id <> auth.uid() then
    insert into public.notifications (recipient_id, kind, message, url)
      select m.user_id, 'approval',
             'Төсөл засварт буцлаа: ' || left(project.name, 80),
             '/projects?project=' || project.id
      from public.memberships m
      where m.organization_id = project.organization_id
        and m.user_id = project.primary_manager_id
        and m.status = 'active'
        and m.role <> 'client';
  end if;

  return jsonb_build_object(
    'id', project.id,
    'status', next_status,
    'tasks_returned', returned
  );
end;
$$;

revoke all on function public.rpc_project_request_revisions(uuid, text, uuid[]) from public, anon;
grant execute on function public.rpc_project_request_revisions(uuid, text, uuid[]) to authenticated;

comment on function public.rpc_project_request_revisions(uuid, text, uuid[]) is
  'Manager/CEO move project to Upgrading; optional task_ids return only those tasks to revision.';

-- ---------------------------------------------------------------------------
-- CEO reopen Finished → Upgrading (only project.approve).
-- ---------------------------------------------------------------------------
create or replace function public.rpc_project_reopen(
  p_project_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  project public.projects;
  reason text := trim(coalesce(p_reason, ''));
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(reason) not between 1 and 500 then
    raise exception 'validation' using errcode = '22023';
  end if;

  select * into project from public.projects where id = p_project_id for update;
  if not found or project.organization_id <> public.current_org_id()
     or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived or project.status <> 'done' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'revision',
        completed_at = null,
        updated_at = timezone('utc', now())
    where id = project.id;
  perform set_config('app.project_rpc', '', true);

  insert into public.project_review_feedback (project_id, note)
    values (project.id, reason)
    on conflict (project_id) do update set note = excluded.note;

  perform public.admin_write_audit('project.reopen', 'project', project.id, left(reason, 500));
  return jsonb_build_object('id', project.id, 'status', 'revision');
end;
$$;

revoke all on function public.rpc_project_reopen(uuid, text) from public, anon;
grant execute on function public.rpc_project_reopen(uuid, text) to authenticated;

comment on function public.rpc_project_reopen(uuid, text) is
  'CEO-only: reopen Finished project into Upgrading. Does not auto-reopen tasks.';
