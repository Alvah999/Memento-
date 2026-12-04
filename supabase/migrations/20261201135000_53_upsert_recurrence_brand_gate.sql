-- UP: project-linked rule updates via rpc_upsert_recurrence_rule require can_manage_brand

create or replace function public.rpc_upsert_recurrence_rule(
  p_frequency text,
  p_starts_on date,
  p_interval int default 1,
  p_byweekday int[] default null,
  p_ends_on date default null,
  p_count_limit int default null,
  p_timezone text default 'Asia/Ulaanbaatar',
  p_rule_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  freq public.recurrence_freq;
  rid uuid;
  linked_project boolean := false;
  linked_calendar boolean := false;
begin
  freq := coalesce(nullif(p_frequency, ''), 'none')::public.recurrence_freq;
  if freq = 'none' then
    return null;
  end if;
  if p_starts_on is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_count_limit is not null and p_count_limit > 366 then
    raise exception 'validation' using errcode = '22023';
  end if;

  if p_rule_id is not null then
    select exists (
      select 1 from public.projects p
      where p.recurrence_rule_id = p_rule_id
        and p.organization_id = org
        and public.can_view_project(p.id)
    ) into linked_project;
    select exists (
      select 1 from public.calendar_events e
      where e.recurrence_rule_id = p_rule_id
        and e.organization_id = org
        and (e.project_id is null or public.can_view_project(e.project_id))
    ) into linked_calendar;

    if not coalesce(linked_project, false) and not coalesce(linked_calendar, false) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;

    if linked_project then
      if not (
        public.has_permission('project.recurrence.manage')
        or public.current_role() = 'super_admin'
      ) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      -- Match set/materialize: brand create isolation on every linked project.
      if public.current_role() <> 'super_admin' and exists (
        select 1 from public.projects p
        where p.recurrence_rule_id = p_rule_id
          and p.organization_id = org
          and not public.can_manage_brand(p.brand_id)
      ) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    elsif linked_calendar then
      if not (
        public.has_permission('calendar.update')
        or public.current_role() = 'super_admin'
      ) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;

    update public.recurrence_rules
      set frequency = freq,
          interval_count = greatest(1, least(365, coalesce(p_interval, 1))),
          byweekday = p_byweekday,
          starts_on = p_starts_on,
          ends_on = p_ends_on,
          count_limit = p_count_limit,
          timezone = coalesce(nullif(p_timezone, ''), 'Asia/Ulaanbaatar'),
          updated_at = timezone('utc', now())
      where id = p_rule_id and organization_id = org
      returning id into rid;
    if rid is null then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    return rid;
  end if;

  if not (
    public.has_permission('project.recurrence.manage')
    or public.has_permission('calendar.update')
    or public.current_role() = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.recurrence_rules (
    organization_id, frequency, interval_count, byweekday, starts_on, ends_on, count_limit, timezone
  ) values (
    org, freq, greatest(1, least(365, coalesce(p_interval, 1))), p_byweekday, p_starts_on, p_ends_on, p_count_limit,
    coalesce(nullif(p_timezone, ''), 'Asia/Ulaanbaatar')
  ) returning id into rid;
  return rid;
end;
$$;

revoke all on function public.rpc_upsert_recurrence_rule(text, date, int, int[], date, int, text, uuid) from public, anon;
grant execute on function public.rpc_upsert_recurrence_rule(text, date, int, int[], date, int, text, uuid) to authenticated;
