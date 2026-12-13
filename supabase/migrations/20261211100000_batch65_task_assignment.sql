-- Batch 06.5: employee-specific task assignment.
-- UP: additive assignment history, collaborator assignment RPC, draft-activation
--     notification gating, activation notices on CEO approval, assignment people
--     and summary projections, and per-task description/priority/checklist/
--     required-deliverable support in the project intake and task creation RPCs.
-- DOWN: drop the new RPCs/triggers/table and restore the prior bodies from
--       mig 85 (rpc_create_task), mig 80 (rpc_task_reassign),
--       mig 73 (rpc_project_approve), mig 37 (rpc_decide_approval),
--       mig 55 (rpc_task_submit_review) and mig batch2 (rpc_submit_project_intake).

alter table public.tasks
  add column if not exists requires_deliverable boolean not null default false;

-- ---------------------------------------------------------------------------
-- Assignment history (append-only, project-scoped read)
-- ---------------------------------------------------------------------------
create table if not exists public.task_assignment_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  kind text not null check (kind in (
    'assigned', 'reassigned', 'unassigned',
    'contributor_added', 'contributor_removed', 'activated'
  )),
  previous_assignee_id uuid references public.profiles (id) on delete set null,
  assignee_id uuid references public.profiles (id) on delete set null,
  contributor_id uuid references public.profiles (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists task_assignment_events_project_created_idx
  on public.task_assignment_events (project_id, created_at desc);
create index if not exists task_assignment_events_task_created_idx
  on public.task_assignment_events (task_id, created_at desc);

alter table public.task_assignment_events enable row level security;
revoke all on table public.task_assignment_events from anon, authenticated;
grant select on table public.task_assignment_events to authenticated;

drop policy if exists task_assignment_events_select on public.task_assignment_events;
create policy task_assignment_events_select on public.task_assignment_events
  for select to authenticated
  using (public.can_view_project(project_id));

-- Keep the history complete regardless of whether the write came from an RPC
-- or an RLS-authorized table update.
create or replace function public.record_task_assignment_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  actor uuid := auth.uid();
begin
  select p.organization_id into org
  from public.projects p
  where p.id = new.project_id;
  if org is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.primary_assignee_id is not null then
      insert into public.task_assignment_events (
        organization_id, project_id, task_id, kind, assignee_id, actor_id, note
      ) values (
        org, new.project_id, new.id, 'assigned', new.primary_assignee_id,
        coalesce(actor, new.created_by_id), 'task created'
      );
    end if;
    return new;
  end if;

  if new.primary_assignee_id is distinct from old.primary_assignee_id then
    insert into public.task_assignment_events (
      organization_id, project_id, task_id, kind,
      previous_assignee_id, assignee_id, actor_id, note
    ) values (
      org, new.project_id, new.id,
      case when new.primary_assignee_id is null then 'unassigned' else 'reassigned' end,
      old.primary_assignee_id, new.primary_assignee_id, actor, 'assignee changed'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_assignment_history on public.tasks;
create trigger tasks_assignment_history
after insert or update of primary_assignee_id on public.tasks
for each row execute function public.record_task_assignment_event();

create or replace function public.record_task_contributor_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  task_project uuid;
  row_task uuid;
  row_user uuid;
begin
  if tg_op = 'DELETE' then
    row_task := old.task_id;
    row_user := old.user_id;
  else
    row_task := new.task_id;
    row_user := new.user_id;
  end if;

  select t.project_id, p.organization_id into task_project, org
  from public.tasks t
  join public.projects p on p.id = t.project_id
  where t.id = row_task;
  if org is null then
    return null;
  end if;

  insert into public.task_assignment_events (
    organization_id, project_id, task_id, kind, contributor_id, actor_id, note
  ) values (
    org, task_project, row_task,
    case when tg_op = 'INSERT' then 'contributor_added' else 'contributor_removed' end,
    row_user, auth.uid(), ''
  );
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists task_contributors_assignment_history on public.task_contributors;
create trigger task_contributors_assignment_history
after insert or delete on public.task_contributors
for each row execute function public.record_task_contributor_event();

-- ---------------------------------------------------------------------------
-- Task creation with collaborators, checklist, required deliverables.
-- Replaces the 9-argument hierarchy RPC so PostgREST keeps a single signature.
-- ---------------------------------------------------------------------------
drop function if exists public.rpc_create_task_in_hierarchy(
  uuid, text, date, uuid, uuid, text, text, date, numeric
);
drop function if exists public.rpc_create_task_in_hierarchy(
  uuid, text, date, uuid, uuid, text, text, date, numeric, uuid[], jsonb, boolean
);

create function public.rpc_create_task_in_hierarchy(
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
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into project from public.projects where id = p_project_id for update;
  if not found or project.organization_id is distinct from public.current_org_id()
     or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived or project.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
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

  -- Collaborators: org internals; brand roster enforced for employees. Adding a
  -- collaborator also makes them a project member so they can see the task.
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

  -- Checklist: accept ["title"] or [{"title": "...", "required": true}].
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

  -- Draft assignments stay silent until the CEO approves the project.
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

revoke all on function public.rpc_create_task_in_hierarchy(
  uuid, text, date, uuid, uuid, text, text, date, numeric, uuid[], jsonb, boolean
) from public, anon;
grant execute on function public.rpc_create_task_in_hierarchy(
  uuid, text, date, uuid, uuid, text, text, date, numeric, uuid[], jsonb, boolean
) to authenticated;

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
language sql
security definer
set search_path = ''
as $$
  select public.rpc_create_task_in_hierarchy(
    p_project_id, p_title, p_due_date, p_assignee_id, null,
    p_description, p_priority, p_start_date, p_estimated_hours
  );
$$;

revoke all on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)
  from public, anon;
grant execute on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Collaborator set replacement.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_task_set_contributors(p_task_id uuid, p_user_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  project public.projects;
  member public.memberships;
  ids uuid[] := coalesce(p_user_ids, '{}'::uuid[]);
  collaborator uuid;
  active boolean;
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into project from public.projects where id = t.project_id;
  if not found or project.organization_id is distinct from public.current_org_id()
     or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived or project.status = 'done' or coalesce(t.archived, false) then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if public.current_role() not in ('super_admin', 'ceo') and not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  active := project.status <> 'planned';

  foreach collaborator in array ids loop
    if collaborator is null or collaborator = t.primary_assignee_id then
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
    values (t.id, collaborator)
    on conflict (task_id, user_id) do nothing;
    if active and not exists (
      select 1 from public.notifications n
      where n.recipient_id = collaborator
        and n.dedup_key = 'assign:' || t.id::text || ':' || collaborator::text
    ) then
      insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (
        collaborator, 'assignment',
        format('Танд «%s» ажилд хамтран ажиллах даалгавар нэмэгдлээ.', t.title),
        '/tasks?task=' || t.id::text,
        'assign:' || t.id::text || ':' || collaborator::text
      );
    end if;
  end loop;

  delete from public.task_contributors tc
  where tc.task_id = t.id
    and not (tc.user_id = any (ids));

  return jsonb_build_object(
    'id', t.id,
    'contributors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pr.id,
        'name', coalesce(nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), pr.email),
        'avatar', left(upper(coalesce(nullif(trim(pr.first_name), ''), pr.email)), 1)
      ) order by pr.first_name, pr.last_name)
      from public.task_contributors tc
      join public.profiles pr on pr.id = tc.user_id
      where tc.task_id = t.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_task_set_contributors(uuid, uuid[]) from public, anon;
grant execute on function public.rpc_task_set_contributors(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Reassignment: draft projects do not notify; activation is a separate event.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_task_reassign(p_task_id uuid, p_assignee_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  project public.projects;
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into t from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into project from public.projects where id = t.project_id;
  if not found or project.organization_id <> public.current_org_id() or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived or project.status = 'done' or coalesce(t.archived, false) then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if public.current_role() not in ('super_admin', 'ceo') and not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = project.id and pm.user_id = p_assignee_id
  ) then
    raise exception 'not_member' using errcode = '22023';
  end if;

  update public.tasks
  set primary_assignee_id = p_assignee_id, updated_at = timezone('utc', now())
  where id = t.id;

  if project.status <> 'planned'
     and not exists (
       select 1 from public.notifications n
       where n.recipient_id = p_assignee_id
         and n.dedup_key = 'assign:' || t.id::text || ':' || p_assignee_id::text
     )
  then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      p_assignee_id,
      'assignment',
      format('Танд «%s» ажил оноогдлоо.', t.title),
      '/tasks?task=' || t.id::text,
      'assign:' || t.id::text || ':' || p_assignee_id::text
    );
  end if;

  return jsonb_build_object('id', t.id, 'primary_assignee_id', p_assignee_id);
end;
$$;

revoke all on function public.rpc_task_reassign(uuid, uuid) from public, anon;
grant execute on function public.rpc_task_reassign(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- CEO approval activates draft assignments: one notification per assignee /
-- collaborator plus a history entry per assigned task.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_project_approve(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  project public.projects;
  recipient uuid;
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into project from public.projects where id = p_project_id for update;
  if not found or project.organization_id <> public.current_org_id() or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.status <> 'planned' or project.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'in_progress',
        approved_at = timezone('utc', now()),
        approved_by_id = auth.uid(),
        updated_at = timezone('utc', now())
    where id = project.id;

  insert into public.task_assignment_events (
    organization_id, project_id, task_id, kind, assignee_id, actor_id, note
  )
  select project.organization_id, project.id, t.id, 'activated', t.primary_assignee_id,
         auth.uid(), 'project approved'
  from public.tasks t
  where t.project_id = project.id
    and not coalesce(t.archived, false)
    and t.primary_assignee_id is not null;

  for recipient in
    select distinct x.user_id from (
      select t.primary_assignee_id as user_id
      from public.tasks t
      where t.project_id = project.id
        and not coalesce(t.archived, false)
        and t.primary_assignee_id is not null
      union
      select tc.user_id
      from public.task_contributors tc
      join public.tasks t on t.id = tc.task_id
      where t.project_id = project.id and not coalesce(t.archived, false)
    ) x
  loop
    if recipient is not null and not exists (
      select 1 from public.notifications n
      where n.recipient_id = recipient
        and n.dedup_key = 'project-active:' || project.id::text || ':' || recipient::text
    ) then
      insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (
        recipient, 'assignment',
        format('«%s» төсөл батлагдлаа. Танд оноосон ажлууд идэвхжлээ.', project.name),
        '/tasks?mine=1',
        'project-active:' || project.id::text || ':' || recipient::text
      );
    end if;
  end loop;

  perform public.admin_write_audit('project.approve', 'project', project.id, project.name);
  return jsonb_build_object('id', project.id, 'status', 'in_progress');
end;
$$;

revoke all on function public.rpc_project_approve(uuid) from public, anon;
grant execute on function public.rpc_project_approve(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Approval decisions notify collaborators as well as the primary assignee.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_decide_approval(
  p_approval_id uuid,
  p_action text,
  p_reason text default '',
  p_comment text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.approvals;
  t public.tasks;
  msg text;
  next_status public.approval_status;
  next_task public.task_status;
  recipient uuid;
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

  for recipient in
    select distinct x.user_id from (
      select t.primary_assignee_id as user_id
      union
      select tc.user_id from public.task_contributors tc where tc.task_id = t.id
    ) x
    where x.user_id is not null
  loop
    if recipient = t.primary_assignee_id then
      if not exists (
        select 1 from public.notifications n where n.dedup_key = 'decision:' || a.id::text
      ) then
        insert into public.notifications (recipient_id, kind, message, url, dedup_key)
        values (recipient, 'approval', msg, '/tasks?task=' || t.id::text, 'decision:' || a.id::text);
      end if;
    else
      if not exists (
        select 1 from public.notifications n
        where n.recipient_id = recipient
          and n.dedup_key = 'decision:' || a.id::text || ':' || recipient::text
      ) then
        insert into public.notifications (recipient_id, kind, message, url, dedup_key)
        values (
          recipient, 'approval', msg, '/tasks?task=' || t.id::text,
          'decision:' || a.id::text || ':' || recipient::text
        );
      end if;
    end if;
  end loop;

  perform public.admin_write_audit(
    case when p_action = 'approve' then 'task.approve' else 'task.request_revision' end,
    'task', t.id, left(t.title, 200)
  );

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

-- ---------------------------------------------------------------------------
-- Submission: honor per-task required deliverables.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_task_submit_review(
  p_task_id uuid,
  p_comment text default '',
  p_attachment_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  a public.approvals;
  mgr uuid;
  org uuid := public.current_org_id();
  ver int;
  sid uuid;
  aid uuid;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.can_view_project(t.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.is_task_assignee(t.id) and not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.status not in ('in_progress', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.checklist_items c
    where c.task_id = t.id and c.required and not c.is_done
  ) then
    raise exception 'checklist' using errcode = 'P0001';
  end if;
  if t.requires_deliverable and coalesce(array_length(p_attachment_ids, 1), 0) = 0 then
    raise exception 'deliverable_required' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks s
    where s.parent_id = t.id and coalesce(s.archived, false) = false and s.status <> 'done'
  ) then
    raise exception 'subtasks' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.approvals x where x.task_id = t.id and x.status = 'pending') then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  perform set_config('app.task_rpc', '1', true);
  update public.tasks set status = 'in_review' where id = t.id;
  insert into public.approvals (task_id, requested_by_id, comment, status)
  values (t.id, auth.uid(), coalesce(trim(p_comment), ''), 'pending')
  returning * into a;

  select coalesce(max(version_number), 0) + 1 into ver
  from public.deliverable_submissions
  where kind = 'task_review' and task_id = t.id;

  insert into public.deliverable_submissions (
    organization_id, kind, project_id, task_id, approval_id, version_number, note, created_by_id
  ) values (
    org, 'task_review', t.project_id, t.id, a.id, ver, coalesce(trim(p_comment), ''), auth.uid()
  ) returning id into sid;

  if p_attachment_ids is not null then
    foreach aid in array p_attachment_ids loop
      if not public.can_read_attachment(aid) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      update public.attachments
        set project_id = coalesce(project_id, t.project_id),
            task_id = coalesce(task_id, t.id),
            brand_id = coalesce(brand_id, (select brand_id from public.projects where id = t.project_id)),
            version = greatest(version, ver)
        where id = aid and organization_id = org and not archived;
      insert into public.deliverable_submission_attachments (submission_id, attachment_id)
      values (sid, aid)
      on conflict do nothing;
    end loop;
  end if;

  select primary_manager_id into mgr from public.projects where id = t.project_id;
  if mgr is not null then
    if not exists (
      select 1 from public.notifications n where n.dedup_key = 'review:' || a.id::text
    ) then
      insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (
        mgr, 'task_review', 'Шинэ хяналт: ' || left(t.title, 80),
        '/approvals', 'review:' || a.id::text
      );
    end if;
  end if;

  return jsonb_build_object(
    'approval_id', a.id,
    'submission_id', sid,
    'version_number', ver,
    'status', 'in_review'
  );
end;
$$;

revoke all on function public.rpc_task_submit_review(uuid, text, uuid[]) from public, anon;
grant execute on function public.rpc_task_submit_review(uuid, text, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Assignment people picker: searchable, with initials avatar and workload.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_project_assignment_people(
  p_project_id uuid default null,
  p_brand_id uuid default null,
  p_query text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_role text := public.current_role();
  brand uuid;
  org uuid := public.current_org_id();
begin
  if org is null or auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not (
    public.has_permission('task.assign')
    or public.has_permission('project.create')
    or actor_role = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_project_id is not null then
    select p.brand_id into brand
    from public.projects p
    where p.id = p_project_id and p.organization_id = org;
    if brand is null then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if not public.can_view_project(p_project_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  elsif p_brand_id is not null then
    brand := p_brand_id;
    if not exists (
      select 1 from public.brands b where b.id = brand and b.organization_id = org
    ) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  else
    raise exception 'validation' using errcode = '22023';
  end if;

  if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(brand) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return coalesce((
    with candidates as (
      select m.user_id as id, m.role, pr.first_name, pr.last_name, pr.email,
             coalesce(ep.position, '') as position,
             coalesce(ep.weekly_hours, 40) as weekly_hours,
             (
               p_project_id is not null and exists (
                 select 1 from public.project_members pm
                 where pm.project_id = p_project_id and pm.user_id = m.user_id
               )
             ) as is_member
      from public.memberships m
      join public.profiles pr on pr.id = m.user_id
      left join public.employee_profiles ep
        on ep.user_id = m.user_id and ep.organization_id = org
      where m.organization_id = org
        and m.status = 'active'
        and m.role <> 'client'
        and (
          exists (
            select 1 from public.brand_members bm
            where bm.brand_id = brand and bm.user_id = m.user_id
          )
          or not exists (select 1 from public.brand_members bm where bm.brand_id = brand)
          or m.role in ('manager', 'ceo', 'super_admin')
          or exists (
            select 1 from public.project_members pm
            where pm.project_id = p_project_id and pm.user_id = m.user_id
          )
        )
    ), filtered as (
      select c.*
      from candidates c
      where coalesce(trim(p_query), '') = ''
         or (coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) ilike '%' || trim(p_query) || '%'
         or coalesce(c.email, '') ilike '%' || trim(p_query) || '%'
    ), workload as (
      select t.primary_assignee_id as user_id,
             count(*) filter (where t.status <> 'done') as open_tasks,
             coalesce(sum(t.estimated_hours) filter (where t.status <> 'done'), 0) as open_hours
      from public.tasks t
      join public.projects p on p.id = t.project_id
      where p.organization_id = org
        and not p.archived
        and not coalesce(t.archived, false)
      group by t.primary_assignee_id
    )
    select jsonb_agg(jsonb_build_object(
      'id', f.id,
      'name', coalesce(
        nullif(trim(coalesce(f.first_name, '') || ' ' || coalesce(f.last_name, '')), ''),
        split_part(f.email, '@', 1)
      ),
      'avatar', left(upper(coalesce(nullif(trim(f.first_name), ''), f.email)), 1),
      'role', f.role,
      'position', f.position,
      'is_member', f.is_member,
      'open_tasks', coalesce(w.open_tasks, 0),
      'workload_percent', case
        when f.weekly_hours > 0
          then round(100.0 * coalesce(w.open_hours, 0) / f.weekly_hours)
        else 0
      end
    ) order by
      coalesce(nullif(trim(coalesce(f.first_name, '') || ' ' || coalesce(f.last_name, '')), ''), f.email),
      f.id)
    from filtered f
    left join workload w on w.user_id = f.id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_project_assignment_people(uuid, uuid, text) from public, anon;
grant execute on function public.rpc_project_assignment_people(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Assignment + workload summary for the manager pre-submit review and the CEO
-- approval overlay. Read-only; employees cannot call it.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_project_assignment_summary(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  project public.projects;
  brand_name text;
  today date := (timezone('Asia/Ulaanbaatar', now()))::date;
begin
  if auth.uid() is null or org is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into project
  from public.projects p
  where p.id = p_project_id and p.organization_id = org;
  if not found or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select b.name into brand_name from public.brands b where b.id = project.brand_id;

  return (
    with project_tasks as (
      select t.*, (t.due_date < today and t.status <> 'done') as overdue
      from public.tasks t
      where t.project_id = project.id
        and not coalesce(t.archived, false)
    ), project_people as (
      select pm.user_id,
             pm.project_role,
             pr.first_name,
             pr.last_name,
             pr.email,
             coalesce(
               nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
               pr.email
             ) as name,
             left(upper(coalesce(nullif(trim(pr.first_name), ''), pr.email)), 1) as avatar,
             m.role,
             coalesce(ep.position, '') as position,
             coalesce(ep.weekly_hours, 40) as weekly_hours
      from public.project_members pm
      join public.profiles pr on pr.id = pm.user_id
      join public.memberships m
        on m.user_id = pm.user_id and m.organization_id = project.organization_id
      left join public.employee_profiles ep
        on ep.user_id = pm.user_id and ep.organization_id = project.organization_id
      where pm.project_id = project.id
        and m.status = 'active'
        and m.role <> 'client'
    ), person_stats as (
      select pp.*,
        (select count(*) from project_tasks t where t.primary_assignee_id = pp.user_id) as task_count,
        (select count(*) from project_tasks t
          where t.primary_assignee_id = pp.user_id and t.status <> 'done') as open_count,
        (select count(*) from project_tasks t
          where t.primary_assignee_id = pp.user_id and t.status = 'done') as completed_count,
        (select count(*) from project_tasks t
          where t.primary_assignee_id = pp.user_id and t.overdue) as overdue_count,
        (select count(*) from project_tasks t
          where t.primary_assignee_id = pp.user_id and t.status = 'in_progress') as in_progress_count,
        (select count(*) from project_tasks t
          where t.primary_assignee_id = pp.user_id and t.status = 'in_review') as in_review_count,
        (select coalesce(sum(t.estimated_hours), 0) from project_tasks t
          where t.primary_assignee_id = pp.user_id and t.status <> 'done') as open_hours,
        (select count(*) from public.task_contributors tc
          join project_tasks t on t.id = tc.task_id
          where tc.user_id = pp.user_id) as collaborating_count
      from project_people pp
    ), unassigned_tasks as (
      select t.*
      from project_tasks t
      where t.primary_assignee_id is null
         or not exists (
           select 1 from project_people pp where pp.user_id = t.primary_assignee_id
         )
    )
    select jsonb_build_object(
      'project', jsonb_build_object(
        'id', project.id,
        'name', project.name,
        'status', project.status,
        'brand', brand_name,
        'description', project.description,
        'start_date', project.start_date,
        'due_date', project.due_date,
        'approved_at', project.approved_at,
        'primary_manager', (
          select jsonb_build_object(
            'id', pr.id,
            'name', coalesce(
              nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
              pr.email
            )
          )
          from public.profiles pr
          where pr.id = project.primary_manager_id
        ),
        'proposed_budget', case
          when public.is_manager()
            then coalesce((select pf.contract_amount from public.project_finances pf
                           where pf.project_id = project.id), 0)
          else null
        end
      ),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', ps.user_id,
          'name', ps.name,
          'avatar', ps.avatar,
          'role', ps.role,
          'position', ps.position,
          'project_role', ps.project_role,
          'task_count', ps.task_count,
          'collaborating_tasks', ps.collaborating_count,
          'open_tasks', ps.open_count,
          'completed_tasks', ps.completed_count,
          'overdue_tasks', ps.overdue_count,
          'in_progress_tasks', ps.in_progress_count,
          'in_review_tasks', ps.in_review_count,
          'open_hours', ps.open_hours,
          'workload_percent', case
            when ps.weekly_hours > 0 then round(100.0 * ps.open_hours / ps.weekly_hours)
            else 0
          end,
          'tasks', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', t.id,
              'title', t.title,
              'status', t.status,
              'priority', t.priority,
              'start_date', t.start_date,
              'due_date', t.due_date,
              'estimated_hours', t.estimated_hours,
              'overdue', t.overdue,
              'parent_id', t.parent_id,
              'requires_deliverable', t.requires_deliverable,
              'remaining_days', case
                when t.due_date is null then null else t.due_date - today
              end,
              'checklist_total', (select count(*) from public.checklist_items c where c.task_id = t.id),
              'checklist_done', (select count(*) from public.checklist_items c
                                 where c.task_id = t.id and c.is_done),
              'collaborators', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'id', cp.id,
                  'name', coalesce(
                    nullif(trim(coalesce(cp.first_name, '') || ' ' || coalesce(cp.last_name, '')), ''),
                    cp.email
                  ),
                  'avatar', left(upper(coalesce(nullif(trim(cp.first_name), ''), cp.email)), 1)
                ) order by cp.first_name, cp.last_name)
                from public.task_contributors tc
                join public.profiles cp on cp.id = tc.user_id
                where tc.task_id = t.id
              ), '[]'::jsonb)
            ) order by t.due_date nulls last, t.title)
            from project_tasks t
            where t.primary_assignee_id = ps.user_id
          ), '[]'::jsonb)
        ) order by ps.name, ps.user_id)
        from person_stats ps
        where ps.task_count > 0 or ps.collaborating_count > 0
      ), '[]'::jsonb),
      'unassigned', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', t.id,
          'title', t.title,
          'status', t.status,
          'priority', t.priority,
          'start_date', t.start_date,
          'due_date', t.due_date,
          'estimated_hours', t.estimated_hours,
          'overdue', t.overdue,
          'parent_id', t.parent_id,
          'requires_deliverable', t.requires_deliverable,
          'assignee_name', (
            select coalesce(
              nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
              pr.email
            )
            from public.profiles pr
            where pr.id = t.primary_assignee_id
          )
        ) order by t.due_date nulls last, t.title)
        from unassigned_tasks t
      ), '[]'::jsonb),
      'totals', jsonb_build_object(
        'people', (select count(*) from person_stats
                    where task_count > 0 or collaborating_count > 0),
        'tasks', (select count(*) from project_tasks),
        'assigned', (select count(*) from project_tasks where primary_assignee_id is not null),
        'unassigned', (select count(*) from unassigned_tasks),
        'completed', (select count(*) from project_tasks where status = 'done'),
        'outstanding', (select count(*) from project_tasks where status <> 'done'),
        'overdue', (select count(*) from project_tasks where overdue),
        'in_progress', (select count(*) from project_tasks where status = 'in_progress'),
        'in_review', (select count(*) from project_tasks where status = 'in_review'),
        'estimated_hours', (select coalesce(sum(estimated_hours), 0) from project_tasks),
        'open_hours', (select coalesce(sum(estimated_hours), 0) from project_tasks where status <> 'done'),
        'workload_percent', (
          select case
            when coalesce(sum(ps.weekly_hours), 0) > 0
              then round(100.0 * coalesce(sum(ps.open_hours), 0) / sum(ps.weekly_hours))
            else 0
          end
          from person_stats ps
          where ps.task_count > 0 or ps.collaborating_count > 0
        )
      ),
      'history', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'kind', e.kind,
          'task_id', e.task_id,
          'task_title', ht.title,
          'previous_assignee', (
            select coalesce(
              nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
              pr.email
            )
            from public.profiles pr
            where pr.id = e.previous_assignee_id
          ),
          'assignee', (
            select coalesce(
              nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
              pr.email
            )
            from public.profiles pr
            where pr.id = e.assignee_id
          ),
          'contributor', (
            select coalesce(
              nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
              pr.email
            )
            from public.profiles pr
            where pr.id = e.contributor_id
          ),
          'actor', (
            select coalesce(
              nullif(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''),
              pr.email
            )
            from public.profiles pr
            where pr.id = e.actor_id
          ),
          'note', e.note,
          'created_at', e.created_at
        ) order by e.created_at desc)
        from (
          select * from public.task_assignment_events ev
          where ev.project_id = project.id
          order by ev.created_at desc
          limit 200
        ) e
        join public.tasks ht on ht.id = e.task_id
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.rpc_project_assignment_summary(uuid) from public, anon;
grant execute on function public.rpc_project_assignment_summary(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Project intake: per-task description, priority, start, estimate, checklist,
-- required deliverable and collaborators.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_submit_project_intake(
  p_request_id uuid, p_draft_version bigint, p_project jsonb, p_tasks jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  brand_id uuid := (p_project->>'brand_id')::uuid;
  receipt public.project_intake_receipts;
  revision bigint;
  payload jsonb := jsonb_build_object('project', p_project, 'tasks', p_tasks);
  member_ids uuid[];
  task jsonb;
  created jsonb;
  project_id uuid;
  parent_id uuid;
  child_ids jsonb := '{}'::jsonb;
  collaborator jsonb;
  checklist jsonb;
begin
  if actor is null or org is null or not public.has_permission('project.create')
     or not public.can_manage_brand(brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_request_id is null or jsonb_typeof(p_project) is distinct from 'object'
     or jsonb_typeof(p_tasks) is distinct from 'array' or jsonb_array_length(p_tasks) > 100
     or octet_length(payload::text) > 100000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org::text || actor::text || ':project-intake', 0));
  select * into receipt from public.project_intake_receipts r
    where r.organization_id = org and r.owner_id = actor and r.request_id = p_request_id;
  if found then
    if receipt.payload is distinct from payload or not public.can_view_project(receipt.project_id) then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
    return jsonb_build_object('id', receipt.project_id);
  end if;
  select version into revision from public.project_intake_drafts d where d.organization_id = org and d.owner_id = actor;
  if coalesce(revision, 0) is distinct from p_draft_version then
    raise exception 'edit_conflict' using errcode = '40001';
  end if;

  select array_agg(distinct candidate::uuid) into member_ids from (
    select value as candidate
    from jsonb_array_elements_text(coalesce(p_project->'member_ids', '[]'::jsonb))
    union all
    select value->>'assignee_id'
    from jsonb_array_elements(p_tasks)
    union all
    select collab.value
    from jsonb_array_elements(p_tasks) task_row,
         jsonb_array_elements_text(
           case when jsonb_typeof(task_row->'collaborator_ids') = 'array'
                then task_row->'collaborator_ids' else '[]'::jsonb end
         ) collab
  ) expanded
  where candidate is not null and candidate <> '';

  created := public.rpc_create_project(
    brand_id, p_project->>'name', (p_project->>'primary_manager_id')::uuid,
    (p_project->>'start_date')::date, (p_project->>'due_date')::date, member_ids,
    nullif(p_project->>'contract_amount', '')::numeric, p_project->>'description'
  );
  project_id := (created->>'id')::uuid;
  for task in select value from jsonb_array_elements(p_tasks) loop
    if jsonb_typeof(task) <> 'object' or coalesce(task->>'key', '') = '' or child_ids ? (task->>'key') then
      raise exception 'validation' using errcode = '22023';
    end if;
    parent_id := (child_ids->>(task->>'parent_key'))::uuid;
    if task->>'parent_key' is not null and parent_id is null then
      raise exception 'invalid_subtask_parent' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.memberships m where m.organization_id = org
      and m.user_id = (task->>'assignee_id')::uuid and m.role = 'employee' and m.status = 'active'
    ) or (task->>'due_date')::date > (p_project->>'due_date')::date then
      raise exception 'validation' using errcode = '22023';
    end if;
    if jsonb_typeof(task->'collaborator_ids') = 'array' then
      for collaborator in select value from jsonb_array_elements(task->'collaborator_ids') loop
        if not exists (
          select 1 from public.memberships m where m.organization_id = org
          and m.user_id = (collaborator #>> '{}')::uuid and m.status = 'active' and m.role <> 'client'
        ) then
          raise exception 'validation' using errcode = '22023';
        end if;
      end loop;
    end if;
    checklist := case when jsonb_typeof(task->'checklist') = 'array' then task->'checklist' else null end;
    created := public.rpc_create_task_in_hierarchy(
      project_id,
      task->>'title',
      (task->>'due_date')::date,
      (task->>'assignee_id')::uuid,
      parent_id,
      coalesce(task->>'description', ''),
      coalesce(nullif(task->>'priority', ''), 'medium'),
      nullif(task->>'start_date', '')::date,
      coalesce(nullif(task->>'estimated_hours', '')::numeric, 0),
      case when jsonb_typeof(task->'collaborator_ids') = 'array'
           then array(select (value #>> '{}')::uuid from jsonb_array_elements(task->'collaborator_ids'))
           else null end,
      checklist,
      coalesce((task->>'requires_deliverable')::boolean, false)
    );
    child_ids := child_ids || jsonb_build_object(task->>'key', created->>'id');
  end loop;
  if coalesce(p_project#>>'{recurrence,frequency}', 'none') <> 'none' then
    perform public.rpc_set_project_recurrence(
      project_id, p_project#>>'{recurrence,frequency}', coalesce((p_project#>>'{recurrence,interval}')::int, 1),
      case when jsonb_typeof(p_project#>'{recurrence,byweekday}') = 'array' then
        array(select value::int from jsonb_array_elements_text(p_project#>'{recurrence,byweekday}')) else null end,
      (p_project#>>'{recurrence,endsOn}')::date, (p_project#>>'{recurrence,countLimit}')::int,
      coalesce(p_project#>>'{recurrence,timezone}', 'Asia/Ulaanbaatar'), true
    );
  end if;
  insert into public.project_intake_receipts values (org, actor, p_request_id, project_id, payload);
  delete from public.project_intake_drafts d where d.organization_id = org and d.owner_id = actor;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
  values (org, actor, 'project.create', 'project', project_id, 'Project and task intake submitted');
  return jsonb_build_object('id', project_id);
end;
$$;

revoke all on function public.rpc_submit_project_intake(uuid, bigint, jsonb, jsonb) from public, anon;
grant execute on function public.rpc_submit_project_intake(uuid, bigint, jsonb, jsonb) to authenticated;

comment on table public.task_assignment_events is
  'Append-only task assignment, collaborator and project-activation history.';
comment on function public.rpc_task_set_contributors(uuid, uuid[]) is
  'Replace a task''s collaborator set; enforces project membership and brand roster.';
comment on function public.rpc_project_assignment_people(uuid, uuid, text) is
  'Searchable assignment picker with initials avatar and current workload.';
comment on function public.rpc_project_assignment_summary(uuid) is
  'Manager/CEO assignment, workload, deadline and budget summary.';
