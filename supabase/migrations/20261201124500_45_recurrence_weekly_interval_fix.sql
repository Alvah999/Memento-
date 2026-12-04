-- UP: Fix weekly recurrence interval + byweekday (series-week based)
-- Pass series start so "every N weeks on Mon/Wed" does not collapse to weekly.

create or replace function public.recurrence_next_date(
  p_from date,
  p_freq public.recurrence_freq,
  p_interval int,
  p_byweekday int[],
  p_series_start date default null
)
returns date
language plpgsql
immutable
as $$
declare
  d date;
  i int;
  wd int;
  series date := coalesce(p_series_start, p_from);
  week0 date;
  week_d date;
  week_index int;
  step int := greatest(1, coalesce(p_interval, 1));
begin
  if p_freq = 'none' then
    return null;
  end if;
  if p_freq = 'daily' then
    return p_from + (step || ' days')::interval;
  end if;
  if p_freq = 'weekly' then
    if p_byweekday is null or array_length(p_byweekday, 1) is null then
      return p_from + (step * 7 || ' days')::interval;
    end if;
    -- Monday-based week anchors (ISO); interval counts whole weeks from series week.
    week0 := date_trunc('week', series)::date;
    for i in 1..(step * 14 * 8) loop
      d := p_from + (i || ' days')::interval;
      wd := extract(dow from d)::int; -- 0=Sun..6=Sat
      if wd = any (p_byweekday) then
        week_d := date_trunc('week', d)::date;
        week_index := ((week_d - week0) / 7);
        if week_index >= 0 and (week_index % step) = 0 then
          return d;
        end if;
      end if;
    end loop;
    return p_from + (step * 7 || ' days')::interval;
  end if;
  if p_freq = 'monthly' then
    return (p_from + (step || ' months')::interval)::date;
  end if;
  if p_freq = 'yearly' then
    return (p_from + (step || ' years')::interval)::date;
  end if;
  return null;
end;
$$;

revoke all on function public.recurrence_next_date(date, public.recurrence_freq, int, int[], date) from public;

-- Keep old 4-arg signature for any callers; forward with series=p_from.
create or replace function public.recurrence_next_date(
  p_from date,
  p_freq public.recurrence_freq,
  p_interval int,
  p_byweekday int[]
)
returns date
language sql
immutable
as $$
  select public.recurrence_next_date(p_from, p_freq, p_interval, p_byweekday, p_from);
$$;

revoke all on function public.recurrence_next_date(date, public.recurrence_freq, int, int[]) from public;

create or replace function public.rpc_materialize_project_recurrence(
  p_project_id uuid,
  p_horizon_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  r public.recurrence_rules;
  cur date;
  nxt date;
  span int;
  created int := 0;
  n int := 1;
  horizon date;
  new_id uuid;
  max_create int := 100;
  capped_days int := least(greatest(1, coalesce(p_horizon_days, 365)), 730);
begin
  if not public.has_permission('project.recurrence.manage') and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.recurrence_rule_id is null then
    return jsonb_build_object('created', 0);
  end if;
  select * into r from public.recurrence_rules where id = p.recurrence_rule_id;
  if not found or r.frequency = 'none' then
    return jsonb_build_object('created', 0);
  end if;
  span := greatest(0, (p.due_date - p.start_date));
  horizon := current_date + capped_days;
  if r.ends_on is not null and r.ends_on < horizon then
    horizon := r.ends_on;
  end if;
  cur := p.start_date;
  perform set_config('app.project_rpc', '1', true);
  loop
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday, r.starts_on);
    exit when nxt is null or nxt > horizon;
    n := n + 1;
    exit when r.count_limit is not null and n > least(r.count_limit, 366);
    exit when created >= max_create;
    if not exists (
      select 1 from public.projects x
      where x.recurrence_parent_id = p.id and x.recurrence_occurrence_date = nxt
    ) then
      insert into public.projects (
        organization_id, brand_id, name, description, status, priority,
        start_date, due_date, primary_manager_id, created_by_id,
        recurrence_rule_id, recurrence_parent_id, recurrence_occurrence_date
      ) values (
        p.organization_id, p.brand_id, p.name, p.description, 'planned', p.priority,
        nxt, nxt + span, p.primary_manager_id, auth.uid(),
        p.recurrence_rule_id, p.id, nxt
      ) returning id into new_id;
      insert into public.project_members (project_id, user_id, project_role)
      select new_id, pm.user_id, pm.project_role
      from public.project_members pm where pm.project_id = p.id
      on conflict do nothing;
      created := created + 1;
    end if;
    cur := nxt;
  end loop;
  return jsonb_build_object('created', created, 'horizon_days', capped_days);
end;
$$;

create or replace function public.rpc_materialize_calendar_recurrence(
  p_event_id uuid,
  p_horizon_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.calendar_events;
  r public.recurrence_rules;
  cur date;
  nxt date;
  span interval;
  created int := 0;
  n int := 1;
  horizon date;
  new_id uuid;
  start_local timestamptz;
  end_local timestamptz;
  max_create int := 100;
  capped_days int := least(greatest(1, coalesce(p_horizon_days, 365)), 730);
begin
  if not public.has_permission('calendar.update') and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into e from public.calendar_events where id = p_event_id for update;
  if not found or e.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if e.project_id is not null and not public.can_view_project(e.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if e.recurrence_rule_id is null then
    return jsonb_build_object('created', 0);
  end if;
  select * into r from public.recurrence_rules where id = e.recurrence_rule_id;
  if not found or r.frequency = 'none' then
    return jsonb_build_object('created', 0);
  end if;
  span := e.ends_at - e.starts_at;
  horizon := current_date + capped_days;
  if r.ends_on is not null and r.ends_on < horizon then
    horizon := r.ends_on;
  end if;
  cur := (e.starts_at at time zone coalesce(r.timezone, 'Asia/Ulaanbaatar'))::date;
  perform set_config('app.calendar_rpc', '1', true);
  loop
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday, r.starts_on);
    exit when nxt is null or nxt > horizon;
    n := n + 1;
    exit when r.count_limit is not null and n > least(r.count_limit, 366);
    exit when created >= max_create;
    start_local := ((nxt::text || ' ' || to_char(e.starts_at at time zone coalesce(r.timezone, 'Asia/Ulaanbaatar'), 'HH24:MI:SS'))::timestamp
      at time zone coalesce(r.timezone, 'Asia/Ulaanbaatar'));
    end_local := start_local + span;
    if not exists (
      select 1 from public.calendar_events x
      where x.recurrence_parent_id = e.id and x.recurrence_occurrence_at = start_local
    ) then
      insert into public.calendar_events (
        organization_id, project_id, title, description, starts_at, ends_at, organizer_id,
        recurrence_rule_id, recurrence_parent_id, recurrence_occurrence_at
      ) values (
        e.organization_id, e.project_id, e.title, e.description, start_local, end_local, e.organizer_id,
        e.recurrence_rule_id, e.id, start_local
      ) returning id into new_id;
      created := created + 1;
    end if;
    cur := nxt;
  end loop;
  return jsonb_build_object('created', created, 'horizon_days', capped_days);
end;
$$;
