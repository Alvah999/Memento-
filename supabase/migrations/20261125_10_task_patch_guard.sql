-- UP: Django TaskDetailView.patch parity — status/lifecycle via RPC only
-- DOWN: restore tasks_enforce_employee_patch from 08

create or replace function public.tasks_enforce_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.current_role();
begin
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
    -- Description-only (Django TaskDetailView.patch for employees).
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
    -- Assignees must already be project members.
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

drop trigger if exists tasks_enforce_employee_patch on public.tasks;
drop trigger if exists tasks_enforce_patch on public.tasks;
create trigger tasks_enforce_patch
  before update on public.tasks
  for each row execute function public.tasks_enforce_patch();
