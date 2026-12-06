-- UP: Align project_members INSERT RLS with brand-scoped RPC/Django write path.
--     Direct PostgREST inserts previously only required can_view_project + task.assign,
--     bypassing can_manage_brand / brand roster / closed-project checks (Security HIGH).
--     SECURITY DEFINER RPCs (rpc_project_add_member, rpc_create_project, recurrence)
--     keep row_security = off and are unchanged.
-- DOWN: restore project_members_insert from mig 37.

create or replace function public.can_add_project_member(p_project_id uuid, p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
declare
  actor_role text := public.current_role();
  p public.projects;
  m public.memberships;
begin
  if p_project_id is null or p_user_id is null or public.current_org_id() is null then
    return false;
  end if;
  if not (
    public.has_permission('task.assign')
    or public.has_permission('project.create')
    or actor_role = 'super_admin'
  ) then
    return false;
  end if;

  select * into p from public.projects where id = p_project_id;
  if not found
     or p.organization_id <> public.current_org_id()
     or not public.can_view_project(p.id)
     or p.archived
     or p.status = 'done'
  then
    return false;
  end if;

  if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
    return false;
  end if;

  select * into m
  from public.memberships
  where organization_id = p.organization_id
    and user_id = p_user_id
    and status = 'active'
    and memberships.role <> 'client';
  if not found then
    return false;
  end if;

  if exists (select 1 from public.brand_members bm where bm.brand_id = p.brand_id)
     and m.role = 'employee'
     and not exists (
       select 1 from public.brand_members bm
       where bm.brand_id = p.brand_id and bm.user_id = p_user_id
     )
  then
    return false;
  end if;

  return true;
end;
$$;

revoke all on function public.can_add_project_member(uuid, uuid) from public, anon;
grant execute on function public.can_add_project_member(uuid, uuid) to authenticated;

drop policy if exists project_members_insert on public.project_members;
create policy project_members_insert on public.project_members for insert to authenticated
  with check (public.can_add_project_member(project_id, user_id));

comment on function public.can_add_project_member(uuid, uuid) is
  'Brand-scoped gate for project_members INSERT (parity with rpc_project_add_member).';
