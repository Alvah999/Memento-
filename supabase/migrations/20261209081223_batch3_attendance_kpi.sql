-- Policies are prospective versions. There is no active seed policy.
create table public.attendance_policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  effective_on date not null,
  approved_by uuid not null references public.profiles(id),
  approved_at timestamptz not null default now(),
  work_start time not null,
  work_end time not null check (work_end > work_start),
  break_windows jsonb not null,
  weekends integer[] not null,
  holidays date[] not null,
  tracked_users uuid[] not null,
  geofence jsonb,
  retention_days integer check (retention_days > 0),
  kpi_rules jsonb,
  unique (organization_id, effective_on)
);

create table public.attendance_events (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id),
  policy_id uuid not null references public.attendance_policies(id),
  work_day date not null,
  at timestamptz not null default now(),
  action text not null check (action in ('clock_in','clock_out')),
  location_verified boolean not null
);
create index attendance_events_user_day on public.attendance_events(organization_id,user_id,work_day,at);
create table public.attendance_locations (
  event_id uuid primary key references public.attendance_events(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy double precision not null,
  expires_at timestamptz not null
);

create table public.attendance_corrections (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id),
  work_day date not null,
  reason text not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending'
);

alter table public.attendance_policies enable row level security;
alter table public.attendance_events enable row level security;
alter table public.attendance_locations enable row level security;
alter table public.attendance_corrections enable row level security;
revoke all on public.attendance_policies, public.attendance_events, public.attendance_locations,
  public.attendance_corrections from public, anon, authenticated;

create function public.rpc_publish_attendance_policy(p_policy jsonb)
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
  if exists (select 1 from unnest(tracked) as tracked_user(user_id) where not exists (
       select 1 from public.memberships m where m.organization_id = org and m.user_id = tracked_user.user_id and m.status = 'active' and m.role <> 'client'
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

create function public.workspace_attendance_policy(p_org uuid, p_day date)
returns public.attendance_policies language sql stable security definer set search_path = ''
as $$
  select p from public.attendance_policies p where p.organization_id = p_org and p.effective_on <= p_day
  order by p.effective_on desc limit 1;
$$;
revoke all on function public.workspace_attendance_policy(uuid,date) from public, anon, authenticated;

create function public.rpc_attendance_clock(
  p_id uuid, p_action text, p_latitude double precision default null,
  p_longitude double precision default null, p_accuracy double precision default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  stamp timestamptz;
  today date;
  policy public.attendance_policies;
  previous public.attendance_events;
  distance double precision;
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or p_action not in ('clock_in','clock_out') then raise exception 'validation' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(org::text || actor::text || ':attendance', 0));
  select * into previous from public.attendance_events where id = p_id;
  if found then
    if previous.organization_id <> org or previous.user_id <> actor or previous.action <> p_action then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
    return p_id;
  end if;
  stamp := clock_timestamp();
  today := (stamp at time zone 'Asia/Ulaanbaatar')::date;
  select * into policy from public.workspace_attendance_policy(org,today);
  if policy.id is null or not actor = any(policy.tracked_users) then
    raise exception 'attendance_inactive' using errcode = '22023';
  end if;
  select * into previous from public.attendance_events
    where organization_id = org and user_id = actor and work_day = today order by at desc,id desc limit 1;
  if coalesce(previous.action,'clock_out') = p_action then raise exception 'invalid_state' using errcode = '22023'; end if;
  if policy.geofence is not null then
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
  insert into public.attendance_events values (p_id,org,actor,policy.id,today,stamp,p_action,policy.geofence is not null);
  if policy.geofence is not null and policy.retention_days is not null then
    insert into public.attendance_locations values (p_id,p_latitude,p_longitude,p_accuracy,stamp + make_interval(days => policy.retention_days));
  end if;
  return p_id;
end;
$$;

create function public.rpc_attendance_correction(p_id uuid, p_day date, p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  row public.attendance_corrections;
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or p_day is null or p_day > (now() at time zone 'Asia/Ulaanbaatar')::date
     or length(trim(coalesce(p_reason,''))) not between 1 and 2000 then raise exception 'validation' using errcode = '22023'; end if;
  if not exists (select 1 from public.workspace_attendance_policy(org,p_day) p where actor = any(p.tracked_users)) then
    raise exception 'attendance_inactive' using errcode = '22023';
  end if;
  insert into public.attendance_corrections (id,organization_id,user_id,work_day,reason)
    values (p_id,org,actor,p_day,trim(p_reason)) on conflict do nothing;
  if not found then
    select * into row from public.attendance_corrections where id = p_id and organization_id = org and user_id = actor;
    if not found or row.work_day <> p_day or row.reason <> trim(p_reason) then raise exception 'edit_conflict' using errcode = '40001'; end if;
  end if;
  return p_id;
end;
$$;

create function public.rpc_attendance_workspace(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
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
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'work_day',e.work_day,'at',e.at,'action',e.action,
      'breaks',p.break_windows) order by e.at,e.id)
      from public.attendance_events e join public.attendance_policies p on p.id = e.policy_id
      where e.organization_id = org and e.user_id = actor and e.work_day >= month and e.work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'corrections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'work_day',work_day,'reason',reason,'status',status) order by created_at desc)
      from public.attendance_corrections where organization_id = org and user_id = actor
      and work_day >= month and work_day < (month + interval '1 month')::date),'[]'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_publish_attendance_policy(jsonb), public.rpc_attendance_clock(uuid,text,double precision,double precision,double precision),
  public.rpc_attendance_correction(uuid,date,text), public.rpc_attendance_workspace(date) from public, anon;
grant execute on function public.rpc_publish_attendance_policy(jsonb), public.rpc_attendance_clock(uuid,text,double precision,double precision,double precision),
  public.rpc_attendance_correction(uuid,date,text), public.rpc_attendance_workspace(date) to authenticated;
-- Ventura's rating is explicit. Approval of a written report alone has no KPI impact.
create table public.kpi_work_report_ratings (
  report_id uuid primary key references public.written_reports(id),
  report_version integer not null,
  rating text not null check (rating in ('positive','negative')),
  scope text not null check (scope in ('staff','project')),
  reviewer_id uuid not null references public.profiles(id),
  rated_at timestamptz not null default now()
);
create table public.kpi_monthly_snapshots (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id),
  policy_id uuid not null references public.attendance_policies(id),
  month date not null,
  as_of date not null,
  task_score jsonb not null,
  attendance_score jsonb not null,
  primary key (organization_id,user_id,policy_id,month,as_of)
);
alter table public.kpi_work_report_ratings enable row level security;
alter table public.kpi_monthly_snapshots enable row level security;
revoke all on public.kpi_work_report_ratings, public.kpi_monthly_snapshots from public, anon, authenticated;

