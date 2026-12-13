create table public.dashboard_notes (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(body) <= 12000),
  version bigint not null check (version > 0),
  primary key (organization_id, owner_id)
);

alter table public.dashboard_notes enable row level security;
revoke all on public.dashboard_notes from public, anon, authenticated;
grant select on public.dashboard_notes to authenticated;
create policy dashboard_notes_owner on public.dashboard_notes for select to authenticated
using (organization_id = public.current_org_id() and owner_id = auth.uid() and public.is_internal());

create function public.rpc_dashboard_note()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('body', body, 'version', version)
  from public.dashboard_notes
  where organization_id = public.current_org_id() and owner_id = auth.uid();
$$;

create function public.rpc_save_dashboard_note(p_body text, p_version bigint)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  actor uuid := auth.uid();
  current_version bigint;
begin
  if org is null or actor is null or not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_body is null or length(p_body) > 12000 then raise exception 'validation' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org::text || actor::text || ':dashboard-note', 0));
  select version into current_version from public.dashboard_notes where organization_id = org and owner_id = actor;
  current_version := coalesce(current_version, 0);
  if current_version is distinct from p_version then raise exception 'edit_conflict' using errcode = '40001'; end if;
  insert into public.dashboard_notes (organization_id, owner_id, body, version)
    values (org, actor, p_body, current_version + 1)
    on conflict (organization_id, owner_id) do update set body = excluded.body, version = excluded.version;
  return current_version + 1;
end;
$$;

-- Directory projection only. Full employee profiles and account details retain their current policies.
create function public.rpc_workspace_directory()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  actor uuid := auth.uid();
  executive boolean := public.current_role() in ('super_admin', 'ceo');
begin
  if org is null or actor is null or not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    with visible_brands as (
      select id, name, primary_manager_id from public.brands
      where organization_id = org and public.can_view_brand(id)
    ), affiliations as (
      select bm.user_id, b.name from public.brand_members bm join visible_brands b on b.id = bm.brand_id
      union
      select b.primary_manager_id, b.name from visible_brands b where b.primary_manager_id is not null
      union
      select pm.user_id, b.name from public.project_members pm
      join public.projects p on p.id = pm.project_id join visible_brands b on b.id = p.brand_id
      where p.organization_id = org and not p.archived and public.can_view_project(p.id)
    ), brand_names as (
      select user_id, jsonb_agg(name order by name) as brands from affiliations group by user_id
    ), task_counts as (
      select t.primary_assignee_id as user_id, count(*) as open_tasks
      from public.tasks t join public.projects p on p.id = t.project_id
      where p.organization_id = org and not p.archived and not t.archived and t.parent_id is null
        and t.status <> 'done' and public.can_view_project(p.id)
      group by t.primary_assignee_id
    ), directory as (
      select m.user_id as id,
             concat_ws(' ', nullif(trim(p.first_name), ''), nullif(trim(p.last_name), '')) as name,
             coalesce(e.position, '') as position, m.role, coalesce(b.brands, '[]'::jsonb) as brands,
             coalesce(t.open_tasks, 0) as open_tasks
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      left join public.employee_profiles e on e.user_id = m.user_id and e.organization_id = org
      left join brand_names b on b.user_id = m.user_id
      left join task_counts t on t.user_id = m.user_id
      where m.organization_id = org and m.status = 'active' and m.role <> 'client' and p.is_active
        and (executive or m.user_id = actor or b.user_id is not null)
    )
    select coalesce(jsonb_agg(to_jsonb(directory) order by name, id), '[]'::jsonb) from directory
  );
end;
$$;

revoke all on function public.rpc_dashboard_note(), public.rpc_save_dashboard_note(text, bigint),
  public.rpc_workspace_directory() from public, anon;
grant execute on function public.rpc_dashboard_note(), public.rpc_save_dashboard_note(text, bigint),
  public.rpc_workspace_directory() to authenticated;
