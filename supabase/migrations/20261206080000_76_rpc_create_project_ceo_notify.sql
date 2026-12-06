-- UP: Atomic project create for managers (finance + members + CEO notify).
--     Direct PostgREST project_finances INSERT is intentionally SELECT-only;
--     create must go through this SECURITY DEFINER RPC (API map create_project).
--     Brand INSERT restricted to Super Admin (authorization contract).
-- DOWN: drop function public.rpc_create_project(...);
--       restore brands_insert with is_manager() check.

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
  contract numeric(18, 2) := greatest(coalesce(p_contract_amount, 0), 0);
  clean_name text := left(trim(both from coalesce(p_name, '')), 200);
  clean_desc text := left(trim(both from coalesce(p_description, '')), 4000);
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

  -- Primary manager must be an active internal org member.
  if not exists (
    select 1 from public.memberships m
    where m.user_id = p_primary_manager_id
      and m.organization_id = org
      and m.status = 'active'
      and m.role <> 'client'
  ) then
    raise exception 'validation' using errcode = '22023';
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
      if exists (
        select 1 from public.memberships m
        where m.user_id = member_id
          and m.organization_id = org
          and m.status = 'active'
          and m.role <> 'client'
      ) then
        insert into public.project_members as pm (project_id, user_id, project_role)
        values (new_id, member_id, 'member')
        on conflict (project_id, user_id) do nothing;
      end if;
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

comment on function public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text) is
  'Create planned project in assigned brand; notify CEO/SA. Requires project.create.';

-- Brands: Super Admin / CEO only (Django BrandListView parity). Managers create projects, not brands.
drop policy if exists brands_insert on public.brands;
create policy brands_insert on public.brands for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.current_role() in ('super_admin', 'ceo')
  );

create or replace function public.rpc_create_brand(
  p_name text,
  p_description text default '',
  p_color text default '#7148D8',
  p_client_name text default '',
  p_contact_email text default '',
  p_contact_phone text default '',
  p_primary_manager_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  org uuid := public.current_org_id();
  role text := public.current_role();
  mgr uuid := coalesce(p_primary_manager_id, auth.uid());
  b public.brands;
begin
  if org is null or role is null or role not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.brands (
    organization_id, name, description, color,
    client_name, contact_email, contact_phone,
    primary_manager_id, created_by_id, status
  ) values (
    org, trim(p_name), coalesce(p_description,''), coalesce(nullif(trim(p_color),''), '#7148D8'),
    coalesce(p_client_name,''), coalesce(p_contact_email,''), coalesce(p_contact_phone,''),
    mgr, auth.uid(), 'active'
  ) returning * into b;
  insert into public.brand_members (brand_id, user_id)
  values (b.id, mgr)
  on conflict do nothing;
  return jsonb_build_object('id', b.id, 'name', b.name);
end;
$$;

revoke all on function public.rpc_create_brand(text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.rpc_create_brand(text, text, text, text, text, text, uuid) to authenticated;
