-- UP: Global dynamic RBAC — role_permissions matrix + has_permission + admin RPCs + rpc_me
-- DOWN: drop role_permissions and helpers; restore static rpc_me from migration 05

create table if not exists public.role_permissions (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role public.org_role not null,
  permission text not null,
  allowed boolean not null default false,
  updated_at timestamptz not null default timezone('utc', now()),
  updated_by uuid null references public.profiles(id) on delete set null,
  primary key (organization_id, role, permission),
  constraint role_permissions_editable_role
    check (role in ('ceo', 'manager', 'employee')),
  constraint role_permissions_key_format
    check (permission ~ '^[a-z]+(\.[a-z_]+)+$')
);

alter table public.role_permissions enable row level security;
revoke all on table public.role_permissions from anon, authenticated;

create index if not exists role_permissions_org_idx
  on public.role_permissions (organization_id);

-- Canonical permission catalog (seeded per org).
create or replace function public.rbac_permission_catalog()
returns text[]
language sql
immutable
as $$
  select array[
    'project.create',
    'project.schedule.update',
    'project.approve',
    'calendar.update',
    'project.recurrence.manage',
    'report.write',
    'report.approve',
    'task.assign'
  ];
$$;

revoke all on function public.rbac_permission_catalog() from public;
grant execute on function public.rbac_permission_catalog() to authenticated;

create or replace function public.rbac_default_allowed(p_role public.org_role, p_permission text)
returns boolean
language sql
immutable
as $$
  select case p_role
    when 'ceo' then p_permission in (
      'project.approve', 'calendar.update', 'report.write', 'report.approve', 'task.assign'
    )
    when 'manager' then p_permission in (
      'project.create', 'project.schedule.update', 'calendar.update',
      'project.recurrence.manage', 'report.write', 'report.approve', 'task.assign'
    )
    when 'employee' then p_permission in ('report.write')
    else false
  end;
$$;

revoke all on function public.rbac_default_allowed(public.org_role, text) from public;

