-- UP: Close table-vs-RPC brand gaps for task reassignment and project create members.
--     1) tasks_enforce_patch: primary_assignee changes require can_manage_brand + open project
--        (parity with rpc_task_reassign).
--     2) rpc_create_project: employee p_member_ids must pass brand roster when roster exists
--        (parity with rpc_project_add_member / can_add_project_member).
-- DOWN: restore tasks_enforce_patch from mig 41; restore rpc_create_project from mig 76.

create or replace function public.tasks_enforce_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.current_role();
  p public.projects;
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

  if role = 'client' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Reassignment: task.assign + brand manage + open project (rpc_task_reassign parity).
  if new.primary_assignee_id is distinct from old.primary_assignee_id then
    if not public.has_permission('task.assign') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select * into p from public.projects where id = new.project_id;
    if not found
       or p.organization_id is distinct from public.current_org_id()
       or not public.can_view_project(p.id)
    then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if p.archived or p.status = 'done' or coalesce(new.archived, false) then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    if role not in ('super_admin', 'ceo') and not public.can_manage_brand(p.brand_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if new.primary_assignee_id is not null
       and not exists (
         select 1 from public.project_members pm
         where pm.project_id = new.project_id and pm.user_id = new.primary_assignee_id
       )
    then
      raise exception 'not_member' using errcode = '22023';
    end if;
  end if;

  -- Schedule / estimate edits require project.schedule.update.
  if new.due_date is distinct from old.due_date
     or new.start_date is distinct from old.start_date
     or new.estimated_hours is distinct from old.estimated_hours
  then
    if not public.has_permission('project.schedule.update') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Title/priority: managers with assign or schedule, or super_admin via has_permission any manage key.
  if new.title is distinct from old.title
     or new.priority is distinct from old.priority
  then
    if not (
      public.has_permission('task.assign')
      or public.has_permission('project.schedule.update')
      or public.is_task_assignee(old.id)
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    -- Assignees may not rename/reprioritize; only privileged roles.
    if public.is_task_assignee(old.id)
       and not (
         public.has_permission('task.assign')
         or public.has_permission('project.schedule.update')
       )
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Description-only remains allowed for assignees without elevate perms.
  if new.description is distinct from old.description
     and not (
       public.has_permission('task.assign')
       or public.has_permission('project.schedule.update')
       or public.is_task_assignee(old.id)
     )
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.rpc_create_project(
  p_brand_id uuid,
  p_name text,
  p_primary_manager_id uuid,
  p_start_date date,
  p_due_date date,
  p_member_ids uuid[] default '{}'::uuid[],
  p_contract_amount numeric default 0,
  p_description text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  r text := public.current_role();
  brand public.brands%rowtype;
  new_id uuid;
  member_id uuid;
  member_role text;
  contract numeric(18, 2) := greatest(coalesce(p_contract_amount, 0), 0);
  clean_name text := left(trim(both from coalesce(p_name, '')), 200);
  clean_desc text := left(trim(both from coalesce(p_description, '')), 4000);
  has_roster boolean;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if org is null then
    raise exception 'no_organization' using errcode = 'P0001';
  end if;
  if not public.has_permission('project.create') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if clean_name = '' or p_brand_id is null or p_primary_manager_id is null
     or p_start_date is null or p_due_date is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_due_date < p_start_date then
    raise exception 'validation' using errcode = '22023';
  end if;

  select * into brand
  from public.brands
  where id = p_brand_id and organization_id = org
  for share;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if brand.status in ('paused', 'completed', 'archived') then
    raise exception 'brand_closed' using errcode = 'P0001';
  end if;
  if r <> 'super_admin' and not public.can_manage_brand(brand.id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  has_roster := exists (select 1 from public.brand_members bm where bm.brand_id = brand.id);

  -- Primary manager must be an active internal org member.
  select m.role::text into member_role
  from public.memberships m
  where m.user_id = p_primary_manager_id
    and m.organization_id = org
    and m.status = 'active'
    and m.role <> 'client';
  if not found then
    raise exception 'validation' using errcode = '22023';
  end if;
  if has_roster
     and member_role = 'employee'
     and not exists (
       select 1 from public.brand_members bm
       where bm.brand_id = brand.id and bm.user_id = p_primary_manager_id
     )
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform set_config('app.project_rpc', '1', true);

  insert into public.projects (
    organization_id, brand_id, name, description, status, priority,
    start_date, due_date, primary_manager_id, created_by_id
  ) values (
    org, brand.id, clean_name, clean_desc, 'planned', 'medium',
    p_start_date, p_due_date, p_primary_manager_id, auth.uid()
  )
  returning id into new_id;

  insert into public.project_members as pm (project_id, user_id, project_role)
  values (new_id, p_primary_manager_id, 'manager')
  on conflict (project_id, user_id) do update
    set project_role = excluded.project_role;

  if p_member_ids is not null then
    foreach member_id in array p_member_ids loop
      if member_id is null or member_id = p_primary_manager_id then
        continue;
      end if;
      select m.role::text into member_role
      from public.memberships m
      where m.user_id = member_id
        and m.organization_id = org
        and m.status = 'active'
        and m.role <> 'client';
      if not found then
        continue;
      end if;
      -- Brand roster gate for employees (parity with can_add_project_member).
      if has_roster
         and member_role = 'employee'
         and not exists (
           select 1 from public.brand_members bm
           where bm.brand_id = brand.id and bm.user_id = member_id
         )
      then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      insert into public.project_members as pm (project_id, user_id, project_role)
      values (new_id, member_id, 'member')
      on conflict (project_id, user_id) do nothing;
    end loop;
  end if;

  insert into public.project_finances as pf (project_id, contract_amount)
  values (new_id, round(contract, 2))
  on conflict (project_id) do update
    set contract_amount = excluded.contract_amount;

  -- CEO / Super Admin inbox: pending project approval request.
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select
    m.user_id,
    'project.pending',
    left(format('Шинэ төсөл батлах хүсэлт: %s', clean_name), 300),
    format('/projects/%s', new_id),
    format('project.pending:%s:%s', new_id, m.user_id)
  from public.memberships m
  where m.organization_id = org
    and m.status = 'active'
    and m.role in ('ceo', 'super_admin')
    and m.user_id is distinct from auth.uid()
    and not exists (
      select 1 from public.notifications n
      where n.recipient_id = m.user_id
        and n.dedup_key = format('project.pending:%s:%s', new_id, m.user_id)
    );

  perform public.admin_write_audit('project.create', 'project', new_id, clean_name);

  return jsonb_build_object('id', new_id, 'status', 'planned');
end;
$$;

revoke all on function public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)
  from public, anon;
grant execute on function public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)
  to authenticated;

comment on function public.tasks_enforce_patch() is
  'Task PATCH guard: assignee changes require brand manage + open project (RPC parity).';
comment on function public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text) is
  'Create planned project; brand-roster gate on employee members; notify CEO/SA.';
