-- Phase 4: KPI overtime, elapsed-day detail, team access and month history.
--
-- Day semantics follow the verified reference formulas:
--   presence  = clock_in | wfh | business_trip
--   required  = first_in + (work_end - work_start)
--   overtime  = from max(required, overtime_start, first_in) to the session close (or now
--               on the current day / end of the day in the past), only when overtime_start exists
--   absence   = past working day with no presence and no approved leave covering the day
--   weekend/holiday work = weekend/holiday with presence and no approved leave

create function public.kpi_attendance_days(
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
      t.day = any(t.holidays) as holiday,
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
      case when f.overtime_declared_at is null then 0 else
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

-- Shared task input for the personal and team scores (identical visibility rules).
create function public.kpi_task_input(p_org uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with recursive cohort as (
    select t.id, t.parent_id, t.id as root_id, t.primary_assignee_id, t.status, t.due_date
    from public.tasks t join public.projects p on p.id = t.project_id
    where p.organization_id = p_org and not p.archived and not t.archived and t.parent_id is null
      and public.can_view_project(p.id)
    union all
    select t.id,t.parent_id,c.root_id,t.primary_assignee_id,t.status,t.due_date
    from public.tasks t join cohort c on c.id = t.parent_id
    where not t.archived
  ), roots as (
    select c.id, c.primary_assignee_id, c.status, c.due_date from cohort c where c.id = c.root_id
    and exists (select 1 from cohort d where d.root_id = c.id
      and d.due_date >= p_from and d.due_date < p_from + interval '1 month')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'lead', r.primary_assignee_id,'status',case when r.status = 'done' then 'Published' else r.status::text end,'deadline',r.due_date,
    'subtasks',coalesce((select jsonb_agg(jsonb_build_object(
      'assignee',c.primary_assignee_id,'status',case when c.status = 'done' then 'Published' else c.status::text end,'date',c.due_date
      )) from cohort c where c.root_id = r.id and c.id <> r.id),'[]'::jsonb),
    'workReports',coalesce((select jsonb_agg(jsonb_build_object('rating',k.rating,'scope',k.scope,'staffName',w.author_id))
       from public.kpi_work_report_ratings k join public.written_reports w on w.id = k.report_id
       join cohort c on c.id = w.task_id where c.root_id = r.id and w.organization_id = p_org
         and w.status = 'approved' and k.report_version = w.current_version
    ),'[]'::jsonb)
  )), '[]'::jsonb) from roots r;
$$;

