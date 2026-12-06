-- UP: Harden calendar/recurrence authorization after security review on PR #38
-- - calendar delete/update require can_view_project for linked events
-- - recurrence_rules not directly writable/readable by authenticated
-- - materialize horizons capped
-- - recurrence parent/rule columns locked except via SECURITY DEFINER RPCs
-- - edit-occurrence RPCs require can_view_project on series root and each row

-- ---------------------------------------------------------------------------
-- Calendar RLS: delete must match select/insert brand isolation
-- ---------------------------------------------------------------------------
drop policy if exists calendar_delete on public.calendar_events;
create policy calendar_delete on public.calendar_events for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and (project_id is null or public.can_view_project(project_id))
  );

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

-- ---------------------------------------------------------------------------
-- recurrence_rules: RPC-only (defense in depth; revoke table DML from clients)
-- ---------------------------------------------------------------------------
revoke all on table public.recurrence_rules from anon, authenticated;
drop policy if exists recurrence_rules_select on public.recurrence_rules;
drop policy if exists recurrence_rules_write on public.recurrence_rules;

-- ---------------------------------------------------------------------------
-- Lock forged recurrence linkage on projects / calendar_events
-- ---------------------------------------------------------------------------
create or replace function public.projects_enforce_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bypass text := coalesce(current_setting('app.project_rpc', true), '');
begin
  if bypass = '1' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.recurrence_parent_id is not null
       or new.recurrence_rule_id is not null
       or new.recurrence_occurrence_date is not null
       or new.approved_at is not null
       or new.approved_by_id is not null
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.brand_id is distinct from old.brand_id
     or new.organization_id is distinct from old.organization_id
     or new.status is distinct from old.status
     or new.completed_at is distinct from old.completed_at
     or new.archived is distinct from old.archived
     or new.primary_manager_id is distinct from old.primary_manager_id
     or new.created_by_id is distinct from old.created_by_id
     or new.recurrence_parent_id is distinct from old.recurrence_parent_id
     or new.recurrence_rule_id is distinct from old.recurrence_rule_id
     or new.recurrence_occurrence_date is distinct from old.recurrence_occurrence_date
     or new.approved_at is distinct from old.approved_at
     or new.approved_by_id is distinct from old.approved_by_id
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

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
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists calendar_events_enforce_mutations on public.calendar_events;
create trigger calendar_events_enforce_mutations
  before insert or update on public.calendar_events
  for each row execute function public.calendar_events_enforce_mutations();

revoke all on function public.calendar_events_enforce_mutations() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Calendar RPCs: require can_view_project on existing linked project
-- ---------------------------------------------------------------------------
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
  if row.project_id is not null and not public.can_view_project(row.project_id) then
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
  if row.project_id is not null and not public.can_view_project(row.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform set_config('app.calendar_rpc', '1', true);
  delete from public.calendar_events where id = row.id;
  return jsonb_build_object('id', row.id, 'deleted', true);
end;
$$;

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
  allowed boolean := false;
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
  if p_count_limit is not null and p_count_limit > 366 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_rule_id is not null then
    select exists (
      select 1 from public.projects p
      where p.recurrence_rule_id = p_rule_id
        and p.organization_id = org
        and public.can_view_project(p.id)
    ) or exists (
      select 1 from public.calendar_events e
      where e.recurrence_rule_id = p_rule_id
        and e.organization_id = org
        and (e.project_id is null or public.can_view_project(e.project_id))
    ) into allowed;
    if not coalesce(allowed, false) then
      raise exception 'not_found' using errcode = 'P0002';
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
  insert into public.recurrence_rules (
    organization_id, frequency, interval_count, byweekday, starts_on, ends_on, count_limit, timezone
  ) values (
    org, freq, greatest(1, least(365, coalesce(p_interval, 1))), p_byweekday, p_starts_on, p_ends_on, p_count_limit,
    coalesce(nullif(p_timezone, ''), 'Asia/Ulaanbaatar')
  ) returning id into rid;
  return rid;
end;
$$;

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
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday);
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
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday);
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
  if e.project_id is not null and not public.can_view_project(e.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  starts_on := (e.starts_at at time zone coalesce(p_timezone, 'Asia/Ulaanbaatar'))::date;
  perform set_config('app.calendar_rpc', '1', true);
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
  if not public.can_view_project(root_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Reject forged parent links: parent must share brand and be a real series root.
  if p.recurrence_parent_id is not null then
    if not exists (
      select 1 from public.projects root
      where root.id = p.recurrence_parent_id
        and root.organization_id = p.organization_id
        and root.brand_id = p.brand_id
        and root.recurrence_parent_id is null
        and public.can_view_project(root.id)
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  perform set_config('app.project_rpc', '1', true);
  if scope = 'this' then
    update public.projects
      set start_date = coalesce(p_start_date, start_date),
          due_date = coalesce(p_due_date, due_date),
          name = coalesce(nullif(trim(p_name), ''), name),
          recurrence_rule_id = case when recurrence_parent_id is not null then null else recurrence_rule_id end,
          updated_at = timezone('utc', now())
      where id = p.id and status <> 'done' and not archived
        and public.can_view_project(id);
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
        and x.brand_id = p.brand_id
        and x.status <> 'done' and not x.archived
        and public.can_view_project(x.id)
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
        and x.brand_id = p.brand_id
        and x.status <> 'done' and not x.archived
        and public.can_view_project(x.id)
        and (x.id = root_id or x.recurrence_parent_id = root_id);
    get diagnostics updated = row_count;
  end if;
  return jsonb_build_object('id', p.id, 'scope', scope, 'updated', updated);
end;
$$;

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
  if e.project_id is not null and not public.can_view_project(e.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  root_id := coalesce(e.recurrence_parent_id, e.id);
  if e.recurrence_parent_id is not null then
    if not exists (
      select 1 from public.calendar_events root
      where root.id = e.recurrence_parent_id
        and root.organization_id = e.organization_id
        and root.recurrence_parent_id is null
        and (root.project_id is null or public.can_view_project(root.project_id))
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  delta := coalesce(p_starts_at, e.starts_at) - e.starts_at;
  perform set_config('app.calendar_rpc', '1', true);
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
        and (x.project_id is null or public.can_view_project(x.project_id))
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
        and (x.project_id is null or public.can_view_project(x.project_id))
        and (x.id = root_id or x.recurrence_parent_id = root_id);
    get diagnostics updated = row_count;
  end if;
  return jsonb_build_object('id', e.id, 'scope', scope, 'updated', updated);
end;
$$;
