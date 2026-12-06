-- UP: lock calendar event project rehoming / unlink to can_manage_brand

create or replace function public.calendar_events_enforce_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bypass text := coalesce(current_setting('app.calendar_rpc', true), '');
begin
  if bypass = '1' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.recurrence_parent_id is not null
       or new.recurrence_rule_id is not null
       or new.recurrence_occurrence_at is not null
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.organization_id is distinct from old.organization_id
     or new.recurrence_parent_id is distinct from old.recurrence_parent_id
     or new.recurrence_rule_id is distinct from old.recurrence_rule_id
     or new.recurrence_occurrence_at is distinct from old.recurrence_occurrence_at
     or new.organizer_id is distinct from old.organizer_id
     or new.project_id is distinct from old.project_id
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.rpc_update_calendar_event(
  p_event_id uuid,
  p_title text default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_project_id uuid default null,
  p_description text default null,
  p_clear_project boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.calendar_events;
  next_project uuid;
  src_brand uuid;
  dst_brand uuid;
  role text := public.current_role();
begin
  if not public.has_permission('calendar.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into row from public.calendar_events where id = p_event_id for update;
  if not found or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if row.project_id is not null and not public.can_view_project(row.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  next_project := case
    when p_clear_project then null
    when p_project_id is not null then p_project_id
    else row.project_id
  end;

  if next_project is distinct from row.project_id then
    if row.project_id is not null then
      select brand_id into src_brand from public.projects where id = row.project_id;
      if role not in ('super_admin', 'ceo') and not public.can_manage_brand(src_brand) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;
    if next_project is not null then
      if not public.can_view_project(next_project) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      select brand_id into dst_brand from public.projects where id = next_project;
      if role not in ('super_admin', 'ceo') and not public.can_manage_brand(dst_brand) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    elsif role not in ('super_admin', 'ceo') then
      -- Clearing project_id widens visibility to the whole org; brand managers only.
      if row.project_id is null or not public.can_manage_brand(src_brand) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;
  elsif next_project is not null and not public.can_view_project(next_project) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if coalesce(p_ends_at, row.ends_at) <= coalesce(p_starts_at, row.starts_at) then
    raise exception 'validation' using errcode = '22023';
  end if;
  perform set_config('app.calendar_rpc', '1', true);
  update public.calendar_events
    set title = coalesce(nullif(trim(p_title), ''), title),
        description = coalesce(p_description, description),
        starts_at = coalesce(p_starts_at, starts_at),
        ends_at = coalesce(p_ends_at, ends_at),
        project_id = next_project,
        updated_at = timezone('utc', now())
    where id = row.id
    returning * into row;
  return jsonb_build_object(
    'id', row.id, 'title', row.title,
    'starts_at', row.starts_at, 'ends_at', row.ends_at,
    'project_id', row.project_id
  );
end;
$$;

revoke all on function public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean) from public, anon;
grant execute on function public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean) to authenticated;
