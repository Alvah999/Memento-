-- UP: Fail-close project INSERT to SECURITY DEFINER RPCs that set app.project_rpc.
--     Direct PostgREST inserts previously created planned projects without
--     finance seeding or CEO/SA project.pending notify (Bugbot: rpc_create_project bypass).
-- DOWN: restore projects_enforce_mutations INSERT sanitize branch from mig 51;
--       restore projects_insert policy from mig 37.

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
    -- Create only via rpc_create_project / recurrence RPCs (app.project_rpc=1).
    raise exception 'forbidden' using errcode = '42501';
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

revoke all on function public.projects_enforce_mutations() from public, anon, authenticated;

-- Belt-and-suspenders: PostgREST cannot satisfy app.project_rpc GUC.
drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated
  with check (
    coalesce(current_setting('app.project_rpc', true), '') = '1'
    and organization_id = public.current_org_id()
    and public.has_permission('project.create')
    and (
      public.current_role() = 'super_admin'
      or public.can_manage_brand(brand_id)
    )
  );

comment on function public.projects_enforce_mutations() is
  'Block direct project INSERT/UPDATE mutations unless app.project_rpc=1 (RPC path).';
