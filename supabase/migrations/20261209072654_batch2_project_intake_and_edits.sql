create table public.project_intake_drafts (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  version bigint not null check (version > 0),
  payload jsonb not null,
  primary key (organization_id, owner_id)
);

create table public.project_intake_receipts (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  payload jsonb not null,
  primary key (organization_id, owner_id, request_id)
);

alter table public.project_intake_drafts enable row level security;
alter table public.project_intake_receipts enable row level security;
revoke all on public.project_intake_drafts, public.project_intake_receipts from public, anon, authenticated;
grant select on public.project_intake_drafts to authenticated;
create policy project_intake_owner_select on public.project_intake_drafts for select to authenticated
using (
  owner_id = auth.uid()
  and organization_id = public.current_org_id()
  and public.has_permission('project.create')
);

create function public.rpc_read_project_draft()
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('version', version, 'payload', payload)
  from public.project_intake_drafts
  where organization_id = public.current_org_id() and owner_id = auth.uid();
$$;

create function public.rpc_save_project_draft(p_payload jsonb, p_version bigint)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  revision bigint;
begin
  if actor is null or org is null or not public.has_permission('project.create') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text) > 100000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org::text || actor::text || ':project-intake', 0));
  select version into revision from public.project_intake_drafts where organization_id = org and owner_id = actor;
  revision := coalesce(revision, 0);
  if revision is distinct from p_version then
    raise exception 'edit_conflict' using errcode = '40001';
  end if;
  insert into public.project_intake_drafts (organization_id, owner_id, version, payload)
  values (org, actor, revision + 1, p_payload)
  on conflict (organization_id, owner_id) do update
    set version = excluded.version, payload = excluded.payload;
  return revision + 1;
end;
$$;

create function public.rpc_submit_project_intake(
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

  select array_agg(distinct member_id::uuid) into member_ids from (
    select value as member_id from jsonb_array_elements_text(coalesce(p_project->'member_ids', '[]'::jsonb))
    union all
    select value->>'assignee_id' from jsonb_array_elements(p_tasks)
  ) members where member_id is not null;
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
    created := public.rpc_create_task_in_hierarchy(
      project_id, task->>'title', (task->>'due_date')::date, (task->>'assignee_id')::uuid, parent_id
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

create function public.rpc_edit_project_field(p_project_id uuid, p_field text, p_value text, p_previous text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
begin
  select * into project from public.projects where id = p_project_id and organization_id = public.current_org_id() for update;
  if not found or not public.has_permission('project.schedule.update') or not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if project.archived or project.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if p_field = 'name' and length(trim(p_value)) between 1 and 200 then
    if project.name is distinct from p_previous then raise exception 'edit_conflict' using errcode = '40001'; end if;
    update public.projects set name = trim(p_value) where id = p_project_id;
  elsif p_field = 'description' and length(p_value) <= 4000 then
    if project.description is distinct from p_previous then raise exception 'edit_conflict' using errcode = '40001'; end if;
    update public.projects set description = p_value where id = p_project_id;
  else
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
  values (project.organization_id, auth.uid(), 'project.update', 'project', project.id, p_field);
end;
$$;

create function public.rpc_move_project_dates(
  p_project_id uuid, p_start date, p_due date, p_previous_start date, p_previous_due date
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
begin
  select * into project from public.projects where id = p_project_id and organization_id = public.current_org_id() for update;
  if not found or not public.has_permission('project.schedule.update') or not public.can_manage_brand(project.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if project.start_date is distinct from p_previous_start or project.due_date is distinct from p_previous_due then
    raise exception 'edit_conflict' using errcode = '40001';
  end if;
  if exists (
    select 1 from public.tasks t where t.project_id = project.id and not t.archived
      and (coalesce(t.start_date, t.due_date) < p_start or t.due_date > p_due)
  ) then
    raise exception 'schedule_conflict' using errcode = '22023';
  end if;
  return public.rpc_project_update_schedule(p_project_id, p_start, p_due);
end;
$$;

revoke all on function public.rpc_read_project_draft(), public.rpc_save_project_draft(jsonb, bigint),
  public.rpc_submit_project_intake(uuid, bigint, jsonb, jsonb),
  public.rpc_edit_project_field(uuid, text, text, text),
  public.rpc_move_project_dates(uuid, date, date, date, date) from public, anon;
grant execute on function public.rpc_read_project_draft(), public.rpc_save_project_draft(jsonb, bigint),
  public.rpc_submit_project_intake(uuid, bigint, jsonb, jsonb),
  public.rpc_edit_project_field(uuid, text, text, text),
  public.rpc_move_project_dates(uuid, date, date, date, date) to authenticated;

create function public.enforce_task_date_range()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
begin
  if new.start_date is not distinct from old.start_date and new.due_date is not distinct from old.due_date then
    return new;
  end if;
  select * into project from public.projects where id = new.project_id for share;
  if project.archived or project.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if new.due_date is null or new.start_date > new.due_date
     or coalesce(new.start_date, new.due_date) < project.start_date
     or new.due_date > project.due_date then
    raise exception 'schedule_conflict' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_task_date_range() from public, anon, authenticated;
create trigger validate_task_date_range before update of start_date, due_date on public.tasks
for each row execute function public.enforce_task_date_range();