create or replace function public.ensure_role_permissions(p_org uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.org_role;
  perm text;
begin
  foreach r in array array['ceo', 'manager', 'employee']::public.org_role[] loop
    foreach perm in array public.rbac_permission_catalog() loop
      insert into public.role_permissions (organization_id, role, permission, allowed)
      values (p_org, r, perm, public.rbac_default_allowed(r, perm))
      on conflict (organization_id, role, permission) do nothing;
    end loop;
  end loop;
end;
$$;

revoke all on function public.ensure_role_permissions(uuid) from public, anon, authenticated;

-- Seed every existing organization.
do $$
declare
  org record;
begin
  for org in select id from public.organizations loop
    perform public.ensure_role_permissions(org.id);
  end loop;
end;
$$;

create or replace function public.has_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  allowed boolean;
begin
  select * into m from public.current_membership();
  if m.user_id is null or m.status is distinct from 'active' then
    return false;
  end if;
  if m.role = 'super_admin' then
    return true;
  end if;
  if m.role = 'client' then
    return false;
  end if;
  if p_permission is null or p_permission = '' then
    return false;
  end if;

  perform public.ensure_role_permissions(m.organization_id);

  select rp.allowed into allowed
  from public.role_permissions rp
  where rp.organization_id = m.organization_id
    and rp.role = m.role
    and rp.permission = p_permission;

  if allowed is null then
    return public.rbac_default_allowed(m.role, p_permission);
  end if;
  return allowed;
end;
$$;

revoke all on function public.has_permission(text) from public;
grant execute on function public.has_permission(text) to authenticated;

create or replace function public.rpc_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  p public.profiles%rowtype;
  matrix jsonb := '{}'::jsonb;
  perm text;
begin
  select * into m from public.current_membership();
  if m.user_id is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select * into p from public.profiles where id = auth.uid();

  perform public.ensure_role_permissions(m.organization_id);

  foreach perm in array public.rbac_permission_catalog() loop
    matrix := matrix || jsonb_build_object(perm, public.has_permission(perm));
  end loop;

  return jsonb_build_object(
    'id', p.id,
    'email', p.email,
    'first_name', p.first_name,
    'last_name', p.last_name,
    'name', trim(both from concat(p.first_name, ' ', p.last_name)),
    'phone', p.phone,
    'role', m.role,
    'organization', (select jsonb_build_object(
      'id', o.id, 'name', o.name, 'currency', o.currency, 'timezone', o.timezone
    ) from public.organizations o where o.id = m.organization_id),
    'permissions', jsonb_build_object(
      'finance', m.role in ('super_admin', 'ceo', 'manager') or public.has_permission('report.write'),
      'approve', public.has_permission('project.approve') or public.has_permission('report.approve'),
      'manage', public.has_permission('project.create')
        or public.has_permission('project.schedule.update')
        or public.has_permission('task.assign')
        or public.has_permission('project.recurrence.manage'),
      'org_settings', m.role in ('super_admin', 'ceo'),
      'audit', m.role = 'super_admin',
      'client', m.role = 'client',
      'matrix', matrix
    )
  );
end;
$$;

revoke all on function public.rpc_me() from public, anon;
grant execute on function public.rpc_me() to authenticated;

create or replace function public.rpc_admin_get_role_permissions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
begin
  perform public.admin_require_super();
  perform public.ensure_role_permissions(org);
  return jsonb_build_object(
    'permissions', to_jsonb(public.rbac_permission_catalog()),
    'roles', jsonb_build_array('ceo', 'manager', 'employee'),
    'matrix', coalesce((
      select jsonb_object_agg(role::text, role_map)
      from (
        select rp.role,
          jsonb_object_agg(rp.permission, rp.allowed) as role_map
        from public.role_permissions rp
        where rp.organization_id = org
          and rp.role in ('ceo', 'manager', 'employee')
        group by rp.role
      ) x
    ), '{}'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_admin_get_role_permissions() from public, anon;
grant execute on function public.rpc_admin_get_role_permissions() to authenticated;

create or replace function public.rpc_admin_set_role_permissions(p_matrix jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  r text;
  perm text;
  allowed boolean;
  role_obj jsonb;
begin
  perform public.admin_require_super();
  perform public.ensure_role_permissions(org);

  if p_matrix is null or jsonb_typeof(p_matrix) <> 'object' then
    raise exception 'validation' using errcode = '22023';
  end if;

  for r in select * from jsonb_object_keys(p_matrix) loop
    if r not in ('ceo', 'manager', 'employee') then
      raise exception 'forbidden_role' using errcode = '42501';
    end if;
    role_obj := p_matrix -> r;
    if jsonb_typeof(role_obj) <> 'object' then
      raise exception 'validation' using errcode = '22023';
    end if;
    for perm in select * from jsonb_object_keys(role_obj) loop
      if not (perm = any (public.rbac_permission_catalog())) then
        raise exception 'unknown_permission' using errcode = '22023';
      end if;
      allowed := coalesce((role_obj ->> perm)::boolean, false);
      insert into public.role_permissions (organization_id, role, permission, allowed, updated_at, updated_by)
      values (org, r::public.org_role, perm, allowed, timezone('utc', now()), auth.uid())
      on conflict (organization_id, role, permission) do update
        set allowed = excluded.allowed,
            updated_at = excluded.updated_at,
            updated_by = excluded.updated_by;
    end loop;
  end loop;

  perform public.admin_write_audit('rbac_matrix_update', 'role_permissions', org, left(p_matrix::text, 500));
  return public.rpc_admin_get_role_permissions();
end;
$$;

revoke all on function public.rpc_admin_set_role_permissions(jsonb) from public, anon;
grant execute on function public.rpc_admin_set_role_permissions(jsonb) to authenticated;

create or replace function public.rpc_admin_reset_role_permissions()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  r public.org_role;
  perm text;
begin
  perform public.admin_require_super();
  foreach r in array array['ceo', 'manager', 'employee']::public.org_role[] loop
    foreach perm in array public.rbac_permission_catalog() loop
      insert into public.role_permissions (organization_id, role, permission, allowed, updated_at, updated_by)
      values (org, r, perm, public.rbac_default_allowed(r, perm), timezone('utc', now()), auth.uid())
      on conflict (organization_id, role, permission) do update
        set allowed = excluded.allowed,
            updated_at = excluded.updated_at,
            updated_by = excluded.updated_by;
    end loop;
  end loop;
  perform public.admin_write_audit('rbac_matrix_reset', 'role_permissions', org, 'defaults');
  return public.rpc_admin_get_role_permissions();
end;
$$;

revoke all on function public.rpc_admin_reset_role_permissions() from public, anon;
grant execute on function public.rpc_admin_reset_role_permissions() to authenticated;

-- Gate existing lifecycle RPCs on dynamic permissions (super_admin still passes via has_permission).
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
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  t public.tasks;
  hours numeric := coalesce(p_estimated_hours, 0);
begin
  if not (public.has_permission('task.assign') or public.has_permission('project.create')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if trim(coalesce(p_title, '')) = '' or p_due_date is null or p_assignee_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = p.id and pm.user_id = p_assignee_id
  ) then
    raise exception 'not_member' using errcode = '22023';
  end if;
  if hours < 0 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_due_date < p.start_date then
    raise exception 'validation' using errcode = '22023';
  end if;

  insert into public.tasks (
    project_id, title, description, priority, start_date, due_date,
    estimated_hours, primary_assignee_id, created_by_id, status
  ) values (
    p.id,
    trim(p_title),
    coalesce(p_description, ''),
    coalesce(nullif(p_priority, ''), 'medium')::public.priority_level,
    coalesce(p_start_date, p.start_date),
    p_due_date,
    hours,
    p_assignee_id,
    auth.uid(),
    'todo'
  )
  returning * into t;

  if not exists (
    select 1 from public.notifications n where n.dedup_key = 'assign:' || t.id::text
  ) then
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (
      p_assignee_id,
      'assignment',
      format('Танд «%s» ажил оноогдлоо.', t.title),
      '/tasks?task=' || t.id::text,
      'assign:' || t.id::text
    );
  end if;

  return jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status);
end;
$$;

revoke all on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric) from public, anon;
grant execute on function public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric) to authenticated;

create or replace function public.rpc_create_calendar_event(
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_project_id uuid default null,
  p_description text default ''
)
returns public.calendar_events
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.calendar_events;
  org uuid := public.current_org_id();
begin
  if not public.has_permission('calendar.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if org is null then
    raise exception 'no_organization' using errcode = 'P0001';
  end if;
  if trim(coalesce(p_title, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_ends_at <= p_starts_at then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_project_id is not null and not public.can_view_project(p_project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.calendar_events (
    organization_id, project_id, title, description, starts_at, ends_at, organizer_id
  ) values (
    org, p_project_id, trim(p_title), coalesce(p_description, ''), p_starts_at, p_ends_at, auth.uid()
  )
  returning * into row;
  return row;
end;
$$;

revoke all on function public.rpc_create_calendar_event(text, timestamptz, timestamptz, uuid, text) from public, anon;
grant execute on function public.rpc_create_calendar_event(text, timestamptz, timestamptz, uuid, text) to authenticated;
