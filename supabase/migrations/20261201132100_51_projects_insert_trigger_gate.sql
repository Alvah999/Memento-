-- UP: fire projects_enforce_mutations on INSERT; lock client inserts to planned + no forged gates

create or replace function public.projects_enforce_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bypass text := coalesce(current_setting('app.project_rpc', true), '');
begin
  if bypass = '1' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- Client/PostgREST create: only Pending (planned), no CEO approval or recurrence forgery.
    if new.recurrence_parent_id is not null
       or new.recurrence_rule_id is not null
       or new.recurrence_occurrence_date is not null
       or new.approved_at is not null
       or new.approved_by_id is not null
       or new.completed_at is not null
       or coalesce(new.status, 'planned') <> 'planned'
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    new.status := 'planned';
    new.completed_at := null;
    new.approved_at := null;
    new.approved_by_id := null;
    return new;
  end if;
  if new.brand_id is distinct from old.brand_id
     or new.organization_id is distinct from old.organization_id
     or new.status is distinct from old.status
     or new.completed_at is distinct from old.completed_at
     or new.archived is distinct from old.archived
     or new.primary_manager_id is distinct from old.primary_manager_id
     or new.created_by_id is distinct from old.created_by_id
     or new.recurrence_parent_id is distinct from old.recurrence_parent_id
     or new.recurrence_rule_id is distinct from old.recurrence_rule_id
     or new.recurrence_occurrence_date is distinct from old.recurrence_occurrence_date
     or new.approved_at is distinct from old.approved_at
     or new.approved_by_id is distinct from old.approved_by_id
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists projects_enforce_mutations on public.projects;
create trigger projects_enforce_mutations
  before insert or update on public.projects
  for each row execute function public.projects_enforce_mutations();

revoke all on function public.projects_enforce_mutations() from public, anon, authenticated;
