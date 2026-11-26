-- UP: transactional approval decisions + calendar event create (Django parity)
-- DOWN: drop rpc_decide_approval / rpc_create_calendar_event; drop calendar_insert;
--       restore tasks_enforce_patch from 20261125_10_task_patch_guard.sql

-- Allow SECURITY DEFINER lifecycle RPCs to update task status safely.
create or replace function public.tasks_enforce_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.current_role();
  bypass text := coalesce(current_setting('app.task_rpc', true), '');
begin
  if bypass = '1' then
    return new;
  end if;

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

  if role = 'employee' then
    if new.title is distinct from old.title
       or new.priority is distinct from old.priority
       or new.due_date is distinct from old.due_date
       or new.start_date is distinct from old.start_date
       or new.estimated_hours is distinct from old.estimated_hours
       or new.primary_assignee_id is distinct from old.primary_assignee_id
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  elsif role in ('manager', 'ceo', 'super_admin') then
    if new.primary_assignee_id is distinct from old.primary_assignee_id
       and new.primary_assignee_id is not null
       and not exists (
         select 1 from public.project_members pm
         where pm.project_id = new.project_id and pm.user_id = new.primary_assignee_id
       )
    then
      raise exception 'not_member' using errcode = '22023';
    end if;
  else
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.rpc_decide_approval(
  p_approval_id uuid,
  p_action text,
  p_reason text default '',
  p_comment text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.approvals;
  t public.tasks;
  msg text;
  next_status public.approval_status;
  next_task public.task_status;
begin
  perform public.require_privileged_mfa();
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_action not in ('approve', 'request-revision') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  select * into a from public.approvals where id = p_approval_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.status <> 'pending' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  select * into t from public.tasks where id = a.task_id for update;
  if not found or not public.can_view_project(t.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if t.status <> 'in_review' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  perform set_config('app.task_rpc', '1', true);

  if p_action = 'approve' then
    next_status := 'approved';
    next_task := 'done';
    update public.approvals
      set status = next_status,
          comment = coalesce(nullif(trim(p_comment), ''), comment),
          decided_by_id = auth.uid(),
          decided_at = timezone('utc', now())
      where id = a.id;
    update public.tasks
      set status = next_task,
          completed_at = timezone('utc', now())
      where id = t.id;
    msg := format('«%s» батлагдлаа.', t.title);
  else
    if trim(coalesce(p_reason, '')) = '' then
      raise exception 'validation' using errcode = '22023';
    end if;
    next_status := 'revision';
    next_task := 'revision';
    update public.approvals
      set status = next_status,
          reason = trim(p_reason),
          decided_by_id = auth.uid(),
          decided_at = timezone('utc', now())
      where id = a.id;
    update public.tasks
      set status = next_task,
          completed_at = null
      where id = t.id;
    msg := format('«%s» засварт буцлаа.', t.title);
  end if;

  if t.primary_assignee_id is not null
     and not exists (
       select 1 from public.notifications n
       where n.dedup_key = 'decision:' || a.id::text
     )
  then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      t.primary_assignee_id,
      'approval',
      msg,
      '/tasks?task=' || t.id::text,
      'decision:' || a.id::text
    );
  end if;

  return jsonb_build_object(
    'id', a.id,
    'status', next_status,
    'task_status', next_task
  );
end;
$$;

revoke all on function public.rpc_decide_approval(uuid, text, text, text) from public;
revoke all on function public.rpc_decide_approval(uuid, text, text, text) from anon;
grant execute on function public.rpc_decide_approval(uuid, text, text, text) to authenticated;

drop policy if exists calendar_insert on public.calendar_events;
create policy calendar_insert on public.calendar_events for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_internal()
    and organizer_id = auth.uid()
    and (project_id is null or public.can_view_project(project_id))
  );

create or replace function public.rpc_create_calendar_event(
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_project_id uuid default null,
  p_description text default ''
)
returns public.calendar_events
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.calendar_events;
  org uuid := public.current_org_id();
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if org is null then
    raise exception 'no_organization' using errcode = 'P0001';
  end if;
  if trim(coalesce(p_title, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_ends_at <= p_starts_at then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_project_id is not null and not public.can_view_project(p_project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.calendar_events (
    organization_id, project_id, title, description, starts_at, ends_at, organizer_id
  ) values (
    org, p_project_id, trim(p_title), coalesce(p_description, ''), p_starts_at, p_ends_at, auth.uid()
  )
  returning * into row;
  return row;
end;
$$;

revoke all on function public.rpc_create_calendar_event(text, timestamptz, timestamptz, uuid, text) from public;
revoke all on function public.rpc_create_calendar_event(text, timestamptz, timestamptz, uuid, text) from anon;
grant execute on function public.rpc_create_calendar_event(text, timestamptz, timestamptz, uuid, text) to authenticated;
