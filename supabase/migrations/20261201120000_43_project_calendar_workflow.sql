-- UP: Project lifecycle (pending/active/review/revision/completed), recurrence, calendar CRUD
-- Asia/Ulaanbaatar is org default; schedule math uses date/timestamptz.

-- ---------------------------------------------------------------------------
-- Extend project_status: review + revision (planned=pending, in_progress=active, done=completed)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'project_status' and e.enumlabel = 'review'
  ) then
    alter type public.project_status add value 'review';
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'project_status' and e.enumlabel = 'revision'
  ) then
    alter type public.project_status add value 'revision';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Recurrence (shared by projects + calendar events)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'recurrence_freq') then
    create type public.recurrence_freq as enum ('none', 'daily', 'weekly', 'monthly', 'yearly');
  end if;
end $$;

create table if not exists public.recurrence_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  frequency public.recurrence_freq not null default 'none',
  interval_count int not null default 1 check (interval_count >= 1 and interval_count <= 365),
  byweekday int[] null, -- 0=Sun .. 6=Sat (local)
  starts_on date not null,
  ends_on date null,
  count_limit int null check (count_limit is null or count_limit >= 1),
  timezone text not null default 'Asia/Ulaanbaatar',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint recurrence_end_or_count check (ends_on is null or ends_on >= starts_on)
);

alter table public.recurrence_rules enable row level security;
revoke all on table public.recurrence_rules from anon, authenticated;
grant select, insert, update, delete on table public.recurrence_rules to authenticated;

drop policy if exists recurrence_rules_select on public.recurrence_rules;
create policy recurrence_rules_select on public.recurrence_rules for select to authenticated
  using (organization_id = public.current_org_id());

drop policy if exists recurrence_rules_write on public.recurrence_rules;
create policy recurrence_rules_write on public.recurrence_rules for all to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.has_permission('project.recurrence.manage')
      or public.has_permission('calendar.update')
      or public.current_role() = 'super_admin'
    )
  )
  with check (organization_id = public.current_org_id());

alter table public.projects
  add column if not exists recurrence_rule_id uuid null references public.recurrence_rules(id) on delete set null,
  add column if not exists recurrence_parent_id uuid null references public.projects(id) on delete set null,
  add column if not exists recurrence_occurrence_date date null,
  add column if not exists approved_at timestamptz null,
  add column if not exists approved_by_id uuid null references public.profiles(id) on delete set null;

create unique index if not exists projects_recurrence_occurrence_once
  on public.projects (recurrence_parent_id, recurrence_occurrence_date)
  where recurrence_parent_id is not null and recurrence_occurrence_date is not null;

alter table public.calendar_events
  add column if not exists recurrence_rule_id uuid null references public.recurrence_rules(id) on delete set null,
  add column if not exists recurrence_parent_id uuid null references public.calendar_events(id) on delete set null,
  add column if not exists recurrence_occurrence_at timestamptz null,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

create unique index if not exists calendar_events_recurrence_occurrence_once
  on public.calendar_events (recurrence_parent_id, recurrence_occurrence_at)
  where recurrence_parent_id is not null and recurrence_occurrence_at is not null;

