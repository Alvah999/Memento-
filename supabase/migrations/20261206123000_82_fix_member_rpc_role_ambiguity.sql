-- UP: Hotfix ambiguous `role` PL/pgSQL variable vs memberships.role in mig 80/81.
-- DOWN: re-apply prior mig 80/81 bodies.

-- UP: Central project membership + task reassignment for Manager workflows.
--     Brand-scoped actor gate; org-internal eligible pool; notify on assign/reassign.
-- DOWN: drop the four RPCs below; restore prior project_members_delete policy from mig 24/37.

-- Eligible internals for a project (or brand when creating): actor must manage brand (or SA/CEO).
create or replace function public.rpc_project_eligible_people(
  p_project_id uuid default null,
  p_brand_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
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
    select jsonb_agg(jsonb_build_object(
      'id', m.user_id,
      'name', trim(both from coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')),
      'role', m.role
    ) order by pr.first_name, pr.last_name)
    from public.memberships m
    join public.profiles pr on pr.id = m.user_id
    where m.organization_id = org
      and m.status = 'active'
      and m.role <> 'client'
      and (
        -- Brand roster when present; otherwise org internals for brands the actor manages.
        exists (
          select 1 from public.brand_members bm
          where bm.brand_id = brand and bm.user_id = m.user_id
        )
        or not exists (select 1 from public.brand_members bm where bm.brand_id = brand)
        or m.role in ('manager', 'ceo', 'super_admin')
      )
      and (
        p_project_id is null
        or not exists (
          select 1 from public.project_members pm
          where pm.project_id = p_project_id and pm.user_id = m.user_id
        )
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_project_eligible_people(uuid, uuid) from public, anon;
grant execute on function public.rpc_project_eligible_people(uuid, uuid) to authenticated;

create or replace function public.rpc_project_add_member(p_project_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  actor_role text := public.current_role();
  p public.projects;
  m public.memberships;
begin
  if not (
    public.has_permission('task.assign')
    or public.has_permission('project.create')
    or actor_role = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into m
  from public.memberships
  where organization_id = p.organization_id
    and user_id = p_user_id
    and status = 'active'
    and memberships.role <> 'client';
  if not found then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Cross-brand: when the brand has a roster, candidate must be on it (managers/CEO/SA exempt).
  if exists (select 1 from public.brand_members bm where bm.brand_id = p.brand_id)
     and m.role = 'employee'
     and not exists (
       select 1 from public.brand_members bm
       where bm.brand_id = p.brand_id and bm.user_id = p_user_id
     )
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.project_members (project_id, user_id, project_role)
  values (p.id, p_user_id, 'member')
  on conflict (project_id, user_id) do nothing;

  if not exists (
    select 1 from public.notifications n
    where n.recipient_id = p_user_id
      and n.dedup_key = 'project_member:' || p.id::text || ':' || p_user_id::text
  ) then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      p_user_id,
      'assignment',
      format('Танд «%s» төсөлд гишүүнээр нэмэгдлээ.', p.name),
      '/projects/' || p.id::text,
      'project_member:' || p.id::text || ':' || p_user_id::text
    );
  end if;

  return jsonb_build_object('project_id', p.id, 'user_id', p_user_id);
end;
$$;

revoke all on function public.rpc_project_add_member(uuid, uuid) from public, anon;
grant execute on function public.rpc_project_add_member(uuid, uuid) to authenticated;

create or replace function public.rpc_project_remove_member(p_project_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  actor_role text := public.current_role();
  p public.projects;
begin
  if not (
    public.has_permission('task.assign')
    or public.has_permission('project.create')
    or actor_role = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if actor_role not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.primary_manager_id is not null and p.primary_manager_id = p_user_id then
    raise exception 'validation' using errcode = '22023';
  end if;

  delete from public.project_members
  where project_id = p.id and user_id = p_user_id;

  return jsonb_build_object('project_id', p.id, 'user_id', p_user_id);
end;
$$;

revoke all on function public.rpc_project_remove_member(uuid, uuid) from public, anon;
grant execute on function public.rpc_project_remove_member(uuid, uuid) to authenticated;

-- Align DELETE RLS with INSERT permission keys + brand gate (managers with task.assign).
drop policy if exists project_members_delete on public.project_members;
create policy project_members_delete on public.project_members for delete to authenticated
  using (
    public.can_view_project(project_id)
    and (
      public.has_permission('task.assign')
      or public.has_permission('project.create')
      or public.current_role() = 'super_admin'
    )
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and (
          public.current_role() in ('super_admin', 'ceo')
          or public.can_manage_brand(p.brand_id)
        )
    )
  );

create or replace function public.rpc_task_reassign(p_task_id uuid, p_assignee_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  t public.tasks;
  p public.projects;
begin
  if not public.has_permission('task.assign') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into t from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into p from public.projects where id = t.project_id;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' or coalesce(t.archived, false) then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if public.current_role() not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = p.id and pm.user_id = p_assignee_id
  ) then
    raise exception 'not_member' using errcode = '22023';
  end if;

  update public.tasks
  set primary_assignee_id = p_assignee_id, updated_at = timezone('utc', now())
  where id = t.id;

  if not exists (
    select 1 from public.notifications n
    where n.recipient_id = p_assignee_id
      and n.dedup_key = 'assign:' || t.id::text || ':' || p_assignee_id::text
  ) then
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

comment on function public.rpc_project_eligible_people(uuid, uuid) is
  'Brand-scoped eligible internals for project membership pickers.';
comment on function public.rpc_project_add_member(uuid, uuid) is
  'Add org-internal member to a managed project; notifies assignee.';
comment on function public.rpc_project_remove_member(uuid, uuid) is
  'Remove non-primary project member from a managed project.';
comment on function public.rpc_task_reassign(uuid, uuid) is
  'Reassign task to a project member with notification.';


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
