-- Batch 06.7: persistent project Kanban ordering within a status column.
-- Additive only. Status lifecycle remains on existing RPCs (CEO/RBAC/MFA unchanged).

alter table public.projects
  add column if not exists board_order integer not null default 0;

alter table public.projects
  drop constraint if exists projects_board_order_nonnegative;
alter table public.projects
  add constraint projects_board_order_nonnegative check (board_order >= 0);

comment on column public.projects.board_order is
  'Kanban within-column order (ascending). Distinct from lifecycle status.';

-- Seed stable defaults from due_date / name without rewriting status.
with ranked as (
  select id,
         row_number() over (
           partition by organization_id, status
           order by due_date nulls last, name, id
         ) - 1 as ord
  from public.projects
)
update public.projects p
set board_order = ranked.ord
from ranked
where p.id = ranked.id
  and p.board_order is distinct from ranked.ord;

create or replace function public.rpc_reorder_projects(
  p_ordered_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  expected_status public.project_status;
  row_count int;
begin
  if auth.uid() is null or org is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_ordered_ids is null or cardinality(p_ordered_ids) = 0 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if not (
    public.current_role() in ('super_admin', 'ceo', 'manager')
    or public.has_permission('project.schedule.update')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select p.status into expected_status
  from public.projects p
  where p.id = p_ordered_ids[1]
    and p.organization_id = org
    and not coalesce(p.archived, false);
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select count(*) into row_count
  from public.projects p
  where p.id = any (p_ordered_ids)
    and p.organization_id = org
    and p.status = expected_status
    and not coalesce(p.archived, false)
    and public.can_view_project(p.id);

  if row_count <> cardinality(p_ordered_ids) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform set_config('app.project_rpc', '1', true);

  update public.projects p
  set board_order = s.ord,
      updated_at = timezone('utc', now())
  from unnest(p_ordered_ids) with ordinality as s(id, ord)
  where p.id = s.id
    and p.organization_id = org
    and (p.board_order is distinct from (s.ord - 1));
end;
$$;

revoke all on function public.rpc_reorder_projects(uuid[]) from public, anon;
grant execute on function public.rpc_reorder_projects(uuid[]) to authenticated;

comment on function public.rpc_reorder_projects(uuid[]) is
  'Persist Kanban card order within one status column. Does not change status.';
