-- The last session boundary resets break state in both reads and writes.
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

  if geofenced and policy.geofence is not null then
    if not coalesce(p_latitude between -90 and 90 and p_longitude between -180 and 180
      and p_accuracy between 0 and (policy.geofence->>'max_accuracy_m')::double precision,false)
    then raise exception 'attendance_location_required' using errcode = '22023'; end if;
    select 12742000 * asin(least(1,sqrt(
      sin(radians(p_latitude - (policy.geofence->>'latitude')::double precision) / 2)^2
      + cos(radians(p_latitude)) * cos(radians((policy.geofence->>'latitude')::double precision))
      * sin(radians(p_longitude - (policy.geofence->>'longitude')::double precision) / 2)^2
    ))) into distance;
    if distance > (policy.geofence->>'radius_m')::double precision then raise exception 'attendance_outside' using errcode = '22023'; end if;
  end if;

  insert into public.attendance_events values
    (p_id,org,actor,policy.id,today,stamp,p_action,geofenced and policy.geofence is not null);
  if geofenced and policy.geofence is not null and policy.retention_days is not null then
    insert into public.attendance_locations values
      (p_id,p_latitude,p_longitude,p_accuracy,stamp + make_interval(days => policy.retention_days));
  end if;
  return p_id;
end;
$$;

create or replace function public.rpc_attendance_workspace(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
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
      'breaks',p.break_windows) order by e.at,e.id)
      from public.attendance_events e join public.attendance_policies p on p.id = e.policy_id
      where e.organization_id = org and e.user_id = actor and e.work_day >= month and e.work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'today_events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'work_day',e.work_day,'at',e.at,'action',e.action)
      order by e.at,e.id) from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today),'[]'::jsonb),
    'corrections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'work_day',work_day,'reason',reason,'status',status,'decision_note',decision_note) order by created_at desc)
      from public.attendance_corrections where organization_id = org and user_id = actor
      and work_day >= month and work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'start_day',start_day,'end_day',end_day,
      'note',note,'status',status,'created_at',created_at,'decision_note',decision_note) order by created_at desc)
      from public.attendance_requests where organization_id = org and user_id = actor
      and end_day >= month and start_day < (month + interval '1 month')::date),'[]'::jsonb),
    'can_review_request',public.has_permission('attendance.request.approve'),
    'can_review_correction',public.has_permission('attendance.review'),
    'can_publish_policy',public.current_role() = 'super_admin',
    'policy',case when policy.id is null then null else jsonb_build_object(
      'id',policy.id,'effective_on',policy.effective_on,'work_start',policy.work_start,'work_end',policy.work_end,
      'break_windows',policy.break_windows,'weekends',policy.weekends,'holidays',policy.holidays,
      'tracked_users',policy.tracked_users,'geofence',policy.geofence,
      'retention_days',policy.retention_days,'kpi_rules',policy.kpi_rules) end
  );
end;
$$;
