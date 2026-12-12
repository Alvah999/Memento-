-- Batch 06.6: proposed project expense budget is not contract revenue.
-- Existing project_finances rows keep contract_amount and gain expense_budget 0.

alter table public.project_finances
  add column if not exists expense_budget numeric(18,2) not null default 0;

alter table public.project_finances
  drop constraint if exists project_finances_expense_budget_nonnegative;
alter table public.project_finances
  add constraint project_finances_expense_budget_nonnegative check (expense_budget >= 0);

comment on column public.project_finances.expense_budget is
  'Manager-proposed project expense budget in MNT. Distinct from contract_amount.';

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
            then coalesce((select pf.expense_budget from public.project_finances pf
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

  if coalesce(p_project->>'expense_budget', '') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    raise exception 'validation' using errcode = '22023';
  end if;

  created := public.rpc_create_project(
    brand_id, p_project->>'name', (p_project->>'primary_manager_id')::uuid,
    (p_project->>'start_date')::date, (p_project->>'due_date')::date, member_ids,
    nullif(p_project->>'contract_amount', '')::numeric, p_project->>'description'
  );
  project_id := (created->>'id')::uuid;
  update public.project_finances pf
     set expense_budget = (p_project->>'expense_budget')::numeric
   where pf.project_id = (created->>'id')::uuid;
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

-- Reject a project date change that would leave an existing task outside the
-- project, and do not rewrite those task dates.
create or replace function public.rpc_project_update_schedule(
  p_project_id uuid,
  p_start_date date,
  p_due_date date
)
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
  if p_start_date is null or p_due_date is null or p_due_date < p_start_date then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks t
    where t.project_id = p.id and not t.archived
      and (
        (t.due_date is not null and (t.due_date < p_start_date or t.due_date > p_due_date))
        or (t.start_date is not null and (t.start_date < p_start_date or t.start_date > p_due_date))
      )
  ) then
    raise exception 'task_outside_project' using errcode = '22023';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set start_date = p_start_date, due_date = p_due_date, updated_at = timezone('utc', now())
    where id = p.id;
  return jsonb_build_object('id', p.id, 'start_date', p_start_date, 'due_date', p_due_date);
end;
$$;

revoke all on function public.rpc_project_update_schedule(uuid, date, date) from public, anon;
grant execute on function public.rpc_project_update_schedule(uuid, date, date) to authenticated;

create or replace function public.guard_task_schedule_bounds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  proj public.projects;
begin
  if tg_op = 'UPDATE'
     and new.start_date is not distinct from old.start_date
     and new.due_date is not distinct from old.due_date then
    return new;
  end if;
  select * into proj from public.projects where id = new.project_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if new.start_date is not null and new.due_date is not null and new.start_date > new.due_date then
    raise exception 'validation' using errcode = '22023';
  end if;
  if new.due_date is not null and (new.due_date < proj.start_date or new.due_date > proj.due_date) then
    raise exception 'task_outside_project' using errcode = '22023';
  end if;
  if new.start_date is not null and (new.start_date < proj.start_date or new.start_date > proj.due_date) then
    raise exception 'task_outside_project' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_task_schedule_bounds on public.tasks;
create trigger guard_task_schedule_bounds
  before insert or update of start_date, due_date on public.tasks
  for each row execute function public.guard_task_schedule_bounds();

revoke all on function public.guard_task_schedule_bounds() from public, anon, authenticated;
