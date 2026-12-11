-- Batch 06: approved attendance policies.
--
-- Owner-approved rules implemented here (documentation in DECISIONS.md and
-- BATCH05_POLICY_RECONCILIATION.md):
--   * tracked cohort is Employee, Manager and CEO;
--   * Monday-Friday 10:00-19:00 with a 13:00-14:00 break (policy values, not seeds);
--   * Mongolian public holidays plus the existing org-level `public.holidays` calendar;
--   * overtime counts only when a Manager-approved `overtime` request covers the day;
--   * location is requested only for office clock-in/clock-out and raw coordinates are
--     never persisted by this batch;
--   * a failed or denied location check records the event and flags it for CEO review;
--   * correction decisions are bound to the CEO role;
--   * leave/WFH/business trips use a Manager review stage then a CEO final stage.
--
-- Additive only. Existing attendance rows are preserved; `location_status` is backfilled
-- from the historical `location_verified` flag. Policy applies prospectively: no event,
-- request, correction or frozen KPI snapshot is rewritten.

-- ---------------------------------------------------------------------------
-- 1. Attendance events: location outcome and review state
-- ---------------------------------------------------------------------------

alter table public.attendance_events
  add column if not exists location_status text,
  add column if not exists location_failure text,
  add column if not exists review_status text not null default 'none',
  add column if not exists reviewed_by uuid references public.profiles (id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text not null default '';

update public.attendance_events
  set location_status = case when location_verified then 'verified' else 'not_required' end
  where location_status is null;

alter table public.attendance_events
  alter column location_status set default 'not_required',
  alter column location_status set not null;

alter table public.attendance_events
  drop constraint if exists attendance_events_location_status_check;
alter table public.attendance_events
  add constraint attendance_events_location_status_check
  check (location_status in ('not_required','verified','failed'));

alter table public.attendance_events
  drop constraint if exists attendance_events_location_failure_check;
alter table public.attendance_events
  add constraint attendance_events_location_failure_check
  check (location_failure is null or location_failure in ('unavailable','accuracy','outside'));

alter table public.attendance_events
  drop constraint if exists attendance_events_review_status_check;
alter table public.attendance_events
  add constraint attendance_events_review_status_check
  check (review_status in ('none','pending','resolved'));

create index if not exists attendance_events_review_pending_idx
  on public.attendance_events (organization_id, at)
  where review_status = 'pending';

-- ---------------------------------------------------------------------------
-- 2. Attendance requests: overtime kind, Manager stage, CEO final stage
-- ---------------------------------------------------------------------------

alter table public.attendance_requests
  add column if not exists manager_decided_by uuid references public.profiles (id),
  add column if not exists manager_decided_at timestamptz,
  add column if not exists manager_note text not null default '';

alter table public.attendance_requests
  drop constraint if exists attendance_requests_kind_check;
alter table public.attendance_requests
  add constraint attendance_requests_kind_check
  check (kind in ('leave','wfh','business_trip','overtime'));

alter table public.attendance_requests
  drop constraint if exists attendance_requests_status_check;
alter table public.attendance_requests
  add constraint attendance_requests_status_check
  check (status in ('pending','manager_approved','approved','rejected','cancelled'));

create index if not exists attendance_requests_stage_idx
  on public.attendance_requests (organization_id, status, created_at);

-- ---------------------------------------------------------------------------
-- 3. Holiday calendar: Mongolian public holidays plus the existing company calendar
-- ---------------------------------------------------------------------------

create or replace function public.mongolian_public_holidays(p_year integer)
returns date[] language sql immutable set search_path = ''
as $$
  -- Fixed statutory dates. Lunar holidays (Tsagaan Sar, Buddha Day, Genghis Khan's
  -- birthday) move every year and are maintained through the existing company calendar
  -- in public.holidays; they are not invented here.
  select array[
    make_date(p_year,1,1),
    make_date(p_year,3,8),
    make_date(p_year,6,1),
    make_date(p_year,7,11),
    make_date(p_year,7,12),
    make_date(p_year,7,13),
    make_date(p_year,7,14),
    make_date(p_year,7,15),
    make_date(p_year,11,26),
    make_date(p_year,12,29)
  ];
$$;

create or replace function public.workspace_is_holiday(p_org uuid, p_day date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_day = any(public.mongolian_public_holidays(extract(year from p_day)::integer))
    or exists (
      select 1 from public.holidays h
      where h.organization_id = p_org and h.date = p_day
    );
$$;

-- ---------------------------------------------------------------------------
-- 4. Clock RPC: verify location, never raise on failure, never store coordinates
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_clock(
  p_id uuid, p_action text, p_latitude double precision default null,
  p_longitude double precision default null, p_accuracy double precision default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  stamp timestamptz := clock_timestamp();
  today date;
  policy public.attendance_policies;
  prior public.attendance_events;
  open_session boolean;
  on_break boolean;
  geofenced boolean := p_action in ('clock_in','clock_out');
  location_status text := 'not_required';
  location_failure text := null;
  distance double precision;
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or p_action is null or p_action not in ('clock_in','clock_out','break_start','break_end','wfh','business_trip',
     'leave','overtime_start') then raise exception 'validation' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org::text || actor::text || ':attendance', 0));
  select * into prior from public.attendance_events where id = p_id;
  if found then
    if prior.organization_id <> org or prior.user_id <> actor or prior.action <> p_action then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
    return p_id;
  end if;
  today := (stamp at time zone 'Asia/Ulaanbaatar')::date;
  select * into policy from public.workspace_attendance_policy(org,today);
  if policy.id is null or not actor = any(policy.tracked_users) then
    raise exception 'attendance_inactive' using errcode = '22023';
  end if;

  open_session := coalesce(
    (select max(e.at) from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today
        and e.action in ('clock_in','wfh','business_trip','overtime_start'))
    > coalesce((select max(e.at) from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today
        and e.action in ('clock_out','shift_auto_end')), '-infinity'::timestamptz), false);
  on_break := coalesce(
    (select e.action = 'break_start' from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today
        and e.action in ('clock_in','wfh','business_trip','clock_out','shift_auto_end','break_start','break_end')
      order by e.at desc, e.id desc limit 1), false);

  if p_action = 'clock_in' and open_session then raise exception 'invalid_state' using errcode = '22023'; end if;
  if p_action = 'clock_out' and not open_session then raise exception 'invalid_state' using errcode = '22023'; end if;
  if p_action = 'break_start' and (not open_session or on_break) then raise exception 'invalid_state' using errcode = '22023'; end if;
  if p_action = 'break_end' and not on_break then raise exception 'invalid_state' using errcode = '22023'; end if;
  if p_action = 'overtime_start' and (not open_session or exists (
      select 1 from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today
        and e.action = 'overtime_start')) then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  if p_action in ('wfh','business_trip','leave') and (open_session or exists (
      select 1 from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today
        and e.action = p_action)) then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  if p_action in ('wfh','leave') and not exists (
      select 1 from public.attendance_requests r
      where r.organization_id = org and r.user_id = actor and r.kind = p_action
        and r.status = 'approved' and today between r.start_day and r.end_day) then
    raise exception 'attendance_request_required' using errcode = '22023';
  end if;

  -- Location verification never blocks attendance. A failure is recorded and the
  -- event is flagged for CEO review; raw coordinates are discarded after this check.
  if geofenced and policy.geofence is not null then
    if not coalesce(p_latitude between -90 and 90 and p_longitude between -180 and 180
      and p_accuracy between 0 and (policy.geofence->>'max_accuracy_m')::double precision,false) then
      location_status := 'failed';
      location_failure := case
        when p_latitude is null or p_longitude is null or p_accuracy is null then 'unavailable'
        else 'accuracy' end;
    else
      select 12742000 * asin(least(1,sqrt(
        sin(radians(p_latitude - (policy.geofence->>'latitude')::double precision) / 2)^2
        + cos(radians(p_latitude)) * cos(radians((policy.geofence->>'latitude')::double precision))
        * sin(radians(p_longitude - (policy.geofence->>'longitude')::double precision) / 2)^2
      ))) into distance;
      if distance > (policy.geofence->>'radius_m')::double precision then
        location_status := 'failed';
        location_failure := 'outside';
      else
        location_status := 'verified';
      end if;
    end if;
  end if;

  insert into public.attendance_events
    (id, organization_id, user_id, policy_id, work_day, at, action, location_verified,
     location_status, location_failure, review_status)
  values
    (p_id, org, actor, policy.id, today, stamp, p_action, location_status = 'verified',
     location_status, location_failure,
     case when location_status = 'failed' then 'pending' else 'none' end);
  return p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Requests: add the overtime kind, keep pending-only cancellation
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_request(
  p_id uuid, p_kind text, p_start date, p_end date, p_note text default ''
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  note text := trim(coalesce(p_note,''));
  row public.attendance_requests;
  inserted boolean;
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or p_kind not in ('leave','wfh','business_trip','overtime') or p_start is null or p_end is null
     or p_end < p_start or p_end - p_start > 366 or length(note) > 2000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspace_attendance_policy(org,p_start) p where actor = any(p.tracked_users)) then
    raise exception 'attendance_inactive' using errcode = '22023';
  end if;
  insert into public.attendance_requests (id,organization_id,user_id,kind,start_day,end_day,note)
    values (p_id,org,actor,p_kind,p_start,p_end,note) on conflict do nothing;
  inserted := found;
  if not inserted then
    select * into row from public.attendance_requests where id = p_id and organization_id = org and user_id = actor;
    if not found or row.kind <> p_kind or row.start_day <> p_start or row.end_day <> p_end
       or row.note <> note then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
  else
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request','attendance_request',p_id,p_kind);
  end if;
  return p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Request decisions: Manager review then CEO final for leave/WFH/trip;
--    Manager-final for overtime. Self-approval is never allowed.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_request_decide(
  p_id uuid, p_decision text, p_note text default ''
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  role text := public.current_role();
  note_text text := trim(coalesce(p_note,''));
  req public.attendance_requests;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') or length(note_text) > 2000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into req from public.attendance_requests
    where id = p_id and organization_id = org for update;
  if not found then raise exception 'invalid_state' using errcode = '22023'; end if;
  -- Self-approval is prohibited at every stage; the request stays pending.
  if req.user_id = actor then raise exception 'invalid_state' using errcode = '22023'; end if;

  if req.kind = 'overtime' then
    -- Overtime is Manager-approved and manager-final.
    if role not in ('manager','super_admin') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if req.status <> 'pending' then raise exception 'invalid_state' using errcode = '22023'; end if;
    update public.attendance_requests
      set status = p_decision, decided_by = actor, decided_at = now(),
          decision_note = note_text, manager_decided_by = actor,
          manager_decided_at = now(), manager_note = note_text
      where id = p_id;
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request.decide','attendance_request',p_id,p_decision);
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (req.user_id,'attendance_request',
        case p_decision when 'approved' then 'Overtime approved' else 'Overtime rejected' end,
        '/attendance','attendance-request:' || p_id::text);
    return;
  end if;

  if req.status = 'pending' then
    -- Stage 1: Manager review. The CEO cannot skip this stage, so a CEO-owned request
    -- with no other Manager stays pending (unresolved escalation case).
    if role <> 'manager' then raise exception 'invalid_state' using errcode = '22023'; end if;
    if p_decision = 'rejected' then
      update public.attendance_requests
        set status = 'rejected', manager_decided_by = actor, manager_decided_at = now(),
            manager_note = note_text, decided_by = actor, decided_at = now(),
            decision_note = note_text
        where id = p_id;
    else
      update public.attendance_requests
        set status = 'manager_approved', manager_decided_by = actor,
            manager_decided_at = now(), manager_note = note_text
        where id = p_id;
    end if;
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request.review','attendance_request',p_id,p_decision);
  elsif req.status = 'manager_approved' then
    -- Stage 2: CEO final approval.
    if role <> 'ceo' then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.attendance_requests
      set status = p_decision, decided_by = actor, decided_at = now(), decision_note = note_text
      where id = p_id;
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request.decide','attendance_request',p_id,p_decision);
  else
    raise exception 'invalid_state' using errcode = '22023';
  end if;

  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (req.user_id,'attendance_request',
      case
        when req.status = 'pending' and p_decision = 'approved' then 'Attendance request reviewed by manager'
        when p_decision = 'approved' then 'Attendance request approved'
        else 'Attendance request rejected' end,
      '/attendance',
      case when req.status = 'pending' and p_decision = 'approved'
        then 'attendance-request:' || p_id::text || ':review'
        else 'attendance-request:' || p_id::text end);
end;
$$;

create or replace function public.rpc_attendance_request_inbox(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  role text := public.current_role();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
  stage text := case when role = 'manager' then 'pending'
                     when role = 'ceo' then 'manager_approved' end;
begin
  if actor is null or org is null or not public.is_internal() or stage is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',r.id,'user_id',r.user_id,
    'name',trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
    'kind',r.kind,'start_day',r.start_day,'end_day',r.end_day,'note',r.note,
    'status',r.status,'created_at',r.created_at,'decision_note',r.decision_note,
    'manager_note',r.manager_note,'stage',case when role = 'manager' then 'manager_review' else 'ceo_final' end)
    order by r.created_at desc)
    from public.attendance_requests r join public.profiles pr on pr.id = r.user_id
    where r.organization_id = org and r.status = stage and r.user_id <> actor
      and (p_month is null or (r.end_day >= month and r.start_day < (month + interval '1 month')::date))),
    '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Corrections: CEO-only decision and inbox
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_correction_decide(
  p_id uuid, p_decision text, p_note text default ''
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  note text := trim(coalesce(p_note,''));
  row public.attendance_corrections;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal()
     or public.current_role() is distinct from 'ceo' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') or length(note) > 2000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into row from public.attendance_corrections
    where id = p_id and organization_id = org for update;
  if not found or row.status <> 'pending' or row.user_id = actor then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  update public.attendance_corrections
    set status = p_decision, decided_by = actor, decided_at = now(), decision_note = note
    where id = p_id;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
    values (org,actor,'attendance.correction.decide','attendance_correction',p_id,p_decision);
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (row.user_id,'attendance_correction',
      case p_decision when 'approved' then 'Attendance correction approved' else 'Attendance correction rejected' end,
      '/attendance','attendance-correction:' || p_id::text);
end;
$$;

create or replace function public.rpc_attendance_correction_inbox(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
begin
  if actor is null or org is null or not public.is_internal()
     or public.current_role() is distinct from 'ceo' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',c.id,'user_id',c.user_id,
    'name',trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
    'work_day',c.work_day,'reason',c.reason,'status',c.status,
    'created_at',c.created_at,'decision_note',c.decision_note) order by c.created_at desc)
    from public.attendance_corrections c join public.profiles pr on pr.id = c.user_id
    where c.organization_id = org and c.status = 'pending'
      and (p_month is null or (c.work_day >= month and c.work_day < (month + interval '1 month')::date))),
    '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Location review queue: CEO-only
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_location_inbox(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
begin
  if actor is null or org is null or not public.is_internal()
     or public.current_role() is distinct from 'ceo' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',e.id,'user_id',e.user_id,
    'name',trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
    'work_day',e.work_day,'at',e.at,'action',e.action,
    'location_failure',e.location_failure,'review_note',e.review_note)
    order by e.at desc)
    from public.attendance_events e join public.profiles pr on pr.id = e.user_id
    where e.organization_id = org and e.review_status = 'pending'
      and (p_month is null or (e.work_day >= month and e.work_day < (month + interval '1 month')::date))),
    '[]'::jsonb);
