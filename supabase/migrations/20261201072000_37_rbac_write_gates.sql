-- UP: Apply dynamic RBAC to write policies + approval RPC (self-approval blocked)
-- DOWN: restore is_manager()-based write gates from prior migrations

-- Projects: create requires project.create (CEO default false).
drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_permission('project.create')
    and public.can_manage_brand(brand_id)
  );

-- Projects: schedule/status updates via schedule.update or project.approve.
drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated
  using (
    public.can_view_project(id)
    and (
      public.has_permission('project.schedule.update')
      or public.has_permission('project.approve')
      or public.has_permission('project.recurrence.manage')
      or public.current_role() = 'super_admin'
    )
  )
  with check (
    public.can_view_project(id)
    and (
      public.has_permission('project.schedule.update')
      or public.has_permission('project.approve')
      or public.has_permission('project.recurrence.manage')
      or public.current_role() = 'super_admin'
    )
  );

-- Tasks: assign/create gated by task.assign.
drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated
  with check (
    public.can_view_project(project_id)
    and public.has_permission('task.assign')
  );

-- Project members: managers with task.assign or project.create may add.
drop policy if exists project_members_insert on public.project_members;
create policy project_members_insert on public.project_members for insert to authenticated
  with check (
    public.can_view_project(project_id)
    and (
      public.has_permission('task.assign')
      or public.has_permission('project.create')
      or public.current_role() = 'super_admin'
    )
  );

-- Calendar writes require calendar.update (employees default false).
drop policy if exists calendar_insert on public.calendar_events;
create policy calendar_insert on public.calendar_events for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and organizer_id = auth.uid()
    and (project_id is null or public.can_view_project(project_id))
  );

-- Approvals: report.approve or project.approve; block self-approval.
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
  if not (
    public.has_permission('report.approve')
    or public.has_permission('project.approve')
  ) then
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

  -- Prevent unauthorized self-approval / self-revision decision.
  if a.requested_by_id = auth.uid() and public.current_role() <> 'super_admin' then
    raise exception 'self_approval' using errcode = '42501';
  end if;

  select * into t from public.tasks where id = a.task_id for update;
  if not found or not public.can_view_project(t.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if t.status <> 'in_review' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  -- Also block approving your own assigned work (unless super admin).
  if t.primary_assignee_id = auth.uid() and public.current_role() <> 'super_admin' then
    raise exception 'self_approval' using errcode = '42501';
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

-- Ledger / finance writes require report.write.
create or replace function public.rpc_post_ledger(
  p_project_id uuid,
  p_kind public.ledger_kind,
  p_amount numeric,
  p_happened_on date,
  p_category text default '',
  p_note text default '',
  p_idempotency_key text default null
)
returns public.ledger_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.ledger_entries;
  key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
begin
  if not public.has_permission('report.write') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.can_view_project(p_project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if key is not null then
    select * into row from public.ledger_entries
    where project_id = p_project_id and idempotency_key = key;
    if found then
      return row;
    end if;
  end if;
  insert into public.ledger_entries (
    project_id, kind, amount, happened_on, category, note, idempotency_key, created_by_id
  ) values (
    p_project_id, p_kind, p_amount, coalesce(p_happened_on, timezone('utc', now())::date),
    coalesce(p_category, ''), coalesce(p_note, ''), key, auth.uid()
  )
  returning * into row;
  return row;
end;
$$;

revoke all on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) from public, anon;
grant execute on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) to authenticated;
