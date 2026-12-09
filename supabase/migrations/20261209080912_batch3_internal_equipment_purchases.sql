create extension if not exists btree_gist with schema extensions;

create table public.equipment_assets (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  brand_id uuid not null references public.brands(id),
  name text not null check (length(trim(name)) between 1 and 160),
  created_by uuid not null references public.profiles(id),
  archived boolean not null default false,
  version bigint not null default 1
);

create table public.equipment_bookings (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  brand_id uuid not null references public.brands(id),
  project_id uuid not null references public.projects(id),
  requester_id uuid not null references public.profiles(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  cancelled_at timestamptz,
  version bigint not null default 1,
  check (starts_at < ends_at)
);

create table public.equipment_booking_items (
  booking_id uuid not null references public.equipment_bookings(id) on delete cascade,
  asset_id uuid not null references public.equipment_assets(id),
  period tstzrange not null,
  active boolean not null default true,
  primary key (booking_id, asset_id),
  exclude using gist (asset_id with =, period with &&) where (active)
);

alter table public.equipment_assets enable row level security;
alter table public.equipment_bookings enable row level security;
alter table public.equipment_booking_items enable row level security;
revoke all on public.equipment_assets, public.equipment_bookings,
  public.equipment_booking_items from public, anon, authenticated;

-- Return only the canonical project and retain its scope for every workspace mutation.
create function public.workspace_operational_project(p_project_id uuid)
returns public.projects language plpgsql stable security definer set search_path = ''
as $$
declare
  project public.projects;
begin
  select * into project from public.projects where id = p_project_id and organization_id = public.current_org_id();
  if not found or not public.is_internal() or not public.can_view_project(project.id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if project.archived or project.status = 'done' then raise exception 'closed' using errcode = 'P0001'; end if;
  return project;
end;
$$;
revoke all on function public.workspace_operational_project(uuid) from public, anon, authenticated;

create function public.rpc_equipment_workspace(p_brand_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
begin
  if org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    with visible_assets as (
      select id, brand_id, name, archived, version, public.can_manage_brand(brand_id) as can_edit
      from public.equipment_assets
      where organization_id = org and (p_brand_id is null or brand_id = p_brand_id) and public.can_view_brand(brand_id)
    ), visible_bookings as (
      select b.id, b.brand_id, b.project_id, b.starts_at, b.ends_at, b.cancelled_at, b.version,
             (b.requester_id = auth.uid() or public.can_manage_brand(b.brand_id)) as can_edit,
             coalesce((select jsonb_agg(a.id order by a.name, a.id) from public.equipment_booking_items i
               join visible_assets a on a.id = i.asset_id where i.booking_id = b.id),'[]'::jsonb) as assets
      from public.equipment_bookings b
      where b.organization_id = org and (p_brand_id is null or b.brand_id = p_brand_id)
        and public.can_view_brand(b.brand_id) and public.can_view_project(b.project_id)
    ), occupancy as (
      select i.asset_id, lower(i.period) as starts_at, upper(i.period) as ends_at
      from public.equipment_booking_items i join visible_assets a on a.id = i.asset_id
      where i.active and upper(i.period) >= now()
        and not exists (select 1 from visible_bookings b where b.id = i.booking_id)
    )
    select jsonb_build_object(
      'assets', coalesce((select jsonb_agg(to_jsonb(a) order by a.name, a.id) from visible_assets a), '[]'::jsonb),
      'bookings', coalesce((select jsonb_agg(to_jsonb(b) order by b.starts_at desc, b.id) from visible_bookings b), '[]'::jsonb),
      'occupancy', coalesce((select jsonb_agg(to_jsonb(o) order by o.starts_at) from occupancy o), '[]'::jsonb)
    )
  );
end;
$$;

create function public.rpc_save_equipment_asset(p_id uuid, p_brand_id uuid, p_name text, p_version bigint default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  row public.equipment_assets;
begin
  if org is null or not public.is_internal() or not public.can_manage_brand(p_brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null or length(trim(coalesce(p_name, ''))) not between 1 and 160 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_version is null then
    insert into public.equipment_assets (id, organization_id, brand_id, name, created_by)
      values (p_id, org, p_brand_id, trim(p_name), auth.uid()) on conflict do nothing;
    if found then
      insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
      values (org, auth.uid(), 'equipment.create', 'equipment_asset', p_id, trim(p_name));
    else
      select * into row from public.equipment_assets where id = p_id and organization_id = org and brand_id = p_brand_id;
      if not found or row.created_by <> auth.uid() or row.name <> trim(p_name) then
        raise exception 'edit_conflict' using errcode = '40001';
      end if;
    end if;
  else
    update public.equipment_assets set name = trim(p_name), version = version + 1
      where id = p_id and organization_id = org and brand_id = p_brand_id and version = p_version and not archived;
    if not found then raise exception 'edit_conflict' using errcode = '40001'; end if;
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (org, auth.uid(), 'equipment.rename', 'equipment_asset', p_id, trim(p_name));
  end if;
  return p_id;
end;
$$;

create function public.rpc_book_equipment(
  p_id uuid, p_project_id uuid, p_asset_ids uuid[], p_start timestamptz, p_end timestamptz
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects := public.workspace_operational_project(p_project_id);
  booking public.equipment_bookings;
  assets uuid[];
begin
  if p_id is null or p_start is null or p_end is null or p_end <= p_start then
    raise exception 'validation' using errcode = '22023';
  end if;
  select array_agg(distinct id order by id) into assets from unnest(p_asset_ids) id where id is not null;
  if coalesce(cardinality(assets), 0) not between 1 and 25 then raise exception 'validation' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text || ':equipment', 0));
  select * into booking from public.equipment_bookings where id = p_id;
  if found then
    if booking.requester_id <> auth.uid() or booking.project_id <> p_project_id or booking.starts_at <> p_start
       or booking.ends_at <> p_end or booking.cancelled_at is not null
       or assets is distinct from (select array_agg(asset_id order by asset_id) from public.equipment_booking_items where booking_id = p_id) then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
    return p_id;
  end if;
  if exists (
    select 1 from unnest(assets) a(id) where not exists (
      select 1 from public.equipment_assets e where e.id = a.id and e.organization_id = project.organization_id
        and e.brand_id = project.brand_id and not e.archived
    )
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.equipment_bookings (id, organization_id, brand_id, project_id, requester_id, starts_at, ends_at)
    values (p_id, project.organization_id, project.brand_id, project.id, auth.uid(), p_start, p_end);
  insert into public.equipment_booking_items (booking_id, asset_id, period)
    select p_id, id, tstzrange(p_start, p_end, '[)') from unnest(assets) id order by id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (project.organization_id, auth.uid(), 'equipment.book', 'equipment_booking', p_id, project.name);
  return p_id;
end;
$$;

create function public.rpc_change_equipment_booking(
  p_id uuid, p_version bigint, p_start timestamptz default null, p_end timestamptz default null, p_cancel boolean default false
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  booking public.equipment_bookings;
begin
  select * into booking from public.equipment_bookings b
    where b.id = p_id and b.organization_id = public.current_org_id() for update;
  if not found or (booking.requester_id <> auth.uid() and not public.can_manage_brand(booking.brand_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.workspace_operational_project(booking.project_id);
  if booking.cancelled_at is not null and p_cancel then return; end if;
  if booking.cancelled_at is not null or booking.version is distinct from p_version then
    raise exception 'edit_conflict' using errcode = '40001';
  end if;
  if p_cancel then
    update public.equipment_booking_items set active = false where booking_id = p_id;
    update public.equipment_bookings set cancelled_at = now(), version = version + 1 where id = p_id;
  else
    if p_start is null or p_end is null or p_end <= p_start then raise exception 'validation' using errcode = '22023'; end if;
    update public.equipment_booking_items set period = tstzrange(p_start, p_end, '[)') where booking_id = p_id;
    update public.equipment_bookings set starts_at = p_start, ends_at = p_end, version = version + 1 where id = p_id;
  end if;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (booking.organization_id, auth.uid(), case when p_cancel then 'equipment.cancel' else 'equipment.reschedule' end,
            'equipment_booking', p_id, '');
end;
$$;

revoke all on function public.rpc_equipment_workspace(uuid), public.rpc_save_equipment_asset(uuid, uuid, text, bigint),
  public.rpc_book_equipment(uuid, uuid, uuid[], timestamptz, timestamptz),
  public.rpc_change_equipment_booking(uuid, bigint, timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.rpc_equipment_workspace(uuid), public.rpc_save_equipment_asset(uuid, uuid, text, bigint),
  public.rpc_book_equipment(uuid, uuid, uuid[], timestamptz, timestamptz),
  public.rpc_change_equipment_booking(uuid, bigint, timestamptz, timestamptz, boolean) to authenticated;
