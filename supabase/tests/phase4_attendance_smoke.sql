-- Phase 4 + Batch 06 smoke: approved attendance policy, schedule/break math, holiday
-- calendar, Manager-approved overtime, two-stage leave/WFH/trip approval, CEO-only
-- correction review, non-blocking location verification with a CEO review queue,
-- team KPI, KPI history, policy publishing and equipment metadata.
--
-- Run as the database owner on the isolated Supabase stack after all migrations:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase4_attendance_smoke.sql
--
-- Every fixture is confined to the dedicated organization 00000000-...-0000000000f4 so the
-- demo seed organization is never touched. Role claims are simulated per user with
-- request.jwt.claims inside this single transaction (AAL2 included: privileged RPCs always
-- require AAL2 regardless of role).
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f4';
  brand uuid := '00000000-0000-4000-8000-0000000000b4';
  emp uuid := '00000000-0000-4000-8000-000000000101';
  mgr uuid := '00000000-0000-4000-8000-000000000102';
  emp2 uuid := '00000000-0000-4000-8000-000000000103';
  su uuid := '00000000-0000-4000-8000-000000000104';
  ceo uuid := '00000000-0000-4000-8000-000000000105';
  cli uuid := '00000000-0000-4000-8000-000000000106';

  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  dow integer;
  w1 date;            -- latest Wednesday strictly before today (late arrival fixture)
  w2 date;            -- latest Thursday strictly before today (approved overtime fixture)
  sat date;           -- latest Saturday strictly before today
  hol date;           -- latest Tuesday strictly before today (policy holiday)
  leave_day date;     -- latest Friday strictly before today (approved leave fixture)
  tomorrow date := today + 1;
  company_hol date;    -- latest Monday strictly before today (company holiday calendar)
  closed_day date;     -- the last working Wednesday of the previous month
  closed_month date;
  old_out uuid := gen_random_uuid();
  leave_today uuid := gen_random_uuid();
  frozen jsonb;
  pol uuid;
  res jsonb;
  hist jsonb;
  team jsonb;

  r_wfh uuid := '00000000-0000-4000-8000-000000000201';
  r_leave uuid := '00000000-0000-4000-8000-000000000203';
  r_cancel uuid := '00000000-0000-4000-8000-000000000204';
  r_reject uuid := '00000000-0000-4000-8000-000000000205';
  r_ceo uuid := '00000000-0000-4000-8000-000000000206';
  r_mgr uuid := '00000000-0000-4000-8000-000000000207';
  r_ot uuid := '00000000-0000-4000-8000-000000000208';
  r_ot2 uuid := '00000000-0000-4000-8000-000000000209';
  r_ot3 uuid := '00000000-0000-4000-8000-000000000210';

  e_clock_in uuid := '00000000-0000-4000-8000-000000000301';
  e_break_start uuid := '00000000-0000-4000-8000-000000000302';
  e_break_end uuid := '00000000-0000-4000-8000-000000000303';
  e_overtime uuid := '00000000-0000-4000-8000-000000000304';
  e_clock_out uuid := '00000000-0000-4000-8000-000000000305';
  e_wfh uuid := '00000000-0000-4000-8000-000000000306';
  e_wfh_out uuid := '00000000-0000-4000-8000-000000000307';
  e_trip uuid := '00000000-0000-4000-8000-000000000308';
  e_trip_out uuid := '00000000-0000-4000-8000-000000000309';

  loc_acc uuid := gen_random_uuid();      -- clock-in rejected for accuracy
  loc_acc_out uuid := gen_random_uuid();
  loc_out uuid := gen_random_uuid();      -- clock-in outside the geofence
  loc_out_out uuid := gen_random_uuid();
  loc_none uuid := gen_random_uuid();     -- clock-in without any location
  loc_none_out uuid := gen_random_uuid();
  loc_ok uuid := gen_random_uuid();
  loc_break uuid := gen_random_uuid();
  loc_ok_out uuid := gen_random_uuid();
  ceo_flag uuid := gen_random_uuid();     -- the CEO's own flagged event
  ceo_flag_out uuid := gen_random_uuid();

  c1 uuid := '00000000-0000-4000-8000-000000000401';
  c2 uuid := '00000000-0000-4000-8000-000000000402';
  asset1 uuid := '00000000-0000-4000-8000-000000000501';

  att_rules jsonb := '{"lateBlockMinutes":10,"latePenalty":-5,"absencePenalty":-50,
    "weekendWorkBonus":10,"holidayWorkBonus":15,"overtimeBonusPerHour":5,
    "flexibleShiftEnabled":true,"flexibleShiftNeutralizeLate":false}';
  task_rules jsonb := '{"overduePenalty":4,"positiveImpact":7,"negativeImpact":-3}';
  rules jsonb := att_rules || task_rules;
  failures text[] := array[]::text[];
