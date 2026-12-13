-- Phase 4: equipment asset metadata (category, purpose, serial number, registration, value).
-- Additive columns; existing rows keep nulls until edited.

alter table public.equipment_assets
  add column category text check (category is null or length(category) between 1 and 80),
  add column purpose text check (purpose is null or length(purpose) between 1 and 500),
  add column serial_number text check (serial_number is null or length(serial_number) between 1 and 120),
  add column registration_number text check (registration_number is null or length(registration_number) between 1 and 120),
  add column value numeric check (value is null or value >= 0);

create or replace function public.rpc_equipment_workspace(p_brand_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
begin
  if org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    with visible_assets as (
      select id, brand_id, name, category, purpose, serial_number, registration_number, value,
             archived, version, public.can_manage_brand(brand_id) as can_edit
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

drop function public.rpc_save_equipment_asset(uuid, uuid, text, bigint);

create function public.rpc_save_equipment_asset(
  p_id uuid, p_brand_id uuid, p_name text,
  p_category text default null, p_purpose text default null, p_serial_number text default null,
  p_registration_number text default null, p_value numeric default null, p_version bigint default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  v_category text := nullif(trim(coalesce(p_category,'')),'');
  v_purpose text := nullif(trim(coalesce(p_purpose,'')),'');
  v_serial text := nullif(trim(coalesce(p_serial_number,'')),'');
  v_registration text := nullif(trim(coalesce(p_registration_number,'')),'');
  row public.equipment_assets;
begin
  if org is null or not public.is_internal() or not public.can_manage_brand(p_brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null or length(trim(coalesce(p_name, ''))) not between 1 and 160
     or length(coalesce(v_category,'')) > 80 or length(coalesce(v_purpose,'')) > 500
     or length(coalesce(v_serial,'')) > 120 or length(coalesce(v_registration,'')) > 120
     or (p_value is not null and (p_value < 0
       or p_value in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric))) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_version is null then
    insert into public.equipment_assets
      (id, organization_id, brand_id, name, created_by, category, purpose, serial_number, registration_number, value)
      values (p_id, org, p_brand_id, trim(p_name), auth.uid(), v_category, v_purpose, v_serial, v_registration, p_value)
      on conflict do nothing;
    if found then
      insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
      values (org, auth.uid(), 'equipment.create', 'equipment_asset', p_id, trim(p_name));
    else
      select * into row from public.equipment_assets where id = p_id and organization_id = org and brand_id = p_brand_id;
      if not found or row.created_by <> auth.uid() or row.name <> trim(p_name)
         or row.category is distinct from v_category or row.purpose is distinct from v_purpose
         or row.serial_number is distinct from v_serial or row.registration_number is distinct from v_registration
         or row.value is distinct from p_value then
        raise exception 'edit_conflict' using errcode = '40001';
      end if;
    end if;
  else
    update public.equipment_assets
      set name = trim(p_name), category = v_category, purpose = v_purpose,
          serial_number = v_serial, registration_number = v_registration, value = p_value,
          version = version + 1
      where id = p_id and organization_id = org and brand_id = p_brand_id
        and version = p_version and not archived;
    if not found then raise exception 'edit_conflict' using errcode = '40001'; end if;
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (org, auth.uid(), 'equipment.rename', 'equipment_asset', p_id, trim(p_name));
  end if;
  return p_id;
end;
$$;

revoke all on function public.rpc_equipment_workspace(uuid),
  public.rpc_save_equipment_asset(uuid,uuid,text,text,text,text,text,numeric,bigint) from public, anon;
grant execute on function public.rpc_equipment_workspace(uuid),
  public.rpc_save_equipment_asset(uuid,uuid,text,text,text,text,text,numeric,bigint) to authenticated;
