-- Phase 4 smoke: overtime, break/request workflows, correction review, team KPI,
-- KPI history, attendance policy publishing and equipment metadata.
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
  w2 date;            -- latest Thursday strictly before today (overtime fixture)
  sat date;           -- latest Saturday strictly before today
  hol date;           -- latest Tuesday strictly before today (holiday)
  leave_day date;     -- latest Friday strictly before today (approved leave fixture)
  tomorrow date := today + 1;
  closed_day date := date_trunc('month',today)::date - 1;
  closed_month date := date_trunc('month',closed_day)::date;
  old_out uuid := gen_random_uuid();
  office_in uuid := gen_random_uuid();
  office_out uuid := gen_random_uuid();
  leave_today uuid := gen_random_uuid();
  frozen jsonb;
  pol uuid;
  res jsonb;
  hist jsonb;
  team jsonb;

  r_wfh uuid := '00000000-0000-4000-8000-000000000201';
  r_trip uuid := '00000000-0000-4000-8000-000000000202';
  r_leave uuid := '00000000-0000-4000-8000-000000000203';
  r_cancel uuid := '00000000-0000-4000-8000-000000000204';
  e_clock_in uuid := '00000000-0000-4000-8000-000000000301';
  e_break_start uuid := '00000000-0000-4000-8000-000000000302';
  e_break_end uuid := '00000000-0000-4000-8000-000000000303';
  e_overtime uuid := '00000000-0000-4000-8000-000000000304';
  e_clock_out uuid := '00000000-0000-4000-8000-000000000305';
  e_wfh uuid := '00000000-0000-4000-8000-000000000306';
  e_wfh_out uuid := '00000000-0000-4000-8000-000000000307';
  e_trip uuid := '00000000-0000-4000-8000-000000000308';
  e_trip_out uuid := '00000000-0000-4000-8000-000000000309';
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

  -- ---------------------------------------------------------------- fixtures
  -- Deterministic reruns: clear only this fixture organization's rows.
  delete from public.kpi_monthly_snapshots where organization_id = org;
  delete from public.attendance_events where organization_id = org;
  delete from public.attendance_requests where organization_id = org;
  delete from public.attendance_corrections where organization_id = org;
  delete from public.attendance_policies where organization_id = org;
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
  insert into public.brand_members (brand_id, user_id) values (brand, mgr)
    on conflict (brand_id, user_id) do nothing;

  insert into public.attendance_policies
    (organization_id, effective_on, approved_by, work_start, work_end, break_windows,
     weekends, holidays, tracked_users, geofence, retention_days, kpi_rules)
    values (org, today - 40, mgr, '09:00', '18:00', '[]'::jsonb, array[0,6], array[hol],
            array[emp,mgr,emp2], null, null, rules)
    on conflict (organization_id, effective_on) do update set
      approved_by = excluded.approved_by, work_start = excluded.work_start,
      work_end = excluded.work_end, break_windows = excluded.break_windows,
      weekends = excluded.weekends, holidays = excluded.holidays,
      tracked_users = excluded.tracked_users, geofence = excluded.geofence,
      retention_days = excluded.retention_days, kpi_rules = excluded.kpi_rules
    returning id into pol;

  -- Historical attendance fixtures for the formula assertions.
  insert into public.attendance_events
    (id, organization_id, user_id, policy_id, work_day, at, action, location_verified) values
    (gen_random_uuid(), org, emp, pol, w1,
      (w1 + time '09:07') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, w1,
      (w1 + time '18:00') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    (gen_random_uuid(), org, emp, pol, w2,
      (w2 + time '09:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, w2,
      (w2 + time '18:00') at time zone 'Asia/Ulaanbaatar', 'overtime_start', false),
    (gen_random_uuid(), org, emp, pol, w2,
      (w2 + time '19:30') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    (gen_random_uuid(), org, emp, pol, sat,
      (sat + time '10:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, sat,
      (sat + time '12:00') at time zone 'Asia/Ulaanbaatar', 'clock_out', false),
    (gen_random_uuid(), org, emp, pol, hol,
      (hol + time '09:00') at time zone 'Asia/Ulaanbaatar', 'clock_in', false),
    (gen_random_uuid(), org, emp, pol, hol,
      (hol + time '18:00') at time zone 'Asia/Ulaanbaatar', 'clock_out', false);
  insert into public.attendance_requests
    (id, organization_id, user_id, kind, start_day, end_day, note, status) values
    (r_leave, org, emp2, 'leave', leave_day, leave_day, 'approved leave fixture', 'approved');

  -- New reviewer permissions stay inactive until an owner configures them.
  update public.role_permissions set allowed = false
    where organization_id = org
      and permission in ('attendance.review','attendance.request.approve','kpi.team.read');
  if (select count(*) from public.role_permissions
        where organization_id = org
          and permission in ('attendance.review','attendance.request.approve','kpi.team.read')
          and allowed) <> 0
     or (select count(*) from public.role_permissions
        where organization_id = org
          and permission in ('attendance.review','attendance.request.approve','kpi.team.read')) <> 9 then
    failures := failures || 'phase 4 reviewer permissions are not catalogued as inactive defaults'::text;
  end if;

  -- Five-role acceptance for the new permissions: ceo/manager/employee rows are inactive,
  -- super_admin keeps the implicit catalog-wide grant, client is always denied.
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if public.has_permission('attendance.review')
     or public.has_permission('attendance.request.approve')
     or public.has_permission('kpi.team.read') then
    failures := failures || 'ceo received an inactive phase 4 permission'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', su, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not (public.has_permission('attendance.review')
      and public.has_permission('attendance.request.approve')
      and public.has_permission('kpi.team.read')) then
    failures := failures || 'super admin lost the implicit phase 4 grant'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cli, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if public.has_permission('attendance.review')
     or public.has_permission('attendance.request.approve')
     or public.has_permission('kpi.team.read') then
    failures := failures || 'client received a phase 4 permission'::text;
  end if;
  begin
    perform public.rpc_kpi_team(null::date);
    failures := failures || 'client read the team KPI'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('client team KPI: excluded with ' || sqlerrm); end if;
  end;

  -- ------------------------------------------------- 1. overtime / late / leave math
  res := public.kpi_attendance_days(org, emp, w1, w1, today);
  if (res->'days'->0->>'lateMinutes')::numeric <> 7
     or (res->'days'->0->>'overtimeMin')::numeric <> 0
     or (res->>'absent')::int <> 0 then
    failures := failures || ('late arrival day math mismatch: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, w2, w2, today);
  if (res->'days'->0->>'overtimeMin')::numeric <> 90
     or (res->'days'->0->>'lateMinutes')::numeric <> 0 then
    failures := failures || ('overtime day math mismatch: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, sat, sat, today);
  if not (res->'days'->0->>'weekendWork')::boolean then
    failures := failures || ('weekend work flag missing: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, hol, hol, today);
  if not (res->'days'->0->>'holidayWork')::boolean then
    failures := failures || ('holiday work flag missing: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp, leave_day, leave_day, today);
  if (res->>'absent')::int <> 1 then
    failures := failures || ('absence without leave mismatch: ' || res::text);
  end if;
  res := public.kpi_attendance_days(org, emp2, leave_day, leave_day, today);
  if (res->>'absent')::int <> 0 then
    failures := failures || ('approved leave did not excuse absence: ' || res::text);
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
    if sqlerrm <> 'forbidden' then failures := failures || ('employee request decision: excluded with ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_attendance_request_inbox(null::date);
    failures := failures || 'request inbox was readable while attendance.request.approve was inactive'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('inactive request inbox: excluded with ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_attendance_correction_inbox(null::date);
    failures := failures || 'correction inbox was readable while attendance.review was inactive'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('inactive correction inbox: excluded with ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_attendance_workspace(null::date);
  if (res->>'can_review_request')::boolean or (res->>'can_review_correction')::boolean
     or (res->>'can_publish_policy')::boolean then
    failures := failures || ('inactive reviewer state leaked into the workspace: ' || res::text);
  end if;

  -- Owner enables the review surfaces for the manager role.
  update public.role_permissions set allowed = true
    where organization_id = org and role = 'manager'
      and permission in ('attendance.review','attendance.request.approve','kpi.team.read');

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_attendance_request_decide(r_wfh, 'approved', 'ok');
  if not exists (select 1 from public.notifications
      where recipient_id = emp and kind = 'attendance_request'
        and dedup_key = 'attendance-request:' || r_wfh::text) then
    failures := failures || 'approved request did not notify the author'::text;
  end if;
  begin
    perform public.rpc_attendance_request_decide(r_wfh, 'rejected', '');
    failures := failures || 'already decided request was decided twice'::text;
  exception when others then
    if sqlerrm <> 'invalid_state' then failures := failures || ('request re-decision: excluded with ' || sqlerrm); end if;
  end;
  if not exists (select 1 from public.attendance_requests where id = r_wfh and status = 'approved'
      and decided_by = mgr and decided_at is not null) then
    failures := failures || 'request decision did not persist'::text;
  end if;
  if public.rpc_attendance_request_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', r_wfh)) then
    failures := failures || 'decided request still appears in the pending inbox'::text;
  end if;

  -- wfh now succeeds and closes; business_trip logs directly, then closes.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_attendance_workspace(null::date);
  if not (res->>'can_review_request')::boolean then
    -- can_review_* is role configuration, not a per-user thing; the employee still lacks it.
    null;
  end if;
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

  -- Cancellation path.
  perform public.rpc_attendance_request(r_cancel, 'business_trip', tomorrow, tomorrow, 'travel');
  perform public.rpc_attendance_request_cancel(r_cancel);
  perform public.rpc_attendance_request_cancel(r_cancel);
  if (select status from public.attendance_requests where id = r_cancel) <> 'cancelled' then
    failures := failures || 'cancelled request status was not stored'::text;
  end if;

  -- ------------------------------------------------- 4. correction review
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
  if not (public.rpc_attendance_correction_inbox(null::date) @> jsonb_build_array(jsonb_build_object('id', c1))) then
    failures := failures || 'pending correction missing from the reviewer inbox'::text;
  end if;
  perform public.rpc_attendance_correction_decide(c1, 'approved', 'looks right');
  if not exists (select 1 from public.attendance_corrections
      where id = c1 and status = 'approved' and decided_by = mgr) then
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

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  team := public.rpc_kpi_team(date_trunc('month', w2)::date);
  if not (team->>'active')::boolean then
    failures := failures || ('team KPI was inactive: ' || team::text);
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(team->'members','[]'::jsonb)) m
      where (m->>'user_id')::uuid = emp
        and (m->'attendance'->>'overtimeMin')::numeric = 90) then
    failures := failures || ('team KPI missing the employee overtime score: ' || team::text);
  end if;
  begin
    perform public.rpc_kpi_team(date_trunc('month', w2)::date) from (select set_config('request.jwt.claims',
      json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true)) s;
    if exists (select 1 from jsonb_array_elements(coalesce(public.rpc_kpi_team(date_trunc('month', w2)::date)->'members','[]'::jsonb))) then
      failures := failures || 'employee read the team KPI'::text;
    end if;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('employee team KPI: excluded with ' || sqlerrm); end if;
  end;

  -- A team-first closed-month read freezes daily detail and both score components.
  closed_day := closed_day - ((extract(dow from closed_day)::int + 4) % 7);
  delete from public.kpi_monthly_snapshots where organization_id = org and user_id = emp2 and month = closed_month;
  insert into public.attendance_events (id,organization_id,user_id,policy_id,work_day,at,action,location_verified)
    values
      (gen_random_uuid(),org,emp2,pol,closed_day,(closed_day + time '09:00') at time zone 'Asia/Ulaanbaatar','clock_in',false),
      (gen_random_uuid(),org,emp2,pol,closed_day,(closed_day + time '18:00') at time zone 'Asia/Ulaanbaatar','overtime_start',false),
      (old_out,org,emp2,pol,closed_day,(closed_day + time '19:30') at time zone 'Asia/Ulaanbaatar','clock_out',false);
  perform set_config('request.jwt.claims', json_build_object('sub',mgr,'aal','aal2','role','authenticated')::text, true);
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

  -- Synthetic geofence and explicit no-retention. Break state cannot leak into another shift.
  update public.attendance_policies set geofence = '{"latitude":47.92,"longitude":106.91,"radius_m":150,"max_accuracy_m":50}'::jsonb
    where id = pol;
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(),'clock_in',47.92,106.91,51);
    raise exception 'inaccurate location was accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'attendance_location_required' then raise; end if;
  end;
  begin
    perform public.rpc_attendance_clock(gen_random_uuid(),'clock_in',48.92,106.91,10);
    raise exception 'outside location was accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'attendance_outside' then raise; end if;
  end;
  perform public.rpc_attendance_clock(office_in,'clock_in',47.92,106.91,10);
  perform public.rpc_attendance_clock(gen_random_uuid(),'break_start');
  perform public.rpc_attendance_clock(office_out,'clock_out',47.92,106.91,10);
  if (public.rpc_attendance_workspace()->>'on_break')::boolean then
    raise exception 'clock-out left the employee on break';
  end if;
  perform public.rpc_attendance_clock(gen_random_uuid(),'clock_in',47.92,106.91,10);
  perform public.rpc_attendance_clock(gen_random_uuid(),'break_start');
  perform public.rpc_attendance_clock(gen_random_uuid(),'break_end');
  perform public.rpc_attendance_clock(gen_random_uuid(),'clock_out',47.92,106.91,10);
  if exists (select 1 from public.attendance_locations where event_id in (office_in,office_out))
     or (select count(*) from public.attendance_events where id in (office_in,office_out) and location_verified) <> 2 then
    raise exception 'location status was lost or raw location was stored without retention';
  end if;
  perform public.rpc_attendance_request(leave_today,'leave',today,today,'Synthetic leave');
  perform set_config('request.jwt.claims', json_build_object('sub',mgr,'aal','aal2','role','authenticated')::text, true);
  perform public.rpc_attendance_request_decide(leave_today,'approved','Synthetic approval');
  perform set_config('request.jwt.claims', json_build_object('sub',emp2,'aal','aal2','role','authenticated')::text, true);
  perform public.rpc_attendance_clock(gen_random_uuid(),'leave');
  if not public.rpc_attendance_workspace()->'today_events' @> '[{"action":"leave"}]'::jsonb then
    raise exception 'approved leave did not persist as attendance';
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

  -- ------------------------------------------------- 7. attendance policy configuration
  perform set_config('request.jwt.claims',
    json_build_object('sub', su, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_attendance_workspace(null::date);
  if not (res->>'can_publish_policy')::boolean then
    failures := failures || 'super admin could not see the policy publisher'::text;
  end if;
  perform public.rpc_publish_attendance_policy(jsonb_build_object(
    'effective_on', tomorrow, 'work_start', '09:00', 'work_end', '18:00',
    'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
    'tracked_users', to_jsonb(array[emp::text, mgr::text, emp2::text]),
    'geofence', null, 'retention_days', null, 'kpi_rules', rules));
  if not exists (select 1 from public.attendance_policies
      where organization_id = org and effective_on = tomorrow and approved_by = su) then
    failures := failures || 'published policy was not stored'::text;
  end if;
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today - 1, 'work_start', '09:00', 'work_end', '18:00',
      'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text]), 'kpi_rules', rules));
    failures := failures || 'backdated policy was published'::text;
  exception when others then
    if sqlerrm <> 'validation' then failures := failures || ('backdated policy: excluded with ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_attendance_workspace(null::date);
  if (res->>'can_publish_policy')::boolean then
    failures := failures || 'manager could see the policy publisher'::text;
  end if;
  begin
    perform public.rpc_publish_attendance_policy(jsonb_build_object(
      'effective_on', today + 2, 'work_start', '09:00', 'work_end', '18:00',
      'break_windows', '[]'::jsonb, 'weekends', '[0,6]'::jsonb, 'holidays', '[]'::jsonb,
      'tracked_users', to_jsonb(array[emp::text]), 'kpi_rules', rules));
    failures := failures || 'manager published an attendance policy'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager policy publish: excluded with ' || sqlerrm); end if;
  end;

  -- ------------------------------------------------- 8. authorization surface
  if has_function_privilege('anon', 'public.rpc_attendance_request(uuid,text,date,date,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_request_decide(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_request_inbox(date)', 'execute')
     or has_function_privilege('anon', 'public.rpc_attendance_correction_decide(uuid,text,text)', 'execute')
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
     or has_function_privilege('authenticated', 'public.kpi_attendance_days(uuid,uuid,date,date,date)', 'execute')
     or has_function_privilege('authenticated', 'public.kpi_task_input(uuid,date,date)', 'execute')
     or has_function_privilege('authenticated', 'public.workspace_attendance_policy(uuid,date)', 'execute') then
    failures := failures || 'authenticated received a direct Phase 4 table or helper grant'::text;
  end if;

  if array_length(failures, 1) is not null then
    raise exception 'Phase 4 smoke failed: %', array_to_string(failures, ' | ');
  end if;
end;
$do$;