create function public.rpc_rate_kpi_report(p_id uuid, p_rating text, p_scope text)
returns void language plpgsql security definer set search_path = ''
as $$
declare report public.written_reports;
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('report.approve') or not public.can_view_written_report(p_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into report from public.written_reports where id = p_id and organization_id = public.current_org_id() for update;
  if not found or report.status <> 'approved' or report.kind <> 'work' or report.task_id is null or report.author_id = auth.uid()
     or p_rating not in ('positive','negative') or p_scope not in ('staff','project') then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.kpi_work_report_ratings values (p_id,report.current_version,p_rating,p_scope,auth.uid(),now())
  on conflict (report_id) do update set report_version = excluded.report_version, rating = excluded.rating,
    scope = excluded.scope, reviewer_id = excluded.reviewer_id, rated_at = excluded.rated_at;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
  values (report.organization_id,auth.uid(),'kpi.rate','written_report',p_id,p_rating);
end;
$$;

-- Ventura js/ventura-logic.js: computeStreamlinedKpi. Identity values are stable
-- canonical IDs rather than display names. Callers supply explicit versioned rules.
create function public.rpc_kpi_report_rating(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('report.approve') or not public.can_view_written_report(p_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select jsonb_build_object('rating',k.rating,'scope',k.scope)
    from public.kpi_work_report_ratings k join public.written_reports w on w.id = k.report_id
    where w.id = p_id and w.organization_id = public.current_org_id() and w.status = 'approved'
      and w.current_version = k.report_version and w.author_id <> auth.uid());
end;
$$;
revoke all on function public.rpc_kpi_report_rating(uuid) from public, anon;
grant execute on function public.rpc_kpi_report_rating(uuid) to authenticated;

create function public.ventura_task_kpi(p_staff text, p_tasks jsonb, p_today date, p_rules jsonb)
returns jsonb language sql immutable set search_path = ''
as $$
  with tasks as (
    select t,
      coalesce(t->>'lead' = p_staff,false) as lead,
      exists (select 1 from jsonb_array_elements(coalesce(t->'subtasks','[]'::jsonb)) s where s->>'assignee' = p_staff) as support
    from jsonb_array_elements(p_tasks) t
    where not coalesce((t->>'archived')::boolean,false)
  ), units as (
    select s->>'status' as status, coalesce(s->>'date',t->>'deadline')::date as due
    from tasks cross join lateral jsonb_array_elements(coalesce(t->'subtasks','[]'::jsonb)) s
    where lead or s->>'assignee' = p_staff
    union all
    select t->>'status', coalesce(t->>'deadline',t->>'date')::date
    from tasks where lead and jsonb_array_length(coalesce(t->'subtasks','[]'::jsonb)) = 0
  ), reports as (
    select case
      when lower(r->>'rating') in ('positive','+','plus','pos','good') then 'positive'
      when lower(r->>'rating') in ('negative','-','minus','neg','bad') then 'negative'
    end as rating
    from tasks cross join lateral jsonb_array_elements(coalesce(t->'workReports','[]'::jsonb)) r
    where (lower(coalesce(r->>'scope','')) = 'project' or coalesce(trim(r->>'staffName'),'') = '') and (lead or support)
       or (lower(coalesce(r->>'scope','')) <> 'project' and trim(r->>'staffName') = trim(p_staff))
  ), counters as (
    select (select count(*) from tasks where lead) as leads,
      (select count(*) from tasks where support and not lead) as supports,
      (select count(*) from units where status not in ('Published','Finished','Cancelled','Reject') and due < p_today) as overdue,
      (select count(*) from reports where rating = 'positive') as positive,
      (select count(*) from reports where rating = 'negative') as negative
  ), metrics as (
    select *, -overdue * abs((p_rules->>'overduePenalty')::numeric) as deduction,
      positive * abs((p_rules->>'positiveImpact')::numeric) - negative * abs((p_rules->>'negativeImpact')::numeric) as impact
    from counters
  )
  select jsonb_build_object('leadCount',leads,'supportCount',supports,'overdueCount',overdue,'overdueDeduction',deduction,
    'positiveReports',positive,'negativeReports',negative,'reportImpact',impact,'score',deduction + impact) from metrics;
$$;

-- Ventura index.html: scoreAttendanceMonth. Currency and prototype weights are unrelated.
create function public.ventura_attendance_kpi(p_days jsonb, p_absent integer, p_rules jsonb)
returns jsonb language sql immutable set search_path = ''
as $$
  with c as (
    select coalesce(sum(case when (p_rules->>'flexibleShiftNeutralizeLate')::boolean
      and (d->>'fulfilledFlexibleShift')::boolean then 0 else (d->>'lateMinutes')::numeric end),0) as late_minutes,
      count(*) filter (where (d->>'weekendWork')::boolean) as weekend_days,
      count(*) filter (where (d->>'holidayWork')::boolean) as holiday_days,
      coalesce(sum((d->>'overtimeMin')::numeric),0) as overtime_minutes
    from jsonb_array_elements(p_days) d
  ), metrics as (
    select *, floor(late_minutes / greatest(1,(p_rules->>'lateBlockMinutes')::numeric)) as late_blocks from c
  )
  select jsonb_build_object('lateMinutes',late_minutes,'lateBlocks',late_blocks,'absentDays',p_absent,
    'weekendDays',weekend_days,'holidayDays',holiday_days,'overtimeMin',overtime_minutes,'score',
    floor((late_blocks * (p_rules->>'latePenalty')::numeric + p_absent * (p_rules->>'absencePenalty')::numeric
      + weekend_days * (p_rules->>'weekendWorkBonus')::numeric + holiday_days * (p_rules->>'holidayWorkBonus')::numeric
      + overtime_minutes / 60 * (p_rules->>'overtimeBonusPerHour')::numeric) * 10 + 0.5) / 10)
  from metrics;
$$;
revoke all on function public.ventura_task_kpi(text,jsonb,date,jsonb), public.ventura_attendance_kpi(jsonb,integer,jsonb)
from public, anon, authenticated;

create function public.rpc_kpi_workspace(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  score_month date := date_trunc('month',coalesce(p_month,today))::date;
  effective_day date := least(today,(score_month + interval '1 month' - interval '1 day')::date);
  policy public.attendance_policies;
  day_data jsonb;
  absent integer;
  task_data jsonb;
  snap public.kpi_monthly_snapshots;
begin
  if org is null or actor is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_attendance_policy(org,effective_day);
  if score_month > today or policy.id is null or policy.kpi_rules is null or not actor = any(policy.tracked_users) then
    return jsonb_build_object('active',false,'month',score_month);
  end if;
  -- The historical score is frozen once a snapshot has been taken for a closed month.
  if score_month < date_trunc('month',today)::date then
    select * into snap from public.kpi_monthly_snapshots s where s.organization_id = org and s.user_id = actor
      and s.month = score_month and s.policy_id = policy.id and s.as_of = effective_day;
    if found then return jsonb_build_object('active',true,'month',score_month,'task',snap.task_score,'attendance',snap.attendance_score); end if;
  end if;
  with recursive cohort as (
    select t.id, t.parent_id, t.id as root_id, t.primary_assignee_id, t.status, t.due_date
    from public.tasks t join public.projects p on p.id = t.project_id
    where p.organization_id = org and not p.archived and not t.archived and t.parent_id is null and public.can_view_project(p.id)
    union all
    select t.id,t.parent_id,c.root_id,t.primary_assignee_id,t.status,t.due_date from public.tasks t join cohort c on c.id = t.parent_id
    where not t.archived
  ), roots as (
    select c.id, c.primary_assignee_id, c.status, c.due_date from cohort c where c.id = c.root_id
    and exists (select 1 from cohort d where d.root_id = c.id and d.due_date >= score_month and d.due_date < score_month + interval '1 month')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'lead', r.primary_assignee_id,'status',case when r.status = 'done' then 'Published' else r.status::text end,'deadline',r.due_date,
    'subtasks',coalesce((select jsonb_agg(jsonb_build_object(
      'assignee',c.primary_assignee_id,'status',case when c.status = 'done' then 'Published' else c.status::text end,'date',c.due_date
      )) from cohort c where c.root_id = r.id and c.id <> r.id),'[]'::jsonb),
    'workReports',coalesce((select jsonb_agg(jsonb_build_object('rating',k.rating,'scope',k.scope,'staffName',w.author_id))
       from public.kpi_work_report_ratings k join public.written_reports w on w.id = k.report_id
       join cohort c on c.id = w.task_id where c.root_id = r.id and w.organization_id = org
         and w.status = 'approved' and k.report_version = w.current_version
    ),'[]'::jsonb)
  )), '[]'::jsonb) into task_data from roots r;

  with days as (
    select d::date as day from generate_series(score_month,effective_day,interval '1 day') d
  ), tracked as (
    select d.day,p.work_start,p.work_end,p.weekends,p.holidays,p.break_windows,p.kpi_rules
    from days d cross join lateral public.workspace_attendance_policy(org,d.day) p
    where actor = any(p.tracked_users)
  ), metrics as (
    select x.*,
      extract(dow from x.day)::int = any(x.weekends) as weekend,
      x.day = any(x.holidays) as holiday,
      min(e.at) filter (where e.action = 'clock_in') as first_in,
      max(e.at) filter (where e.action = 'clock_out') as last_out
    from tracked x left join public.attendance_events e on e.organization_id = org and e.user_id = actor and e.work_day = x.day
    group by x.day,x.work_start,x.work_end,x.weekends,x.holidays,x.break_windows,x.kpi_rules
  ), delays as (
    select m.*, case when weekend or holiday or first_in is null then 0 else
      greatest(0,extract(epoch from (date_trunc('minute',first_in at time zone 'Asia/Ulaanbaatar') - (day + work_start))) / 60) end as late
    from metrics m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'weekendWork',weekend and first_in is not null,
    'holidayWork',holiday and first_in is not null,
    'overtimeMin',0,'lateMinutes',late,
    'fulfilledFlexibleShift',weekend or holiday or late = 0 or
      coalesce(last_out >= first_in + (work_end - work_start),false)
  )),'[]'::jsonb), count(*) filter (where day < today and not weekend and not holiday and first_in is null)
  into day_data,absent from delays;

  snap.task_score := public.ventura_task_kpi(actor::text,task_data,effective_day,policy.kpi_rules);
  snap.attendance_score := public.ventura_attendance_kpi(day_data,absent,policy.kpi_rules);
  insert into public.kpi_monthly_snapshots values (org,actor,policy.id,score_month,effective_day,snap.task_score,snap.attendance_score)
  on conflict (organization_id,user_id,policy_id,month,as_of) do update set
    task_score = excluded.task_score, attendance_score = excluded.attendance_score;
  return jsonb_build_object('active',true,'month',score_month,'task',snap.task_score,'attendance',snap.attendance_score);
end;
$$;

revoke all on function public.rpc_rate_kpi_report(uuid,text,text), public.rpc_kpi_workspace(date) from public, anon;
grant execute on function public.rpc_rate_kpi_report(uuid,text,text), public.rpc_kpi_workspace(date) to authenticated;