create or replace function public.rpc_kpi_workspace(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  score_month date := date_trunc('month',coalesce(p_month,today))::date;
  effective_day date := least(today,(score_month + interval '1 month' - interval '1 day')::date);
  policy public.attendance_policies;
  kpi jsonb;
  snap public.kpi_monthly_snapshots;
begin
  if org is null or actor is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_attendance_policy(org,effective_day);
  if score_month > today or policy.id is null or policy.kpi_rules is null or not actor = any(policy.tracked_users) then
    return jsonb_build_object('active',false,'month',score_month,
      'can_read_team',public.has_permission('kpi.team.read'));
  end if;
  -- The historical score is frozen once a snapshot has been taken for a closed month.
  if score_month < date_trunc('month',today)::date then
    select * into snap from public.kpi_monthly_snapshots s where s.organization_id = org and s.user_id = actor
      and s.month = score_month and s.policy_id = policy.id and s.as_of = effective_day;
    if found then
      return jsonb_build_object('active',true,'month',score_month,'task',snap.task_score,
        'attendance',snap.attendance_score,'can_read_team',public.has_permission('kpi.team.read'));
    end if;
  end if;
  kpi := public.kpi_attendance_days(org,actor,score_month,effective_day,today);
  snap.task_score := public.ventura_task_kpi(actor::text,
    public.kpi_task_input(org,score_month,effective_day),effective_day,policy.kpi_rules);
  snap.attendance_score := public.ventura_attendance_kpi(kpi->'days',(kpi->>'absent')::int,policy.kpi_rules);
  insert into public.kpi_monthly_snapshots values (org,actor,policy.id,score_month,effective_day,snap.task_score,snap.attendance_score)
  on conflict (organization_id,user_id,policy_id,month,as_of) do update set
    task_score = excluded.task_score, attendance_score = excluded.attendance_score;
  return jsonb_build_object('active',true,'month',score_month,'task',snap.task_score,
    'attendance',snap.attendance_score,'days',kpi->'days',
    'can_read_team',public.has_permission('kpi.team.read'));
end;
$$;

-- Team scores require kpi.team.read and AAL2. Closed months reuse the frozen personal
-- snapshot when one exists, so a retroactive policy cannot disagree with the member's view.
create function public.rpc_kpi_team(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  score_month date := date_trunc('month',coalesce(p_month,today))::date;
  effective_day date := least(today,(score_month + interval '1 month' - interval '1 day')::date);
  policy public.attendance_policies;
  task_data jsonb;
  kpi jsonb;
  mem record;
  snap public.kpi_monthly_snapshots;
  result jsonb := '[]'::jsonb;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal()
     or not public.has_permission('kpi.team.read') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if score_month > today then
    return jsonb_build_object('active',false,'month',score_month,'members','[]'::jsonb);
  end if;
  select * into policy from public.workspace_attendance_policy(org,effective_day);
  if policy.id is null or policy.kpi_rules is null then
    return jsonb_build_object('active',false,'month',score_month,'members','[]'::jsonb);
  end if;
  task_data := public.kpi_task_input(org,score_month,effective_day);
  for mem in
    select m.user_id, pr.first_name, pr.last_name
    from public.memberships m join public.profiles pr on pr.id = m.user_id
    where m.organization_id = org and m.status = 'active' and m.role in ('ceo','manager','employee')
      and m.user_id = any(policy.tracked_users)
    order by pr.first_name, pr.last_name, m.user_id
  loop
    select * into snap from public.kpi_monthly_snapshots s
      where s.organization_id = org and s.user_id = mem.user_id and s.month = score_month
        and s.policy_id = policy.id and s.as_of = effective_day;
    if score_month < date_trunc('month',today)::date and found then
      result := result || jsonb_build_array(jsonb_build_object('user_id',mem.user_id,
        'name',trim(coalesce(mem.first_name,'') || ' ' || coalesce(mem.last_name,'')),
        'task',snap.task_score,'attendance',snap.attendance_score));
      continue;
    end if;
    kpi := public.kpi_attendance_days(org,mem.user_id,score_month,effective_day,today);
    result := result || jsonb_build_array(jsonb_build_object('user_id',mem.user_id,
      'name',trim(coalesce(mem.first_name,'') || ' ' || coalesce(mem.last_name,'')),
      'task',public.ventura_task_kpi(mem.user_id::text,task_data,effective_day,policy.kpi_rules),
      'attendance',public.ventura_attendance_kpi(kpi->'days',(kpi->>'absent')::int,policy.kpi_rules)));
  end loop;
  return jsonb_build_object('active',true,'month',score_month,'members',result);
end;
$$;

create function public.rpc_kpi_history(p_months integer default 12)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  span integer := least(greatest(coalesce(p_months,12),1),60);
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('month',s.month,'as_of',s.as_of,
      'task',s.task_score,'attendance',s.attendance_score) order by s.month desc)
    from (select distinct on (month) * from public.kpi_monthly_snapshots
      where organization_id = org and user_id = actor
        and month >= (date_trunc('month',today) - make_interval(months => span - 1))::date
      order by month desc, as_of desc) s),'[]'::jsonb);
end;
$$;

revoke all on function public.kpi_attendance_days(uuid,uuid,date,date,date),
  public.kpi_task_input(uuid,date,date) from public, anon, authenticated;
revoke all on function public.rpc_kpi_team(date), public.rpc_kpi_history(integer) from public, anon;
grant execute on function public.rpc_kpi_team(date), public.rpc_kpi_history(integer) to authenticated;