end;
$$;

create or replace function public.rpc_attendance_location_resolve(
  p_id uuid, p_note text default ''
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  note text := trim(coalesce(p_note,''));
  event public.attendance_events;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal()
     or public.current_role() is distinct from 'ceo' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(note) > 2000 then raise exception 'validation' using errcode = '22023'; end if;
  select * into event from public.attendance_events
    where id = p_id and organization_id = org for update;
  if not found then raise exception 'invalid_state' using errcode = '22023'; end if;
  if event.review_status = 'resolved' and event.reviewed_by = actor and event.review_note = note then
    return;
  end if;
  -- The CEO cannot resolve a flag on their own event; it stays pending.
  if event.review_status <> 'pending' or event.user_id = actor then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  update public.attendance_events
    set review_status = 'resolved', reviewed_by = actor, reviewed_at = now(), review_note = note
    where id = p_id;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
    values (org,actor,'attendance.location.review','attendance_event',p_id,'resolved');
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Workspace payload: role-bound review flags and the new event/request fields
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_workspace(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  role text := public.current_role();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
  policy public.attendance_policies;
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_attendance_policy(org,today);
  return jsonb_build_object(
    'today',today,'month',month,'active',coalesce(actor = any(policy.tracked_users),false),
    'requires_location',policy.geofence is not null,'work_start',policy.work_start,'work_end',policy.work_end,
    'last_action',(select action from public.attendance_events where organization_id = org and user_id = actor and work_day = today order by at desc,id desc limit 1),
    'open_session',coalesce(
      (select max(e.at) from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action in ('clock_in','wfh','business_trip','overtime_start'))
      > coalesce((select max(e.at) from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action in ('clock_out','shift_auto_end')), '-infinity'::timestamptz), false),
    'on_break',coalesce((select e.action = 'break_start' from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action in ('clock_in','wfh','business_trip','clock_out','shift_auto_end','break_start','break_end')
        order by e.at desc, e.id desc limit 1), false),
    'overtime_declared',exists (select 1 from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action = 'overtime_start'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'work_day',e.work_day,'at',e.at,'action',e.action,
      'breaks',p.break_windows,'location_status',e.location_status,'review_status',e.review_status) order by e.at,e.id)
      from public.attendance_events e join public.attendance_policies p on p.id = e.policy_id
      where e.organization_id = org and e.user_id = actor and e.work_day >= month and e.work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'today_events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'work_day',e.work_day,'at',e.at,'action',e.action,
      'location_status',e.location_status,'review_status',e.review_status)
      order by e.at,e.id) from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today),'[]'::jsonb),
    'corrections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'work_day',work_day,'reason',reason,'status',status,
      'decision_note',decision_note) order by created_at desc)
      from public.attendance_corrections where organization_id = org and user_id = actor
      and work_day >= month and work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'start_day',start_day,'end_day',end_day,
      'note',note,'status',status,'created_at',created_at,'decision_note',decision_note,
      'manager_note',manager_note) order by created_at desc)
      from public.attendance_requests where organization_id = org and user_id = actor
      and end_day >= month and start_day < (month + interval '1 month')::date),'[]'::jsonb),
    'can_review_request',role in ('manager','ceo'),
    'request_stage',case when role = 'manager' then 'manager_review'
                         when role = 'ceo' then 'ceo_final' end,
    'can_review_correction',role = 'ceo',
    'can_review_location',role = 'ceo',
    'can_publish_policy',role = 'super_admin',
    'policy',case when policy.id is null then null else jsonb_build_object(
      'id',policy.id,'effective_on',policy.effective_on,'work_start',policy.work_start,'work_end',policy.work_end,
      'break_windows',policy.break_windows,'weekends',policy.weekends,'holidays',policy.holidays,
      'tracked_users',policy.tracked_users,'geofence',policy.geofence,
      'retention_days',policy.retention_days,'kpi_rules',policy.kpi_rules) end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. KPI: approved overtime only; public holiday calendar included
