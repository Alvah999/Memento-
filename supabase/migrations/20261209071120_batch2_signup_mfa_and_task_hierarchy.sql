-- Existing registration requests retain their current approval contract.
alter table public.registration_requests
  add column requires_signup_mfa boolean not null default false;
alter table public.registration_requests
  alter column requires_signup_mfa set default true;

create function public.enforce_signup_mfa_on_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved'
     and old.status <> 'approved'
     and old.requires_signup_mfa
     and not exists (
       select 1 from auth.mfa_factors f
       where f.user_id = old.user_id and f.factor_type = 'totp' and f.status = 'verified'
     ) then
    raise exception 'signup_authenticator_required' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_signup_mfa_on_approval() from public, anon, authenticated;
create trigger enforce_signup_mfa_on_approval
before update on public.registration_requests
for each row execute function public.enforce_signup_mfa_on_approval();

-- Apply the hierarchy invariant to both RPC and direct RLS-authorized inserts.
create function public.validate_subtask_parent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is not null and not exists (
    select 1 from public.tasks t
    where t.id = new.parent_id
      and t.project_id = new.project_id
      and t.id <> new.id
      and not t.archived
      and t.status not in ('done', 'in_review')
  ) then
    raise exception 'invalid_subtask_parent' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_subtask_parent() from public, anon, authenticated;
create trigger validate_subtask_parent
before insert on public.tasks
for each row execute function public.validate_subtask_parent();

create function public.rpc_create_task_in_hierarchy(
  p_project_id uuid,
  p_title text,
  p_due_date date,
  p_assignee_id uuid,
  p_parent_id uuid,
  p_description text default '',
  p_priority text default 'medium',
  p_start_date date default null,
  p_estimated_hours numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  project public.projects;
  task public.tasks;
  hours numeric := coalesce(p_estimated_hours, 0);
  actor_role text := public.current_role();
  start_day date;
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
     or hours < 0 or p_due_date < project.start_date or p_due_date < start_day then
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
    estimated_hours, primary_assignee_id, created_by_id, status
  ) values (
    project.id, p_parent_id, trim(p_title), coalesce(p_description, ''),
    coalesce(nullif(p_priority, ''), 'medium')::public.priority_level, start_day, p_due_date,
    hours, p_assignee_id, auth.uid(), 'todo'
  ) returning * into task;

  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  values (
    p_assignee_id, 'assignment', format('Танд «%s» ажил оноогдлоо.', task.title),
    '/tasks?task=' || task.id::text, 'assign:' || task.id::text
  ) on conflict do nothing;

  return jsonb_build_object('id', task.id, 'title', task.title, 'status', task.status);
end;
$$;

revoke all on function public.rpc_create_task_in_hierarchy(uuid, text, date, uuid, uuid, text, text, date, numeric)
  from public, anon;
grant execute on function public.rpc_create_task_in_hierarchy(uuid, text, date, uuid, uuid, text, text, date, numeric)
  to authenticated;

-- Keep the existing entry point and grants for deployed callers.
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