-- ---------------------------------------------------------------------------
-- Project lifecycle RPCs
-- ---------------------------------------------------------------------------
create or replace function public.rpc_project_approve(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'planned' or p.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'in_progress',
        approved_at = timezone('utc', now()),
        approved_by_id = auth.uid(),
        updated_at = timezone('utc', now())
    where id = p.id;
  perform public.admin_write_audit('project.approve', 'project', p.id, p.name);
  return jsonb_build_object('id', p.id, 'status', 'in_progress');
end;
$$;

revoke all on function public.rpc_project_approve(uuid) from public, anon;
grant execute on function public.rpc_project_approve(uuid) to authenticated;

create or replace function public.rpc_project_request_completion(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not public.has_permission('project.schedule.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status not in ('in_progress', 'revision') or p.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks t
    where t.project_id = p.id
      and t.parent_id is null
      and coalesce(t.archived, false) = false
      and t.status <> 'done'
  ) then
    raise exception 'open_tasks' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.approvals a
    join public.tasks t on t.id = a.task_id
    where t.project_id = p.id and a.status = 'pending'
  ) then
    raise exception 'pending_approval' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'review', updated_at = timezone('utc', now()) where id = p.id;
  perform public.admin_write_audit('project.request_completion', 'project', p.id, p.name);
  return jsonb_build_object('id', p.id, 'status', 'review');
end;
$$;

revoke all on function public.rpc_project_request_completion(uuid) from public, anon;
grant execute on function public.rpc_project_request_completion(uuid) to authenticated;

create or replace function public.rpc_project_request_revisions(p_project_id uuid, p_reason text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'review' or p.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'revision', updated_at = timezone('utc', now()) where id = p.id;
  perform public.admin_write_audit('project.request_revisions', 'project', p.id, left(p_reason, 500));
  return jsonb_build_object('id', p.id, 'status', 'revision');
end;
$$;

revoke all on function public.rpc_project_request_revisions(uuid, text) from public, anon;
grant execute on function public.rpc_project_request_revisions(uuid, text) to authenticated;

-- CEO approves completion: review → done (replaces manager-only complete for final gate)
create or replace function public.rpc_project_complete(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.status <> 'review' or p.archived then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks t
    where t.project_id = p.id
      and t.parent_id is null
      and coalesce(t.archived, false) = false
      and t.status <> 'done'
  ) then
    raise exception 'open_tasks' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set status = 'done', completed_at = timezone('utc', now()), updated_at = timezone('utc', now())
    where id = p.id;
  perform public.admin_write_audit('project.complete', 'project', p.id, p.name);
  return jsonb_build_object('id', p.id, 'status', 'done');
end;
$$;

revoke all on function public.rpc_project_complete(uuid) from public, anon;
grant execute on function public.rpc_project_complete(uuid) to authenticated;

-- start remains for Super Admin override / holders of project.approve (same as approve).
create or replace function public.rpc_project_start(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.rpc_project_approve(p_project_id);
end;
$$;

revoke all on function public.rpc_project_start(uuid) from public, anon;
grant execute on function public.rpc_project_start(uuid) to authenticated;

-- Schedule date update (calendar / gantt) — requires project.schedule.update; never uses calendar.update alone
create or replace function public.rpc_project_update_schedule(
  p_project_id uuid,
  p_start_date date,
  p_due_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
begin
  if not public.has_permission('project.schedule.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_start_date is null or p_due_date is null or p_due_date < p_start_date then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set start_date = p_start_date, due_date = p_due_date, updated_at = timezone('utc', now())
    where id = p.id;
  return jsonb_build_object('id', p.id, 'start_date', p_start_date, 'due_date', p_due_date);
end;
$$;

revoke all on function public.rpc_project_update_schedule(uuid, date, date) from public, anon;
grant execute on function public.rpc_project_update_schedule(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Calendar CRUD
-- ---------------------------------------------------------------------------
drop policy if exists calendar_update on public.calendar_events;
create policy calendar_update on public.calendar_events for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and (project_id is null or public.can_view_project(project_id))
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and (project_id is null or public.can_view_project(project_id))
  );

drop policy if exists calendar_delete on public.calendar_events;
create policy calendar_delete on public.calendar_events for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
  );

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
begin
  if not public.has_permission('calendar.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into row from public.calendar_events where id = p_event_id for update;
  if not found or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  next_project := case
    when p_clear_project then null
    when p_project_id is not null then p_project_id
    else row.project_id
  end;
  if next_project is not null and not public.can_view_project(next_project) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(p_ends_at, row.ends_at) <= coalesce(p_starts_at, row.starts_at) then
    raise exception 'validation' using errcode = '22023';
  end if;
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

create or replace function public.rpc_delete_calendar_event(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.calendar_events;
begin
  if not public.has_permission('calendar.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into row from public.calendar_events where id = p_event_id for update;
  if not found or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  delete from public.calendar_events where id = row.id;
  return jsonb_build_object('id', row.id, 'deleted', true);
end;
$$;

revoke all on function public.rpc_delete_calendar_event(uuid) from public, anon;
grant execute on function public.rpc_delete_calendar_event(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Recurrence helpers + materialize project occurrences
-- ---------------------------------------------------------------------------
create or replace function public.recurrence_next_date(
  p_from date,
  p_freq public.recurrence_freq,
  p_interval int,
  p_byweekday int[]
)
returns date
language plpgsql
immutable
as $$
declare
  d date := p_from;
  i int;
  wd int;
begin
  if p_freq = 'none' then
    return null;
  end if;
  if p_freq = 'daily' then
    return p_from + (p_interval || ' days')::interval;
  end if;
  if p_freq = 'weekly' then
    if p_byweekday is null or array_length(p_byweekday, 1) is null then
      return p_from + (p_interval * 7 || ' days')::interval;
    end if;
    for i in 1..14 * greatest(p_interval, 1) loop
      d := p_from + (i || ' days')::interval;
      wd := extract(dow from d)::int;
      if wd = any (p_byweekday) then
        -- honor interval weeks from original week boundary roughly by counting weeks advanced
        if ((d - p_from) / 7) >= p_interval - 1 then
          return d;
        end if;
      end if;
    end loop;
    return p_from + (p_interval * 7 || ' days')::interval;
  end if;
  if p_freq = 'monthly' then
    return (p_from + (p_interval || ' months')::interval)::date;
  end if;
  if p_freq = 'yearly' then
    return (p_from + (p_interval || ' years')::interval)::date;
  end if;
  return null;
end;
$$;

revoke all on function public.recurrence_next_date(date, public.recurrence_freq, int, int[]) from public;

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
begin
  if not (
    public.has_permission('project.recurrence.manage')
    or public.has_permission('calendar.update')
    or public.current_role() = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  freq := coalesce(nullif(p_frequency, ''), 'none')::public.recurrence_freq;
  if freq = 'none' then
    return null;
  end if;
  if p_starts_on is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_rule_id is not null then
    update public.recurrence_rules
      set frequency = freq,
          interval_count = greatest(1, coalesce(p_interval, 1)),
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
  insert into public.recurrence_rules (
    organization_id, frequency, interval_count, byweekday, starts_on, ends_on, count_limit, timezone
  ) values (
    org, freq, greatest(1, coalesce(p_interval, 1)), p_byweekday, p_starts_on, p_ends_on, p_count_limit,
    coalesce(nullif(p_timezone, ''), 'Asia/Ulaanbaatar')
  ) returning id into rid;
  return rid;
end;
$$;

revoke all on function public.rpc_upsert_recurrence_rule(text, date, int, int[], date, int, text, uuid) from public, anon;
grant execute on function public.rpc_upsert_recurrence_rule(text, date, int, int[], date, int, text, uuid) to authenticated;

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
  horizon := current_date + greatest(1, coalesce(p_horizon_days, 365));
  if r.ends_on is not null and r.ends_on < horizon then
    horizon := r.ends_on;
  end if;
  cur := p.start_date;
  loop
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday);
    exit when nxt is null or nxt > horizon;
    n := n + 1;
    exit when r.count_limit is not null and n > r.count_limit;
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
  return jsonb_build_object('created', created);
end;
$$;

revoke all on function public.rpc_materialize_project_recurrence(uuid, int) from public, anon;
grant execute on function public.rpc_materialize_project_recurrence(uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Attach recurrence to project / calendar + materialize calendar occurrences
-- ---------------------------------------------------------------------------
create or replace function public.rpc_set_project_recurrence(
  p_project_id uuid,
  p_frequency text,
  p_interval int default 1,
  p_byweekday int[] default null,
  p_ends_on date default null,
  p_count_limit int default null,
  p_timezone text default 'Asia/Ulaanbaatar',
  p_materialize boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  rid uuid;
  mat jsonb := '{}'::jsonb;
begin
  if not (
    public.has_permission('project.recurrence.manage')
    or public.current_role() = 'super_admin'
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
  if coalesce(nullif(p_frequency, ''), 'none') = 'none' then
    perform set_config('app.project_rpc', '1', true);
    update public.projects set recurrence_rule_id = null, updated_at = timezone('utc', now()) where id = p.id;
    return jsonb_build_object('id', p.id, 'recurrence_rule_id', null, 'created', 0);
  end if;
  rid := public.rpc_upsert_recurrence_rule(
    p_frequency, p.start_date, p_interval, p_byweekday, p_ends_on, p_count_limit, p_timezone, p.recurrence_rule_id
  );
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set recurrence_rule_id = rid, updated_at = timezone('utc', now())
    where id = p.id;
  if p_materialize then
    mat := public.rpc_materialize_project_recurrence(p.id, 730);
  end if;
  return jsonb_build_object('id', p.id, 'recurrence_rule_id', rid, 'created', coalesce(mat->>'created', '0')::int);
end;
$$;

revoke all on function public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean) from public, anon;
grant execute on function public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean) to authenticated;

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
begin
  if not public.has_permission('calendar.update') and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into e from public.calendar_events where id = p_event_id for update;
  if not found or e.organization_id <> public.current_org_id() then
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
  horizon := current_date + greatest(1, coalesce(p_horizon_days, 365));
  if r.ends_on is not null and r.ends_on < horizon then
    horizon := r.ends_on;
  end if;
  cur := (e.starts_at at time zone coalesce(r.timezone, 'Asia/Ulaanbaatar'))::date;
  loop
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday);
    exit when nxt is null or nxt > horizon;
    n := n + 1;
    exit when r.count_limit is not null and n > r.count_limit;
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
  return jsonb_build_object('created', created);
end;
$$;

revoke all on function public.rpc_materialize_calendar_recurrence(uuid, int) from public, anon;
grant execute on function public.rpc_materialize_calendar_recurrence(uuid, int) to authenticated;

create or replace function public.rpc_set_calendar_recurrence(
  p_event_id uuid,
  p_frequency text,
  p_interval int default 1,
  p_byweekday int[] default null,
  p_ends_on date default null,
  p_count_limit int default null,
  p_timezone text default 'Asia/Ulaanbaatar',
  p_materialize boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.calendar_events;
  rid uuid;
  mat jsonb := '{}'::jsonb;
  starts_on date;
begin
  if not public.has_permission('calendar.update') and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into e from public.calendar_events where id = p_event_id for update;
  if not found or e.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  starts_on := (e.starts_at at time zone coalesce(p_timezone, 'Asia/Ulaanbaatar'))::date;
  if coalesce(nullif(p_frequency, ''), 'none') = 'none' then
    update public.calendar_events set recurrence_rule_id = null, updated_at = timezone('utc', now()) where id = e.id;
    return jsonb_build_object('id', e.id, 'recurrence_rule_id', null, 'created', 0);
  end if;
  rid := public.rpc_upsert_recurrence_rule(
    p_frequency, starts_on, p_interval, p_byweekday, p_ends_on, p_count_limit, p_timezone, e.recurrence_rule_id
  );
  update public.calendar_events
    set recurrence_rule_id = rid, updated_at = timezone('utc', now())
    where id = e.id;
  if p_materialize then
    mat := public.rpc_materialize_calendar_recurrence(e.id, 730);
  end if;
  return jsonb_build_object('id', e.id, 'recurrence_rule_id', rid, 'created', coalesce(mat->>'created', '0')::int);
end;
$$;

revoke all on function public.rpc_set_calendar_recurrence(uuid, text, int, int[], date, int, text, boolean) from public, anon;
grant execute on function public.rpc_set_calendar_recurrence(uuid, text, int, int[], date, int, text, boolean) to authenticated;

-- Edit scope: this | future | all (preserves completed history)
create or replace function public.rpc_edit_project_occurrence(
  p_project_id uuid,
  p_scope text,
  p_start_date date default null,
  p_due_date date default null,
  p_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  root_id uuid;
  scope text := lower(trim(coalesce(p_scope, 'this')));
  updated int := 0;
begin
  if not (
    public.has_permission('project.schedule.update')
    or public.has_permission('project.recurrence.manage')
    or public.current_role() = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if scope not in ('this', 'future', 'all') then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  root_id := coalesce(p.recurrence_parent_id, p.id);
  perform set_config('app.project_rpc', '1', true);
  if scope = 'this' then
    update public.projects
      set start_date = coalesce(p_start_date, start_date),
          due_date = coalesce(p_due_date, due_date),
          name = coalesce(nullif(trim(p_name), ''), name),
          recurrence_rule_id = case when recurrence_parent_id is not null then null else recurrence_rule_id end,
          updated_at = timezone('utc', now())
      where id = p.id and status <> 'done' and not archived;
    get diagnostics updated = row_count;
  elsif scope = 'future' then
    update public.projects x
      set start_date = case
            when p_start_date is null then x.start_date
            else p_start_date + (x.start_date - p.start_date)
          end,
          due_date = case
            when p_due_date is null then x.due_date
            else p_due_date + (x.due_date - p.due_date)
          end,
          name = coalesce(nullif(trim(p_name), ''), x.name),
          updated_at = timezone('utc', now())
      where x.organization_id = p.organization_id
        and x.status <> 'done' and not x.archived
        and (
          x.id = p.id
          or (x.recurrence_parent_id = root_id and x.start_date >= p.start_date)
          or (x.id = root_id and p.recurrence_parent_id is null and x.start_date >= p.start_date)
        );
    get diagnostics updated = row_count;
  else
    update public.projects x
      set start_date = case
            when p_start_date is null then x.start_date
            else p_start_date + (x.start_date - p.start_date)
          end,
          due_date = case
            when p_due_date is null then x.due_date
            else p_due_date + (x.due_date - p.due_date)
          end,
          name = coalesce(nullif(trim(p_name), ''), x.name),
          updated_at = timezone('utc', now())
      where x.organization_id = p.organization_id
        and x.status <> 'done' and not x.archived
        and (x.id = root_id or x.recurrence_parent_id = root_id);
    get diagnostics updated = row_count;
  end if;
  return jsonb_build_object('id', p.id, 'scope', scope, 'updated', updated);
end;
$$;

revoke all on function public.rpc_edit_project_occurrence(uuid, text, date, date, text) from public, anon;
grant execute on function public.rpc_edit_project_occurrence(uuid, text, date, date, text) to authenticated;

create or replace function public.rpc_edit_calendar_occurrence(
  p_event_id uuid,
  p_scope text,
  p_title text default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.calendar_events;
  root_id uuid;
  scope text := lower(trim(coalesce(p_scope, 'this')));
  updated int := 0;
  delta interval;
begin
  if not public.has_permission('calendar.update') and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if scope not in ('this', 'future', 'all') then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into e from public.calendar_events where id = p_event_id for update;
  if not found or e.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  root_id := coalesce(e.recurrence_parent_id, e.id);
  delta := coalesce(p_starts_at, e.starts_at) - e.starts_at;
  if scope = 'this' then
    update public.calendar_events
      set title = coalesce(nullif(trim(p_title), ''), title),
          starts_at = coalesce(p_starts_at, starts_at),
          ends_at = coalesce(p_ends_at, ends_at),
          recurrence_rule_id = case when recurrence_parent_id is not null then null else recurrence_rule_id end,
          updated_at = timezone('utc', now())
      where id = e.id;
    get diagnostics updated = row_count;
  elsif scope = 'future' then
    update public.calendar_events x
      set title = coalesce(nullif(trim(p_title), ''), x.title),
          starts_at = x.starts_at + delta,
          ends_at = x.ends_at + delta,
          updated_at = timezone('utc', now())
      where x.organization_id = e.organization_id
        and (
          x.id = e.id
          or (x.recurrence_parent_id = root_id and x.starts_at >= e.starts_at)
        );
    get diagnostics updated = row_count;
  else
    update public.calendar_events x
      set title = coalesce(nullif(trim(p_title), ''), x.title),
          starts_at = x.starts_at + delta,
          ends_at = x.ends_at + delta,
          updated_at = timezone('utc', now())
      where x.organization_id = e.organization_id
        and (x.id = root_id or x.recurrence_parent_id = root_id);
    get diagnostics updated = row_count;
  end if;
  return jsonb_build_object('id', e.id, 'scope', scope, 'updated', updated);
end;
$$;

revoke all on function public.rpc_edit_calendar_occurrence(uuid, text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.rpc_edit_calendar_occurrence(uuid, text, text, timestamptz, timestamptz) to authenticated;