begin
  dow := extract(dow from today)::int;
  w1 := today - (case when (dow - 3 + 7) % 7 = 0 then 7 else (dow - 3 + 7) % 7 end);
  w2 := today - (case when (dow - 4 + 7) % 7 = 0 then 7 else (dow - 4 + 7) % 7 end);
  sat := today - (case when (dow - 6 + 7) % 7 = 0 then 7 else (dow - 6 + 7) % 7 end);
  hol := today - (case when (dow - 2 + 7) % 7 = 0 then 7 else (dow - 2 + 7) % 7 end);
  leave_day := today - (case when (dow - 5 + 7) % 7 = 0 then 7 else (dow - 5 + 7) % 7 end);
  company_hol := hol - 1;   -- the Monday before the policy holiday
  closed_day := date_trunc('month',today)::date - 1;
  closed_day := closed_day - ((extract(dow from closed_day)::int + 4) % 7);
  closed_month := date_trunc('month',closed_day)::date;

  -- ---------------------------------------------------------------- fixtures
  -- Deterministic reruns: clear only this fixture organization's rows.
  delete from public.kpi_monthly_snapshots where organization_id = org;
  delete from public.attendance_events where organization_id = org;
  delete from public.attendance_requests where organization_id = org;
  delete from public.attendance_corrections where organization_id = org;
  delete from public.attendance_policies where organization_id = org;
  delete from public.holidays where organization_id = org;
  delete from public.equipment_assets where organization_id = org;
  delete from public.notifications where recipient_id in (emp, mgr, emp2, su, ceo, cli);

  insert into public.organizations (id, name, slug)
    values (org, 'Phase 4 Smoke Org', 'phase4-smoke-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Phase 4 Smoke Brand')
    on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (emp, 'phase4-emp@example.test', now(), '{"first_name":"Phase","last_name":"Employee"}'),
    (mgr, 'phase4-mgr@example.test', now(), '{"first_name":"Phase","last_name":"Manager"}'),
    (emp2, 'phase4-emp2@example.test', now(), '{"first_name":"Phase","last_name":"EmployeeTwo"}'),
    (su, 'phase4-super@example.test', now(), '{"first_name":"Phase","last_name":"Super"}'),
    (ceo, 'phase4-ceo@example.test', now(), '{"first_name":"Phase","last_name":"Ceo"}'),
    (cli, 'phase4-client@example.test', now(), '{"first_name":"Phase","last_name":"Client"}')
    on conflict (id) do nothing;
  insert into public.profiles (id, email)
    select id, email from auth.users where id in (emp, mgr, emp2, su, ceo, cli)
    on conflict (id) do nothing;
  update public.profiles set first_name = 'Phase', last_name = 'Employee', is_active = true where id = emp;
  update public.profiles set first_name = 'Phase', last_name = 'Manager', is_active = true where id = mgr;
  update public.profiles set first_name = 'Phase', last_name = 'EmployeeTwo', is_active = true where id = emp2;
  update public.profiles set first_name = 'Phase', last_name = 'Super', is_active = true where id = su;
  update public.profiles set first_name = 'Phase', last_name = 'Ceo', is_active = true where id = ceo;
  update public.profiles set first_name = 'Phase', last_name = 'Client', is_active = true where id = cli;

  insert into public.memberships (user_id, organization_id, role, status) values
    (emp, org, 'employee', 'active'),
    (mgr, org, 'manager', 'active'),
    (emp2, org, 'employee', 'active'),
    (su, org, 'super_admin', 'active'),
    (ceo, org, 'ceo', 'active'),
    (cli, org, 'client', 'active')
    on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  -- Batch 06 binds attendance review to roles; these configurable permissions stay off.
  update public.role_permissions set allowed = false
    where organization_id = org
      and permission in ('attendance.review','attendance.request.approve','kpi.team.read')
      and role in ('ceo','manager','employee');
  if (select count(*) from public.role_permissions
      where organization_id = org
        and permission in ('attendance.review','attendance.request.approve','kpi.team.read')
        and role in ('ceo','manager','employee') and not allowed) <> 9 then
    failures := failures || 'review permission defaults are not inactive'::text;
  end if;
  insert into public.brand_members (brand_id, user_id) values (brand, mgr)
    on conflict (brand_id, user_id) do nothing;

  -- Approved attendance policy fixture: Mon-Fri 10:00-19:00 with a 13:00-14:00 break,
  -- the approved Employee/Manager/CEO cohort and an empty geofence (no location request).
  insert into public.attendance_policies
    (organization_id, effective_on, approved_by, work_start, work_end, break_windows,
     weekends, holidays, tracked_users, geofence, retention_days, kpi_rules)
    values (org, today - 40, mgr, '10:00', '19:00', '[{"start":"13:00","end":"14:00"}]'::jsonb,
            array[0,6], array[hol], array[emp,mgr,emp2,ceo], null, null, rules)
    on conflict (organization_id, effective_on) do update set
      approved_by = excluded.approved_by, work_start = excluded.work_start,
      work_end = excluded.work_end, break_windows = excluded.break_windows,
      weekends = excluded.weekends, holidays = excluded.holidays,
      tracked_users = excluded.tracked_users, geofence = excluded.geofence,
      retention_days = excluded.retention_days, kpi_rules = excluded.kpi_rules
    returning id into pol;

  -- Configurable company holiday calendar (separate from the statutory list).
  insert into public.holidays (organization_id, date, name)
    values (org, company_hol, 'Company holiday fixture');

  -- Historical attendance fixtures for the formula assertions.
  insert into public.attendance_events
    (id, organization_id, user_id, policy_id, work_day, at, action, location_verified) values
    -- late arrival: 10:07 against a 10:00 start
    (gen_random_uuid(), org, emp, pol, w1,
      (w1 + time '10:07') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, w1,
      (w1 + time '19:00') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    -- approved overtime: 19:00 -> 20:30 after the 10:00-19:00 shift
    (gen_random_uuid(), org, emp, pol, w2,
      (w2 + time '10:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, w2,
      (w2 + time '19:00') at time zone 'Asia/Ulaanbaatar', 'overtime_start', false),
    (gen_random_uuid(), org, emp, pol, w2,
      (w2 + time '20:30') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    -- weekend work
    (gen_random_uuid(), org, emp, pol, sat,
      (sat + time '10:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, sat,
      (sat + time '12:00') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    -- policy holiday work
    (gen_random_uuid(), org, emp, pol, hol,
      (hol + time '10:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, hol,
      (hol + time '19:00') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    -- same overtime shape without an approved request (gating fixture)
    (gen_random_uuid(), org, emp2, pol, w1,
      (w1 + time '10:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp2, pol, w1,
      (w1 + time '19:00') at time zone 'Asia/Ulaanbaatar', 'overtime_start', false),
    (gen_random_uuid(), org, emp2, pol, w1,
      (w1 + time '20:30') at time zone 'Asia/Ulaanbaatar', 'clock_out', false);

  insert into public.attendance_requests
    (id, organization_id, user_id, kind, start_day, end_day, note, status) values
    (r_leave, org, emp2, 'leave', leave_day, leave_day, 'approved leave fixture', 'approved'),
    (r_ot, org, emp, 'overtime', w2, w2, 'approved overtime fixture', 'approved'),
    (r_ot3, org, emp2, 'overtime', closed_day, closed_day, 'closed-month overtime fixture', 'approved');

  -- ------------------------------------------------- 1. schedule, break and holiday math
  res := public.kpi_attendance_days(org, emp, w1, w1, today);
  if (res->'days'->0->>'lateMinutes')::numeric <> 7
     or (res->'days'->0->>'overtimeMin')::numeric <> 0
     or (res->>'absent')::int <> 0 then
    failures := failures || ('late arrival day math mismatch: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, w2, w2, today);
  if (res->'days'->0->>'overtimeMin')::numeric <> 90
     or (res->'days'->0->>'lateMinutes')::numeric <> 0 then
    failures := failures || ('approved overtime day math mismatch: ' || res::text);
  end if;
  -- The same declared overtime without an approved request must not count.
  res := public.kpi_attendance_days(org, emp2, w1, w1, today);
  if (res->'days'->0->>'overtimeMin')::numeric <> 0 then
    failures := failures || ('unapproved overtime counted in the KPI: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, sat, sat, today);
  if not (res->'days'->0->>'weekendWork')::boolean then
    failures := failures || ('weekend work flag missing: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, hol, hol, today);
  if not (res->'days'->0->>'holidayWork')::boolean then
    failures := failures || ('policy holiday work flag missing: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, leave_day, leave_day, today);
  if (res->>'absent')::int <> 1 then
    failures := failures || ('absence without leave mismatch: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp2, leave_day, leave_day, today);
  if (res->>'absent')::int <> 0 then
    failures := failures || ('approved leave did not excuse absence: ' || res::text);
  end if;
  -- Company holiday calendar and statutory national days both excuse absence.
  res := public.kpi_attendance_days(org, emp, company_hol, company_hol, today);
  if (res->>'absent')::int <> 0 then
    failures := failures || ('company holiday did not excuse absence: ' || res::text);
  end if;
  if not public.workspace_is_holiday(org, company_hol)
     or not public.workspace_is_holiday(org, make_date(extract(year from today)::int, 12, 29))
     or public.workspace_is_holiday(org, w1) then
    failures := failures || 'holiday calendar resolution is wrong'::text;
  end if;

  -- --------------------------------------- 1b. Manager-approved overtime (no self-approval)
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp2, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request(r_ot2, 'overtime', w1, w1, 'overtime for the launch');
  begin
    perform public.rpc_attendance_request_decide(r_ot2, 'approved', 'self');
    failures := failures || 'employee approved their own overtime'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('self overtime approval: excluded with ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request_decide(r_ot2, 'approved', 'approved by manager');
  if not exists (select 1 from public.attendance_requests where id = r_ot2
      and status = 'approved' and decided_by = mgr and manager_decided_by = mgr) then
    failures := failures || 'manager overtime approval did not persist'::text;
  end if;
  if not exists (select 1 from public.notifications
      where recipient_id = emp2 and kind = 'attendance_request'
        and dedup_key = 'attendance-request:' || r_ot2::text) then
    failures := failures || 'overtime approval did not notify the author'::text;
  end if;
  res := public.kpi_attendance_days(org, emp2, w1, w1, today);
  if (res->'days'->0->>'overtimeMin')::numeric <> 90 then
    failures := failures || ('approved overtime was not counted: ' || res::text);
  end if;

  -- ------------------------------------------------- 2. clock action state machine
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_clock(e_clock_in, 'clock_in', null::double precision, null::double precision, null::double precision);
  perform public.rpc_attendance_clock(e_clock_in, 'clock_in', null::double precision, null::double precision, null::double precision);
  perform public.rpc_attendance_clock(e_break_start, 'break_start', null::double precision, null::double precision, null::double precision);
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'break_start', null::double precision, null::double precision, null::double precision);
    failures := failures || 'duplicate break_start was accepted'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('duplicate break_start: excluded with ' || sqlerrm); end if;
  end;
  perform public.rpc_attendance_clock(e_break_end, 'break_end', null::double precision, null::double precision, null::double precision);
  perform public.rpc_attendance_clock(e_overtime, 'overtime_start', null::double precision, null::double precision, null::double precision);
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'overtime_start', null::double precision, null::double precision, null::double precision);
    failures := failures || 'duplicate overtime_start was accepted'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('duplicate overtime_start: excluded with ' || sqlerrm); end if;
  end;
  perform public.rpc_attendance_clock(e_clock_out, 'clock_out', null::double precision, null::double precision, null::double precision);
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'clock_out', null::double precision, null::double precision, null::double precision);
    failures := failures || 'clock_out without an open session was accepted'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('clock_out without session: excluded with ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'wfh', null::double precision, null::double precision, null::double precision);
    failures := failures || 'wfh without an approved request was accepted'::text;
  exception when others then
    if sqlerrm <> 'attendance_request_required' then
      failures := failures || ('wfh without request: excluded with ' || sqlerrm);
    end if;
  end;
  if (select count(*) from public.attendance_events where organization_id = org and user_id = emp and work_day = today) <> 5 then
    failures := failures || 'clock fixture day did not record exactly five events'::text;
  end if;
  -- Without a policy geofence no location is requested and nothing is flagged.
  if exists (select 1 from public.attendance_events
      where organization_id = org and user_id = emp and work_day = today
        and (location_status <> 'not_required' or review_status <> 'none'
             or location_failure is not null or location_verified)) then
    failures := failures || 'unfenced events were not recorded as not_required'::text;
  end if;

  -- ------------------------------------------- 3. leave / WFH / trip request family
  perform public.rpc_attendance_request(r_wfh, 'wfh', today, today, 'work from home');
  perform public.rpc_attendance_request(r_wfh, 'wfh', today, today, 'work from home');
  begin
    perform public.rpc_attendance_request(r_wfh, 'leave', today, today, 'work from home');
    failures := failures || 'request replay with a different kind was accepted'::text;
  exception when others then
    if sqlerrm <> 'edit_conflict' then failures := failures || ('request replay mismatch: excluded with ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_attendance_request_decide(r_wfh, 'approved', '');
    failures := failures || 'employee decided their own request'::text;
  exception when others then
    -- Self-approval is refused before any role check, so the request stays pending.
    if sqlerrm <> 'invalid_state' then failures := failures || ('employee request decision: excluded with ' || sqlerrm); end if;
  end;
  if (select status from public.attendance_requests where id = r_wfh) <> 'pending' then
    failures := failures || 'self-decision moved the request out of pending'::text;
  end if;

  res := public.rpc_attendance_workspace(null::date);
  if (res->>'can_review_request')::boolean or (res->>'can_review_correction')::boolean
     or (res->>'can_review_location')::boolean or (res->>'can_publish_policy')::boolean
     or res->>'request_stage' is not null then
    failures := failures || ('employee received a reviewer surface: ' || res::text);
  end if;

  -- Manager review stage is bound to the Manager role, not to a configurable permission.
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if public.has_permission('attendance.request.approve') or public.has_permission('attendance.review') then
    failures := failures || 'a role-bound review surface is still permission-gated'::text;
  end if;
  res := public.rpc_attendance_workspace(null::date);
  if not (res->>'can_review_request')::boolean or res->>'request_stage' <> 'manager_review'
     or (res->>'can_review_correction')::boolean or (res->>'can_review_location')::boolean
     or (res->>'can_publish_policy')::boolean then
    failures := failures || ('manager reviewer surface is wrong: ' || res::text);
  end if;
  if not (public.rpc_attendance_request_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', r_wfh))) then
    failures := failures || 'pending request missing from the manager inbox'::text;
  end if;
  begin
    perform public.rpc_attendance_correction_inbox(null::date);
    failures := failures || 'manager read the CEO correction inbox'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager correction inbox: excluded with ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_attendance_location_inbox(null::date);
    failures := failures || 'manager read the CEO location queue'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager location inbox: excluded with ' || sqlerrm); end if;
  end;

  -- Stage 1: Manager review moves the request to manager_approved, not to approved.
  perform public.rpc_attendance_request_decide(r_wfh, 'approved', 'ok');
  if not exists (select 1 from public.attendance_requests where id = r_wfh
      and status = 'manager_approved' and manager_decided_by = mgr
      and manager_decided_at is not null and decided_by is null) then
    failures := failures || 'manager review did not stop at the manager stage'::text;
  end if;
  if not exists (select 1 from public.notifications
      where recipient_id = emp and kind = 'attendance_request'
        and dedup_key = 'attendance-request:' || r_wfh::text || ':review') then
    failures := failures || 'manager review did not notify the author'::text;
  end if;
  -- The Manager cannot perform the CEO's final decision.
  begin
    perform public.rpc_attendance_request_decide(r_wfh, 'rejected', 'try final');
    failures := failures || 'manager performed the CEO final decision'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager final decision: excluded with ' || sqlerrm); end if;
  end;
  if public.rpc_attendance_request_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', r_wfh)) then
    failures := failures || 'manager_approved request still appears in the manager inbox'::text;
  end if;

  -- Stage 2: CEO final approval.
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_attendance_workspace(null::date);
  if not (res->>'can_review_request')::boolean or res->>'request_stage' <> 'ceo_final'
     or not (res->>'can_review_correction')::boolean or not (res->>'can_review_location')::boolean
     or (res->>'can_publish_policy')::boolean then
    failures := failures || ('ceo reviewer surface is wrong: ' || res::text);
  end if;
  if not (public.rpc_attendance_request_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', r_wfh))) then
    failures := failures || 'manager_approved request missing from the CEO inbox'::text;
  end if;
  perform public.rpc_attendance_request_decide(r_wfh, 'approved', 'final');
  if not exists (select 1 from public.attendance_requests where id = r_wfh
      and status = 'approved' and decided_by = ceo and decided_at is not null) then
    failures := failures || 'CEO final approval did not persist'::text;
  end if;
  if not exists (select 1 from public.notifications
      where recipient_id = emp and kind = 'attendance_request'
        and dedup_key = 'attendance-request:' || r_wfh::text) then
    failures := failures || 'CEO final approval did not notify the author'::text;
  end if;
  begin
    perform public.rpc_attendance_request_decide(r_wfh, 'rejected', '');
    failures := failures || 'already decided request was decided twice'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('request re-decision: excluded with ' || sqlerrm); end if;
  end;

  -- Manager rejection at stage 1 is final and notifies once.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp2, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request(r_reject, 'business_trip', tomorrow, tomorrow, 'client visit');
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request_decide(r_reject, 'rejected', 'no budget');
  if not exists (select 1 from public.attendance_requests where id = r_reject
      and status = 'rejected' and manager_decided_by = mgr and decided_by = mgr) then
    failures := failures || 'manager rejection was not recorded as final'::text;
  end if;

  -- wfh now succeeds and closes; business_trip logs directly (no request needed), then closes.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_clock(e_wfh, 'wfh', null::double precision, null::double precision, null::double precision);
  perform public.rpc_attendance_clock(e_wfh_out, 'clock_out', null::double precision, null::double precision, null::double precision);
  perform public.rpc_attendance_clock(e_trip, 'business_trip', null::double precision, null::double precision, null::double precision);
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'business_trip', null::double precision, null::double precision, null::double precision);
    failures := failures || 'second business_trip on the same day was accepted'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('duplicate business_trip: excluded with ' || sqlerrm); end if;
  end;
  perform public.rpc_attendance_clock(e_trip_out, 'clock_out', null::double precision, null::double precision, null::double precision);
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'leave', null::double precision, null::double precision, null::double precision);
    failures := failures || 'leave without an approved request was accepted'::text;
  exception when others then
    if sqlerrm <> 'attendance_request_required' then
      failures := failures || ('leave without request: excluded with ' || sqlerrm);
    end if;
  end;

  -- A leave request for today also needs both stages before the event is allowed.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp2, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request(leave_today, 'leave', today, today, 'Synthetic leave');
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(), 'leave', null::double precision, null::double precision, null::double precision);
    failures := failures || 'single-stage leave allowed the leave event'::text;
  exception when others then
    if sqlerrm <> 'attendance_request_required' then
      failures := failures || ('unapproved leave event: excluded with ' || sqlerrm);
    end if;
  end;
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request_decide(leave_today, 'approved', 'Manager review');
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request_decide(leave_today, 'approved', 'Final approval');
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp2, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_clock(gen_random_uuid(), 'leave');
  if not public.rpc_attendance_workspace()->'today_events' @> '[{"action":"leave"}]'::jsonb then
    raise exception 'approved leave did not persist as attendance';
  end if;

  -- Cancellation path.
  perform public.rpc_attendance_request(r_cancel, 'business_trip', tomorrow, tomorrow, 'travel');
  perform public.rpc_attendance_request_cancel(r_cancel);
  perform public.rpc_attendance_request_cancel(r_cancel);
  if (select status from public.attendance_requests where id = r_cancel) <> 'cancelled' then
    failures := failures || 'cancelled request status was not stored'::text;
  end if;

  -- --------------------- 3b. unresolved escalation cases stay pending and unreadable
  -- The CEO cannot skip Manager review, and the Manager cannot review their own request.
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request(r_ceo, 'leave', tomorrow, tomorrow, 'CEO leave');
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request(r_mgr, 'wfh', tomorrow, tomorrow, 'Manager wfh');
  begin
    perform public.rpc_attendance_request_decide(r_mgr, 'approved', 'self');
    failures := failures || 'manager approved their own request'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('manager self review: excluded with ' || sqlerrm); end if;
  end;
  if public.rpc_attendance_request_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', r_mgr)) then
    failures := failures || 'manager self request surfaced in their own inbox'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_attendance_request_decide(r_mgr, 'approved', 'skip manager');
    failures := failures || 'CEO skipped the Manager review stage'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('ceo skipping manager review: excluded with ' || sqlerrm); end if;
  end;
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request_decide(r_ceo, 'approved', 'Manager review');
  if (select status from public.attendance_requests where id = r_ceo) <> 'manager_approved' then
    failures := failures || 'CEO request did not reach the final stage'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_attendance_request_decide(r_ceo, 'approved', 'self');
    failures := failures || 'CEO approved their own request'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('CEO self final approval: excluded with ' || sqlerrm); end if;
  end;
  -- Both unresolved rows stay open and appear in no reviewer queue.
  if (select status from public.attendance_requests where id = r_ceo) <> 'manager_approved'
     or (select status from public.attendance_requests where id = r_mgr) <> 'pending' then
    failures := failures || 'an unresolved escalation case changed state'::text;
  end if;
  if public.rpc_attendance_request_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', r_ceo)) then
    failures := failures || 'the CEO could review their own escalated request'::text;
  end if;

  -- ------------------------------------------------- 4. correction review (CEO only)
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_correction(c1, w1, 'forgot to clock out');
  perform public.rpc_attendance_correction(c1, w1, 'forgot to clock out');
  begin
    perform public.rpc_attendance_correction(c1, w2, 'forgot to clock out');
    failures := failures || 'correction replay with a different day was accepted'::text;
  exception when others then
    if sqlerrm <> 'edit_conflict' then failures := failures || ('correction replay mismatch: excluded with ' || sqlerrm); end if;
  end;
  perform public.rpc_attendance_correction(c2, w2, 'second correction');
  perform public.rpc_attendance_correction_cancel(c2);
  perform public.rpc_attendance_correction_cancel(c2);
  if (select status from public.attendance_corrections where id = c2) <> 'cancelled' then
    failures := failures || 'cancelled correction status was not stored'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_attendance_correction_decide(c1, 'approved', 'manager');
    failures := failures || 'manager decided an attendance correction'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager correction decision: excluded with ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not (public.rpc_attendance_correction_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', c1))) then
    failures := failures || 'pending correction missing from the CEO inbox'::text;
  end if;
  perform public.rpc_attendance_correction_decide(c1, 'approved', 'looks right');
  if not exists (select 1 from public.attendance_corrections
      where id = c1 and status = 'approved' and decided_by = ceo) then
    failures := failures || 'correction decision did not persist'::text;
  end if;
  if not exists (select 1 from public.notifications
      where recipient_id = emp and kind = 'attendance_correction'
        and dedup_key = 'attendance-correction:' || c1::text) then
    failures := failures || 'correction decision did not notify the author'::text;
  end if;
  begin
    perform public.rpc_attendance_correction_decide(c1, 'rejected', '');
    failures := failures || 'already decided correction was decided twice'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('correction re-decision: excluded with ' || sqlerrm); end if;
  end;

  -- ------------------------------------------------- 5. personal KPI + history + team KPI
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_kpi_workspace(date_trunc('month', w2)::date);
  if not (res->>'active')::boolean then
    failures := failures || ('personal KPI was inactive for a tracked employee: ' || res::text);
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(res->'days','[]'::jsonb)) d
      where (d->>'day')::date = w2 and (d->>'overtimeMin')::numeric = 90) then
    failures := failures || ('personal KPI day detail lost the overtime minutes: ' || res::text);
  end if;
  if not exists (select 1 from public.kpi_monthly_snapshots
      where organization_id = org and user_id = emp and month = date_trunc('month', w2)::date) then
    failures := failures || 'personal KPI snapshot was not stored'::text;
  end if;
  hist := public.rpc_kpi_history(12);
  if not (hist @> jsonb_build_array(jsonb_build_object('month', date_trunc('month', w2)::date))) then
    failures := failures || ('KPI history missing the computed month: ' || hist::text);
  end if;

  -- Team KPI is role-bound from Batch 07: CEO and Super Admin only, whatever the permission grid says.
  update public.role_permissions set allowed = true
    where organization_id = org and role = 'manager' and permission = 'kpi.team.read';
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_kpi_team(date_trunc('month', w2)::date);
    failures := failures || 'a permitted manager still read the team KPI'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager team KPI: excluded with ' || sqlerrm); end if;
  end;
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  team := public.rpc_kpi_team(date_trunc('month', w2)::date);
  if not (team->>'active')::boolean then
    failures := failures || ('team KPI was inactive: ' || team::text);
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(team->'members','[]'::jsonb)) m
      where (m->>'user_id')::uuid = emp
        and (m->'attendance'->>'overtimeMin')::numeric = 90) then
    failures := failures || ('team KPI missing the employee overtime score: ' || team::text);
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_kpi_team(date_trunc('month', w2)::date);
    failures := failures || 'employee read the team KPI'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('employee team KPI: excluded with ' || sqlerrm); end if;
  end;

  -- A team-first closed-month read freezes daily detail and both score components.
  delete from public.kpi_monthly_snapshots where organization_id = org and user_id = emp2 and month = closed_month;
  insert into public.attendance_events (id,organization_id,user_id,policy_id,work_day,at,action,location_verified)
    values
      (gen_random_uuid(),org,emp2,pol,closed_day,(closed_day + time '10:00') at time zone 'Asia/Ulaanbaatar','clock_in',false),
      (gen_random_uuid(),org,emp2,pol,closed_day,(closed_day + time '19:00') at time zone 'Asia/Ulaanbaatar','overtime_start',false),
      (old_out,org,emp2,pol,closed_day,(closed_day + time '20:30') at time zone 'Asia/Ulaanbaatar','clock_out',false);
  perform set_config('request.jwt.claims', json_build_object('sub',ceo,'aal','aal2','role','authenticated')::text, true);
  team := public.rpc_kpi_team(closed_month);
  select m into frozen from jsonb_array_elements(team->'members') m where m->>'user_id' = emp2::text;
  if frozen is null then raise exception 'team snapshot is missing its tracked employee'; end if;
  update public.attendance_events set at = at + interval '2 hours' where id = old_out;
  perform set_config('request.jwt.claims', json_build_object('sub',emp2,'aal','aal2','role','authenticated')::text, true);
  res := public.rpc_kpi_workspace(closed_month);
  if res->'task' is distinct from frozen->'task' or res->'attendance' is distinct from frozen->'attendance'
     or not exists (select 1 from jsonb_array_elements(res->'days') d
       where (d->>'day')::date = closed_day and (d->>'overtimeMin')::numeric = 90)
     or public.rpc_kpi_workspace(closed_month) is distinct from res
     or not public.rpc_kpi_history(12) @> jsonb_build_array(
       jsonb_build_object('month',closed_month,'attendance',frozen->'attendance')) then
    raise exception 'closed KPI scores or daily detail changed across readers';
  end if;

  -- ------------------------------------------------- 6. equipment asset metadata
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_save_equipment_asset(asset1, brand, 'Camera Kit', 'Video', 'Production',
    'SN-001', 'REG-001', 1500000, null::bigint);
  res := public.rpc_equipment_workspace(brand);
  if not exists (select 1 from jsonb_array_elements(res->'assets') a
      where (a->>'id')::uuid = asset1 and a->>'category' = 'Video' and a->>'purpose' = 'Production'
        and a->>'serial_number' = 'SN-001' and a->>'registration_number' = 'REG-001'
        and (a->>'value')::numeric = 1500000 and (a->>'can_edit')::boolean) then
    failures := failures || ('asset metadata missing from the workspace: ' || res::text);
  end if;
  perform public.rpc_save_equipment_asset(asset1, brand, 'Camera Kit', 'Video', 'Production',
    'SN-001', 'REG-002', 1600000, 1);
  if not exists (select 1 from public.equipment_assets
      where id = asset1 and version = 2 and registration_number = 'REG-002' and value = 1600000) then
    failures := failures || 'asset metadata update did not bump the version'::text;
  end if;
  begin
    perform public.rpc_save_equipment_asset(asset1, brand, 'Camera Kit', 'Video', 'Production',
      'SN-001', 'REG-003', 1700000, 1);
    failures := failures || 'stale asset version was accepted'::text;
  exception when others then
    if sqlerrm <> 'edit_conflict' then failures := failures || ('stale asset version: excluded with ' || sqlerrm); end if;
  end;

  -- ------------------- 7. location verification: never blocks, never stores coordinates
  update public.attendance_policies set geofence = '{"latitude":47.92,"longitude":106.91,"radius_m":150,"max_accuracy_m":50}'::jsonb
    where id = pol;
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not (public.rpc_attendance_workspace()->>'requires_location')::boolean then
    failures := failures || 'the policy geofence did not request a location'::text;
  end if;

  -- Accuracy failure, outside failure and unavailable location all record the event.
  perform public.rpc_attendance_clock(loc_acc, 'clock_in', 47.92, 106.91, 51);
  perform public.rpc_attendance_clock(loc_acc_out, 'clock_out', 47.92, 106.91, 10);
  perform public.rpc_attendance_clock(loc_out, 'clock_in', 48.92, 106.91, 10);
  perform public.rpc_attendance_clock(loc_out_out, 'clock_out', 47.92, 106.91, 10);
  perform public.rpc_attendance_clock(loc_none, 'clock_in');
  perform public.rpc_attendance_clock(loc_none_out, 'clock_out');
  if not exists (select 1 from public.attendance_events where id = loc_acc
      and location_status = 'failed' and location_failure = 'accuracy'
      and review_status = 'pending' and not location_verified) then
    failures := failures || 'an inaccurate location was not recorded and flagged'::text;
  end if;
  if not exists (select 1 from public.attendance_events where id = loc_out
      and location_status = 'failed' and location_failure = 'outside'
      and review_status = 'pending' and not location_verified) then
    failures := failures || 'an outside location was not recorded and flagged'::text;
  end if;
  if not exists (select 1 from public.attendance_events where id = loc_none
      and location_status = 'failed' and location_failure = 'unavailable'
      and review_status = 'pending' and not location_verified) then
    failures := failures || 'a denied location was not recorded and flagged'::text;
  end if;
  if not exists (select 1 from public.attendance_events where id = loc_none_out
      and location_status = 'failed' and location_failure = 'unavailable'
      and review_status = 'pending') then
    failures := failures || 'a denied clock-out was not recorded and flagged'::text;
  end if;

  -- Verified event; break state cannot leak into another shift.
  perform public.rpc_attendance_clock(loc_ok, 'clock_in', 47.92, 106.91, 10);
  perform public.rpc_attendance_clock(loc_break, 'break_start');
  perform public.rpc_attendance_clock(loc_ok_out, 'clock_out', 47.92, 106.91, 10);
  if not exists (select 1 from public.attendance_events where id = loc_ok
      and location_status = 'verified' and location_verified and review_status = 'none'
      and location_failure is null) then
    failures := failures || 'a verified location was not recorded as verified'::text;
  end if;
  if (public.rpc_attendance_workspace()->>'on_break')::boolean then
    failures := failures || 'clock-out left the employee on break'::text;
  end if;
  if exists (select 1 from public.attendance_locations l
      join public.attendance_events e on e.id = l.event_id
      where e.organization_id = org) then
    failures := failures || 'raw coordinates were stored without a retention policy'::text;
  end if;

  -- Only the CEO can review the location queue, and only for someone else's event.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_attendance_location_inbox(null::date);
    failures := failures || 'employee read the location queue'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('employee location inbox: excluded with ' || sqlerrm); end if;
  end;
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not (public.rpc_attendance_location_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', loc_acc))) then
    failures := failures || 'the flagged event is missing from the CEO queue'::text;
  end if;
  perform public.rpc_attendance_location_resolve(loc_acc, 'GPS drift, verified with the office');
  if not exists (select 1 from public.attendance_events where id = loc_acc
      and review_status = 'resolved' and reviewed_by = ceo and reviewed_at is not null) then
    failures := failures || 'the CEO resolution was not recorded'::text;
  end if;
  if public.rpc_attendance_location_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', loc_acc)) then
    failures := failures || 'a resolved event is still in the CEO queue'::text;
  end if;
  begin
    perform public.rpc_attendance_location_resolve(loc_acc, 'again');
    failures := failures || 'a resolved event was resolved twice'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('repeat location resolution: excluded with ' || sqlerrm); end if;
  end;

  -- The CEO's own flagged event stays pending: self-review is refused.
  perform public.rpc_attendance_clock(ceo_flag, 'clock_in', 48.92, 106.91, 10);
  perform public.rpc_attendance_clock(ceo_flag_out, 'clock_out', 47.92, 106.91, 10);
  begin
    perform public.rpc_attendance_location_resolve(ceo_flag, 'self');
    failures := failures || 'the CEO resolved their own flagged event'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('CEO self location review: excluded with ' || sqlerrm); end if;
  end;
  if (select review_status from public.attendance_events where id = ceo_flag) <> 'pending' then
    failures := failures || 'the CEO self-review case left pending state'::text;
  end if;

  -- ------------------------------------------------- 8. attendance policy configuration
  perform set_config('request.jwt.claims',
    json_build_object('sub', su, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_attendance_workspace(null::date);
  -- Batch 06.7: Super Admin inherits CEO/Manager review + publish surfaces.
  if not (res->>'can_publish_policy')::boolean
     or not (res->>'can_review_request')::boolean
     or not (res->>'can_review_correction')::boolean
     or not (res->>'can_review_location')::boolean then
    failures := failures || ('super admin policy surface is wrong: ' || res::text);
  end if;
  perform public.rpc_publish_attendance_policy(jsonb_build_object(
    'effective_on', tomorrow, 'work_start', '10:00', 'work_end', '19:00',
    'break_windows', '[{"start":"13:00","end":"14:00"}]'::jsonb,
    'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
    'tracked_users', to_jsonb(array[emp::text, mgr::text, emp2::text, ceo::text]),
    'geofence', null, 'retention_days', null, 'kpi_rules', rules));
  if not exists (select 1 from public.attendance_policies
      where organization_id = org and effective_on = tomorrow and approved_by = su
        and work_start = '10:00' and work_end = '19:00'
        and break_windows = '[{"start":"13:00","end":"14:00"}]'::jsonb) then
    failures := failures || 'published policy was not stored'::text;
  end if;
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today - 1, 'work_start', '10:00', 'work_end', '19:00',
      'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text]), 'kpi_rules', rules));
    failures := failures || 'backdated policy was published'::text;
  exception when others then
    if sqlerrm <> 'validation' then failures := failures || ('backdated policy: excluded with ' || sqlerrm); end if;
  end;
  -- The approved cohort excludes Clients and Super Admins.
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today + 2, 'work_start', '10:00', 'work_end', '19:00',
      'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text, cli::text]), 'kpi_rules', rules));
    failures := failures || 'a client was added to the tracked cohort'::text;
  exception when others then
    if sqlerrm <> 'validation' then failures := failures || ('client track: excluded with ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today + 2, 'work_start', '10:00', 'work_end', '19:00',
      'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text, su::text]), 'kpi_rules', rules));
    failures := failures || 'a super admin was added to the tracked cohort'::text;
  exception when others then
    if sqlerrm <> 'validation' then failures := failures || ('super admin track: excluded with ' || sqlerrm); end if;
  end;
  -- Break windows must sit inside the shift and must not overlap.
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today + 2, 'work_start', '10:00', 'work_end', '19:00',
      'break_windows', '[{"start":"20:00","end":"21:00"}]'::jsonb,
      'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text]), 'kpi_rules', rules));
    failures := failures || 'a break outside the shift was published'::text;
  exception when others then
    if sqlerrm <> 'validation' then failures := failures || ('break outside shift: excluded with ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today + 2, 'work_start', '10:00', 'work_end', '19:00',
      'break_windows', '[{"start":"13:00","end":"14:00"},{"start":"13:30","end":"14:30"}]'::jsonb,
      'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text]), 'kpi_rules', rules));
    failures := failures || 'overlapping break windows were published'::text;
  exception when others then
    if sqlerrm <> 'validation' then failures := failures || ('overlapping breaks: excluded with ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today + 2, 'work_start', '10:00', 'work_end', '19:00',
      'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text]), 'kpi_rules', rules));
    failures := failures || 'manager published an attendance policy'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager policy publish: excluded with ' || sqlerrm); end if;
  end;

  -- ------------------------------------------------- 9. authorization surface
  if has_function_privilege('anon', 'public.rpc_attendance_request(uuid,text,date,date,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_request_decide(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_request_inbox(date)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_correction_decide(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_correction_inbox(date)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_location_inbox(date)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_location_resolve(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_kpi_team(date)', 'execute')
     or has_function_privilege('anon', 'public.rpc_kpi_history(integer)', 'execute')
     or has_function_privilege('anon', 'public.rpc_publish_attendance_policy(jsonb)', 'execute')
     or has_function_privilege('anon',
        'public.rpc_save_equipment_asset(uuid,uuid,text,text,text,text,text,numeric,bigint)', 'execute') then
    failures := failures || 'anon can execute a Phase 4 RPC'::text;
  end if;
  if has_table_privilege('authenticated', 'public.attendance_requests', 'SELECT')
     or has_table_privilege('authenticated', 'public.attendance_requests', 'INSERT')
     or has_table_privilege('authenticated', 'public.attendance_corrections', 'UPDATE')
     or has_table_privilege('authenticated', 'public.attendance_events', 'INSERT')
     or has_function_privilege('authenticated', 'public.kpi_attendance_days(uuid,uuid,date,date,date)', 'execute')
     or has_function_privilege('authenticated', 'public.kpi_task_input(uuid,date,date)', 'execute')
     or has_function_privilege('authenticated', 'public.workspace_attendance_policy(uuid,date)', 'execute')
     or has_function_privilege('authenticated', 'public.mongolian_public_holidays(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.workspace_is_holiday(uuid,date)', 'execute') then
    failures := failures || 'authenticated received a direct Phase 4 table or helper grant'::text;
  end if;

  if array_length(failures, 1) is not null then
    raise exception 'Phase 4 smoke failed: %', array_to_string(failures, ' | ');
  end if;
end;
$do$;
