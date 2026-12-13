-- Batch 06.7 add-task: employee self-create, deadline proposals, task recurrence,
-- overdue daily notifications, task archive. Additive; RBAC/MFA/RLS preserved.

-- ---------------------------------------------------------------------------
-- Task recurrence + deadline proposal storage
-- ---------------------------------------------------------------------------
alter table public.tasks
  add column if not exists recurrence_rule_id uuid references public.recurrence_rules(id) on delete set null;

create table if not exists public.task_recurrence_runs (
  task_id uuid not null references public.tasks(id) on delete cascade,
  occurrence_date date not null,
  ran_at timestamptz not null default timezone('utc', now()),
  primary key (task_id, occurrence_date)
);
alter table public.task_recurrence_runs enable row level security;
revoke all on public.task_recurrence_runs from public, anon, authenticated;
grant select on public.task_recurrence_runs to authenticated;
drop policy if exists task_recurrence_runs_read on public.task_recurrence_runs;
create policy task_recurrence_runs_read on public.task_recurrence_runs for select to authenticated
  using (public.can_view_project((select project_id from public.tasks t where t.id = task_id)));

create table if not exists public.task_deadline_proposals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  proposed_start date,
  proposed_due date not null,
  proposed_by_id uuid not null references public.profiles(id),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  note text not null default '',
  decided_by_id uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  check (proposed_start is null or proposed_due >= proposed_start)
);
create index if not exists task_deadline_proposals_pending_idx
  on public.task_deadline_proposals (task_id) where status = 'pending';
alter table public.task_deadline_proposals enable row level security;
revoke all on public.task_deadline_proposals from public, anon, authenticated;
grant select on public.task_deadline_proposals to authenticated;
drop policy if exists task_deadline_proposals_read on public.task_deadline_proposals;
create policy task_deadline_proposals_read on public.task_deadline_proposals for select to authenticated
  using (public.can_view_project((select project_id from public.tasks t where t.id = task_id)));