-- ---------------------------------------------------------------------------

create or replace function public.kpi_attendance_days(
  p_org uuid, p_user uuid, p_from date, p_to date, p_today date
)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with days as (
    select d::date as day from generate_series(p_from,p_to,interval '1 day') d
  ), tracked as (
    select d.day,p.work_start,p.work_end,p.weekends,p.holidays
    from days d cross join lateral public.workspace_attendance_policy(p_org,d.day) p
    where p_user = any(p.tracked_users)
  ), presence as (
    select t.day,
      min(e.at) filter (where e.action in ('clock_in','wfh','business_trip')) as first_in,
      max(e.at) filter (where e.action in ('clock_out','shift_auto_end')) as last_out,
      min(e.at) filter (where e.action = 'overtime_start') as overtime_declared_at,
      bool_or(e.action = 'clock_in') as has_office,
      bool_or(e.action in ('clock_in','wfh','business_trip','leave')) as has_presence,
      bool_or(e.action = 'leave') as has_leave_event
    from tracked t left join public.attendance_events e
      on e.organization_id = p_org and e.user_id = p_user and e.work_day = t.day
    group by t.day
  ), flagged as (
    select t.day,t.work_start,t.work_end,t.weekends,t.holidays,
      x.first_in,x.last_out,x.overtime_declared_at,
      coalesce(x.has_office,false) as has_office,
      coalesce(x.has_presence,false) as has_presence,
      extract(dow from t.day)::int = any(t.weekends) as weekend,
      (t.day = any(t.holidays) or public.workspace_is_holiday(p_org,t.day)) as holiday,
      coalesce(x.has_leave_event,false) or exists (
        select 1 from public.attendance_requests r
        where r.organization_id = p_org and r.user_id = p_user and r.kind = 'leave'
          and r.status = 'approved' and t.day between r.start_day and r.end_day) as has_leave
    from tracked t left join presence x on x.day = t.day
  ), computed as (
    select f.*,
      case when f.weekend or f.holiday or f.first_in is null or not f.has_office then 0 else
        greatest(0, extract(epoch from (date_trunc('minute',f.first_in at time zone 'Asia/Ulaanbaatar')
          - (f.day + f.work_start))) / 60) end as late_minutes,
      case when f.overtime_declared_at is null or not exists (
        select 1 from public.attendance_requests r
        where r.organization_id = p_org and r.user_id = p_user and r.kind = 'overtime'
          and r.status = 'approved' and f.day between r.start_day and r.end_day) then 0 else
        greatest(0, round(extract(epoch from (
          coalesce(f.last_out, case when f.day = p_today then now()
            else (f.day + interval '1 day') at time zone 'Asia/Ulaanbaatar' end)
          - greatest(f.first_in + (f.work_end - f.work_start), f.overtime_declared_at, f.first_in)
        )) / 60)) end as overtime_min
    from flagged f
  )
  select jsonb_build_object(
    'days',coalesce(jsonb_agg(jsonb_build_object(
      'day',day,
      'weekendWork',weekend and has_presence and not has_leave,
      'holidayWork',holiday and has_presence and not has_leave,
      'overtimeMin',overtime_min,
      'lateMinutes',late_minutes,
      'fulfilledFlexibleShift',weekend or holiday or late_minutes = 0 or
        coalesce(last_out >= first_in + (work_end - work_start),false)
    ) order by day),'[]'::jsonb),
    'absent',count(*) filter (where day < p_today and not weekend and not holiday
      and not has_presence and not has_leave)
  )
  from computed;
$$;

-- ---------------------------------------------------------------------------
-- 11. Policy publish: tracked users are the approved Employee/Manager/CEO cohort
-- ---------------------------------------------------------------------------

create or replace function public.rpc_publish_attendance_policy(p_policy jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  start_day date := (p_policy->>'effective_on')::date;
  starts time := (p_policy->>'work_start')::time;
  ends time := (p_policy->>'work_end')::time;
  slots jsonb := p_policy->'break_windows';
  geo jsonb := nullif(p_policy->'geofence', 'null'::jsonb);
  retention integer := (p_policy->>'retention_days')::integer;
  tracked uuid[];
  weekends integer[];
  holidays date[];
  new_id uuid;
begin
  if org is null or public.current_role() is distinct from 'super_admin' then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.require_privileged_mfa();
  if start_day is null or start_day < (now() at time zone 'Asia/Ulaanbaatar')::date or starts is null or ends is null or ends <= starts
     or jsonb_typeof(slots) is distinct from 'array' or jsonb_typeof(p_policy->'tracked_users') is distinct from 'array'
     or jsonb_typeof(p_policy->'weekends') is distinct from 'array' or jsonb_typeof(p_policy->'holidays') is distinct from 'array' then
    raise exception 'validation' using errcode = '22023';
  end if;
  select array(select value::uuid from jsonb_array_elements_text(p_policy->'tracked_users')) into tracked;
  select array(select value::integer from jsonb_array_elements_text(p_policy->'weekends')) into weekends;
  select array(select value::date from jsonb_array_elements_text(p_policy->'holidays')) into holidays;
  -- Approved attendance cohort: Employee, Manager and CEO only.
  if exists (select 1 from unnest(tracked) as tracked_user(user_id) where not exists (
       select 1 from public.memberships m where m.organization_id = org and m.user_id = tracked_user.user_id
         and m.status = 'active' and m.role in ('employee','manager','ceo')
     )) or exists (select 1 from unnest(weekends) d where d not between 0 and 6) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(slots) s
    where (s->>'start')::time is null or (s->>'end')::time is null
      or (s->>'start')::time < starts or (s->>'end')::time > ends or (s->>'end')::time <= (s->>'start')::time
  ) or exists (
    select 1 from jsonb_array_elements(slots) with ordinality a(s,n)
    join jsonb_array_elements(slots) with ordinality b(s,n) on a.n < b.n
    where (a.s->>'start')::time < (b.s->>'end')::time and (b.s->>'start')::time < (a.s->>'end')::time
  ) then raise exception 'validation' using errcode = '22023'; end if;
  if geo is not null and not coalesce(
    (geo->>'latitude')::double precision between -90 and 90
    and (geo->>'longitude')::double precision between -180 and 180
    and (geo->>'radius_m')::double precision between 10 and 5000
    and (geo->>'max_accuracy_m')::double precision > 0, false
  ) then raise exception 'validation' using errcode = '22023'; end if;
  insert into public.attendance_policies (
    organization_id, effective_on, approved_by, work_start, work_end, break_windows,
    weekends, holidays, tracked_users, geofence, retention_days, kpi_rules
  ) values (org, start_day, auth.uid(), starts, ends, slots, weekends, holidays, tracked, geo, retention,
            nullif(p_policy->'kpi_rules','null'::jsonb)) returning id into new_id;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
    values (org,auth.uid(),'attendance.publish','attendance_policy',new_id,'');
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Grants
-- ---------------------------------------------------------------------------

revoke all on function public.mongolian_public_holidays(integer),
  public.workspace_is_holiday(uuid,date) from public, anon, authenticated;

revoke all on function public.rpc_attendance_request_decide(uuid,text,text),
  public.rpc_attendance_request_inbox(date),
  public.rpc_attendance_correction_decide(uuid,text,text),
  public.rpc_attendance_correction_inbox(date),
  public.rpc_attendance_location_inbox(date),
  public.rpc_attendance_location_resolve(uuid,text) from public, anon;
grant execute on function public.rpc_attendance_request_decide(uuid,text,text),
  public.rpc_attendance_request_inbox(date),
  public.rpc_attendance_correction_decide(uuid,text,text),
  public.rpc_attendance_correction_inbox(date),
  public.rpc_attendance_location_inbox(date),
  public.rpc_attendance_location_resolve(uuid,text) to authenticated;