-- ---------------------------------------------------------------------------
-- Create: Manager/CEO full assign; Employee self-only on member projects.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_create_task_in_hierarchy(
  p_project_id uuid,
  p_title text,
  p_due_date date,
  p_assignee_id uuid,
  p_parent_id uuid default null,
  p_description text default '',
  p_priority text default 'medium',
  p_start_date date default null,
  p_estimated_hours numeric default 0,
  p_collaborator_ids uuid[] default null,
  p_checklist jsonb default null,
  p_requires_deliverable boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  project public.projects;
  task public.tasks;
  member public.memberships;
  hours numeric := coalesce(p_estimated_hours, 0);
  actor_role text := public.current_role();
  start_day date;
  collaborator uuid;
  item jsonb;
  item_title text;
  item_required boolean;
  added int := 0;
  active boolean;
  collabs uuid[] := coalesce(p_collaborator_ids, '{}'::uuid[]);
begin
  select * into project from public.projects where id = p_project_id for update;
  if not found or project.organization_id is distinct from public.current_org_id()
     or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived or project.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;

  -- Employees may self-create on member projects without task.assign.
  -- Manager/CEO keep task.assign (+ brand manage for managers).
  if actor_role = 'employee' then
    if p_assignee_id is distinct from auth.uid() then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if exists (
      select 1 from unnest(collabs) c(uid)
      where c.uid is not null and c.uid is distinct from auth.uid()
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.project_members pm
      where pm.project_id = project.id and pm.user_id = auth.uid()
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  else
    if not public.has_permission('task.assign') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(project.brand_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  start_day := coalesce(p_start_date, project.start_date);
  if trim(coalesce(p_title, '')) = '' or p_due_date is null or p_assignee_id is null
     or hours < 0 or p_due_date < project.start_date or p_due_date < start_day
     or p_due_date > project.due_date then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = project.id and pm.user_id = p_assignee_id
  ) then
    raise exception 'not_member' using errcode = '22023';
  end if;

  insert into public.tasks (
    project_id, parent_id, title, description, priority, start_date, due_date,
    estimated_hours, primary_assignee_id, created_by_id, status, requires_deliverable
  ) values (
    project.id, p_parent_id, trim(p_title), left(coalesce(p_description, ''), 4000),
    coalesce(nullif(p_priority, ''), 'medium')::public.priority_level, start_day, p_due_date,
    hours, p_assignee_id, auth.uid(), 'todo', coalesce(p_requires_deliverable, false)
  ) returning * into task;

  active := project.status <> 'planned';

  if p_collaborator_ids is not null then
    foreach collaborator in array p_collaborator_ids loop
      if collaborator is null or collaborator = p_assignee_id then
        continue;
      end if;
      select * into member
      from public.memberships m
      where m.organization_id = project.organization_id
        and m.user_id = collaborator
        and m.status = 'active'
        and m.role <> 'client';
      if not found then
        raise exception 'validation' using errcode = '22023';
      end if;
      if exists (select 1 from public.brand_members bm where bm.brand_id = project.brand_id)
         and member.role = 'employee'
         and not exists (
           select 1 from public.brand_members bm
           where bm.brand_id = project.brand_id and bm.user_id = collaborator
         )
      then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      insert into public.project_members (project_id, user_id, project_role)
      values (project.id, collaborator, 'member')
      on conflict (project_id, user_id) do nothing;
      insert into public.task_contributors (task_id, user_id)
      values (task.id, collaborator)
      on conflict (task_id, user_id) do nothing;
      added := added + 1;
      if active and not exists (
        select 1 from public.notifications n
        where n.recipient_id = collaborator
          and n.dedup_key = 'assign:' || task.id::text || ':' || collaborator::text
      ) then
        insert into public.notifications (recipient_id, kind, message, url, dedup_key)
        values (
          collaborator, 'assignment',
          format('Танд «%s» ажилд хамтран ажиллах даалгавар нэмэгдлээ.', task.title),
          '/tasks?task=' || task.id::text,
          'assign:' || task.id::text || ':' || collaborator::text
        );
      end if;
    end loop;
  end if;

  if p_checklist is not null and jsonb_typeof(p_checklist) = 'array' then
    if jsonb_array_length(p_checklist) > 50 then
      raise exception 'validation' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(p_checklist) loop
      if jsonb_typeof(item) = 'object' then
        item_title := trim(coalesce(item->>'title', ''));
        item_required := coalesce((item->>'required')::boolean, true);
      elsif jsonb_typeof(item) = 'string' then
        item_title := trim(item #>> '{}');
        item_required := true;
      else
        item_title := '';
        item_required := true;
      end if;
      if item_title <> '' then
        insert into public.checklist_items (task_id, title, required)
        values (task.id, left(item_title, 200), item_required);
      end if;
    end loop;
  end if;

  if active and not exists (
    select 1 from public.notifications n where n.dedup_key = 'assign:' || task.id::text
  ) then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      p_assignee_id, 'assignment', format('Танд «%s» ажил оноогдлоо.', task.title),
      '/tasks?task=' || task.id::text, 'assign:' || task.id::text
    );
  end if;

  return jsonb_build_object(
    'id', task.id,
    'title', task.title,
    'status', task.status,
    'collaborators', added,
    'requires_deliverable', task.requires_deliverable
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Manager/CEO archive; employees cannot.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_task_archive(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  project public.projects;
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.current_role() = 'employee' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into project from public.projects where id = t.project_id;
  if not found or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if public.current_role() not in ('super_admin', 'ceo') and not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform set_config('app.task_rpc', '1', true);
  update public.tasks set archived = true, updated_at = timezone('utc', now()) where id = t.id;
  perform set_config('app.task_rpc', '', true);
  perform public.admin_write_audit('task.archive', 'task', t.id, left(t.title, 200));
  return jsonb_build_object('id', t.id, 'archived', true);
end;
$$;

revoke all on function public.rpc_task_archive(uuid) from public, anon;
grant execute on function public.rpc_task_archive(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Deadline proposals: CEO/Employee propose; Manager confirms.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_propose_task_deadline(
  p_task_id uuid,
  p_due_date date,
  p_start_date date default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  project public.projects;
  proposal public.task_deadline_proposals;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or t.archived then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into project from public.projects where id = t.project_id;
  if not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- Manager sets deadlines directly via schedule APCs; proposals are for others.
  if public.has_permission('project.schedule.update') and public.current_role() = 'manager' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not (
    public.is_task_assignee(t.id)
    or public.current_role() in ('ceo', 'super_admin')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_due_date is null or (p_start_date is not null and p_due_date < p_start_date) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_due_date < project.start_date or p_due_date > project.due_date then
    raise exception 'validation' using errcode = '22023';
  end if;

  update public.task_deadline_proposals
    set status = 'rejected', decided_at = timezone('utc', now()), decided_by_id = auth.uid()
  where task_id = t.id and status = 'pending';

  insert into public.task_deadline_proposals (
    task_id, proposed_start, proposed_due, proposed_by_id, note
  ) values (
    t.id, p_start_date, p_due_date, auth.uid(), left(coalesce(p_note, ''), 500)
  ) returning * into proposal;

  if project.primary_manager_id is not null
     and not exists (
       select 1 from public.notifications n
       where n.dedup_key = 'deadline-propose:' || proposal.id::text
     )
  then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      project.primary_manager_id, 'approval',
      'Хугацааны санал: ' || left(t.title, 80),
      '/tasks?task=' || t.id::text,
      'deadline-propose:' || proposal.id::text
    );
  end if;

  return jsonb_build_object('id', proposal.id, 'status', 'pending');
end;
$$;

revoke all on function public.rpc_propose_task_deadline(uuid, date, date, text) from public, anon;
grant execute on function public.rpc_propose_task_deadline(uuid, date, date, text) to authenticated;

create or replace function public.rpc_decide_task_deadline(
  p_proposal_id uuid,
  p_action text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  proposal public.task_deadline_proposals;
  t public.tasks;
  project public.projects;
begin
  if not public.has_permission('project.schedule.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_action not in ('accept', 'reject') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  select * into proposal from public.task_deadline_proposals where id = p_proposal_id for update;
  if not found or proposal.status <> 'pending' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into t from public.tasks where id = proposal.task_id for update;
  select * into project from public.projects where id = t.project_id;
  if not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_action = 'accept' then
    perform set_config('app.task_rpc', '1', true);
    update public.tasks
      set start_date = coalesce(proposal.proposed_start, start_date),
          due_date = proposal.proposed_due,
          updated_at = timezone('utc', now())
      where id = t.id;
    perform set_config('app.task_rpc', '', true);
  end if;

  update public.task_deadline_proposals
    set status = case when p_action = 'accept' then 'accepted' else 'rejected' end,
        decided_by_id = auth.uid(),
        decided_at = timezone('utc', now()),
        note = case when trim(coalesce(p_note, '')) = '' then note else left(p_note, 500) end
    where id = proposal.id;

  if not exists (
    select 1 from public.notifications n
    where n.dedup_key = 'deadline-decide:' || proposal.id::text || ':' || p_action
  ) then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      proposal.proposed_by_id, 'approval',
      case when p_action = 'accept' then 'Хугацаа батлагдлаа: ' else 'Хугацаа татгалзагдлаа: ' end || left(t.title, 80),
      '/tasks?task=' || t.id::text,
      'deadline-decide:' || proposal.id::text || ':' || p_action
    );
  end if;

  return jsonb_build_object('id', proposal.id, 'status', p_action);
end;
$$;

revoke all on function public.rpc_decide_task_deadline(uuid, text, text) from public, anon;
grant execute on function public.rpc_decide_task_deadline(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Task recurrence: reopen same task; preserve history; stop at project due.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_set_task_recurrence(
  p_task_id uuid,
  p_frequency text,
  p_interval int default 1,
  p_ends_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  project public.projects;
  rid uuid;
  freq text := lower(coalesce(nullif(trim(p_frequency), ''), 'none'));
begin
  if not (
    public.has_permission('task.assign')
    or public.has_permission('project.schedule.update')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.current_role() = 'employee' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or t.archived then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into project from public.projects where id = t.project_id;
  if not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if public.current_role() not in ('super_admin', 'ceo') and not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if freq = 'none' then
    perform set_config('app.task_rpc', '1', true);
    update public.tasks set recurrence_rule_id = null, updated_at = timezone('utc', now()) where id = t.id;
    perform set_config('app.task_rpc', '', true);
    return jsonb_build_object('id', t.id, 'recurrence_rule_id', null);
  end if;
  if freq not in ('daily', 'weekly', 'monthly') then
    raise exception 'validation' using errcode = '22023';
  end if;

  rid := public.rpc_upsert_recurrence_rule(
    freq,
    coalesce(t.due_date, coalesce(t.start_date, current_date)),
    greatest(coalesce(p_interval, 1), 1),
    null,
    coalesce(p_ends_on, project.due_date),
    null,
    'Asia/Ulaanbaatar',
    t.recurrence_rule_id
  );
  perform set_config('app.task_rpc', '1', true);
  update public.tasks set recurrence_rule_id = rid, updated_at = timezone('utc', now()) where id = t.id;
  perform set_config('app.task_rpc', '', true);
  return jsonb_build_object('id', t.id, 'recurrence_rule_id', rid, 'frequency', freq);
end;
$$;

revoke all on function public.rpc_set_task_recurrence(uuid, text, int, date) from public, anon;
grant execute on function public.rpc_set_task_recurrence(uuid, text, int, date) to authenticated;

create or replace function public.rpc_process_task_recurrences(p_as_of date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  as_of date := coalesce(p_as_of, (timezone('Asia/Ulaanbaatar', now()))::date);
  r record;
  next_due date;
  processed int := 0;
begin
  for r in
    select t.id as task_id, t.due_date, t.start_date, t.project_id, t.recurrence_rule_id,
           rr.frequency, rr.interval_count, rr.ends_on, p.due_date as project_due, p.status as project_status
    from public.tasks t
    join public.recurrence_rules rr on rr.id = t.recurrence_rule_id
    join public.projects p on p.id = t.project_id
    where not t.archived
      and t.parent_id is null
      and t.status = 'done'
      and t.due_date is not null
      and t.due_date <= as_of
      and rr.frequency <> 'none'
      and not coalesce(p.archived, false)
      and p.status <> 'done'
  loop
    if r.ends_on is not null and r.due_date >= r.ends_on then
      continue;
    end if;
    if r.project_due is not null and r.due_date >= r.project_due then
      continue;
    end if;

    next_due := case r.frequency::text
      when 'daily' then r.due_date + (r.interval_count || ' days')::interval
      when 'weekly' then r.due_date + (r.interval_count || ' weeks')::interval
      when 'monthly' then r.due_date + (r.interval_count || ' months')::interval
      else null
    end;
    if next_due is null or next_due > as_of then
      continue;
    end if;
    if r.ends_on is not null and next_due > r.ends_on then
      continue;
    end if;
    if r.project_due is not null and next_due > r.project_due then
      continue;
    end if;

    insert into public.task_recurrence_runs (task_id, occurrence_date)
    values (r.task_id, next_due)
    on conflict do nothing;
    if not found then
      continue;
    end if;

    perform set_config('app.task_rpc', '1', true);
    update public.tasks
      set status = 'todo',
          completed_at = null,
          start_date = case
            when start_date is not null and due_date is not null
              then next_due - (due_date - start_date)
            else next_due
          end,
          due_date = next_due,
          updated_at = timezone('utc', now())
      where id = r.task_id;
    perform set_config('app.task_rpc', '', true);
    processed := processed + 1;
  end loop;

  return jsonb_build_object('processed', processed, 'as_of', as_of);
end;
$$;

revoke all on function public.rpc_process_task_recurrences(date) from public, anon;
grant execute on function public.rpc_process_task_recurrences(date) to authenticated;

-- ---------------------------------------------------------------------------
-- Overdue daily notifications (deduped per day / recipient / task).
-- ---------------------------------------------------------------------------
create or replace function public.rpc_notify_overdue_tasks(p_as_of date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  as_of date := coalesce(p_as_of, (timezone('Asia/Ulaanbaatar', now()))::date);
  day_key text := to_char(as_of, 'YY.MM.DD');
  r record;
  recipient uuid;
  sent int := 0;
begin
  for r in
    select t.id as task_id, t.title, t.primary_assignee_id, p.primary_manager_id, p.id as project_id,
           p.organization_id, p.brand_id
    from public.tasks t
    join public.projects p on p.id = t.project_id
    where not t.archived
      and not coalesce(p.archived, false)
      and t.status <> 'done'
      and t.due_date is not null
      and t.due_date < as_of
  loop
    for recipient in
      select distinct x.uid from (
        select r.primary_assignee_id as uid
        union
        select tc.user_id from public.task_contributors tc where tc.task_id = r.task_id
        union
        select r.primary_manager_id
        union
        select m.user_id
        from public.memberships m
        where m.organization_id = r.organization_id
          and m.status = 'active'
          and m.role in ('ceo', 'super_admin')
      ) x
      where x.uid is not null
    loop
      if not exists (
        select 1 from public.notifications n
        where n.dedup_key = 'overdue:' || day_key || ':' || r.task_id::text || ':' || recipient::text
      ) then
        insert into public.notifications (recipient_id, kind, message, url, dedup_key)
        values (
          recipient, 'deadline',
          'Хоцорсон ажил: ' || left(r.title, 80),
          '/tasks?task=' || r.task_id::text,
          'overdue:' || day_key || ':' || r.task_id::text || ':' || recipient::text
        );
        sent := sent + 1;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', sent, 'as_of', as_of);
end;
$$;

revoke all on function public.rpc_notify_overdue_tasks(date) from public, anon;
grant execute on function public.rpc_notify_overdue_tasks(date) to authenticated;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_namespace where nspname = 'cron') then
    begin
      perform cron.unschedule('mementos-task-recurrence');
    exception when others then null;
    end;
    begin
      perform cron.unschedule('mementos-task-overdue');
    exception when others then null;
    end;
    perform cron.schedule(
      'mementos-task-recurrence',
      '15 0 * * *',
      $job$select public.rpc_process_task_recurrences();$job$
    );
    perform cron.schedule(
      'mementos-task-overdue',
      '20 0 * * *',
      $job$select public.rpc_notify_overdue_tasks();$job$
    );
  end if;
end;
$cron$;
