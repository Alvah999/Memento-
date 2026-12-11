-- Batch 07 smoke: remaining approved business policies.
--
-- Covers general (non-project) expenses, CEO-only purchase approval with evidence privacy and
-- seven-day receipt expiry, external rentals staying disabled, duplicate equipment prevention,
-- and role-bound KPI team access with audited corrections over frozen results.
--
-- Run as the database owner on the isolated Supabase stack after all migrations:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/batch7_business_policies_smoke.sql
--
-- All fixtures live in the dedicated organization 00000000-...-0000000000f7 and roll back.
-- Role claims are simulated with request.jwt.claims, exactly like the other smoke tests.
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f7';
  brand uuid := '00000000-0000-4000-8000-0000000000b7';
  project uuid := '00000000-0000-4000-8000-000000000607';
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp uuid := '00000000-0000-4000-8000-000000000122';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  su uuid := '00000000-0000-4000-8000-000000000124';
  ceo uuid := '00000000-0000-4000-8000-000000000125';
  cli uuid := '00000000-0000-4000-8000-000000000126';

  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  closed_month date := (date_trunc('month', today) - interval '1 month')::date;
  act_rules jsonb := '{"lateBlockMinutes":10,"latePenalty":-5,"absencePenalty":-50,
    "weekendWorkBonus":10,"holidayWorkBonus":15,"overtimeBonusPerHour":5,
    "flexibleShiftEnabled":true,"flexibleShiftNeutralizeLate":false}';
  task_rules jsonb := '{"overduePenalty":4,"positiveImpact":7,"negativeImpact":-3}';
  rules jsonb := act_rules || task_rules;

  pol uuid;
  general_id uuid;
  replay_id uuid;
  p_durable uuid := gen_random_uuid();
  p_consumable uuid := gen_random_uuid();
  path text;
  res jsonb;
  item jsonb;
  posted jsonb;
  retry jsonb;
  frozen_task jsonb;
  frozen_att jsonb;
  after_task jsonb;
  after_att jsonb;
  team jsonb;
  hist jsonb;
  corrections jsonb;
  corr1 uuid;
  corr2 uuid;
  asset1 uuid := gen_random_uuid();
  failures text[] := array[]::text[];
begin
  -- ---------------------------------------------------------------- fixtures
  delete from public.kpi_snapshot_corrections where organization_id = org;
  delete from public.kpi_monthly_snapshots where organization_id = org;
  delete from public.attendance_events where organization_id = org;
  delete from public.attendance_policies where organization_id = org;
  delete from public.purchase_requests where organization_id = org;
  delete from public.equipment_assets where organization_id = org;
  delete from public.ledger_entries
    where organization_id = org
       or project_id in (select id from public.projects where organization_id = org);
  delete from public.projects where organization_id = org;
  delete from public.brand_members where brand_id = brand;
  delete from public.memberships where organization_id = org;
  delete from public.brands where organization_id = org;
  delete from public.workspace_purchasing_policy where organization_id = org;
  delete from public.notifications where recipient_id in (mgr, emp, emp2, su, ceo, cli);

  insert into public.organizations (id, name, slug)
    values (org, 'Batch 07 Smoke Org', 'batch7-smoke-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Batch 07 Smoke Brand')
    on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (mgr, 'batch7-mgr@example.test', now(), '{"first_name":"Batch","last_name":"Manager"}'),
    (emp, 'batch7-emp@example.test', now(), '{"first_name":"Batch","last_name":"Employee"}'),
    (emp2, 'batch7-emp2@example.test', now(), '{"first_name":"Batch","last_name":"EmployeeTwo"}'),
    (su, 'batch7-super@example.test', now(), '{"first_name":"Batch","last_name":"Super"}'),
    (ceo, 'batch7-ceo@example.test', now(), '{"first_name":"Batch","last_name":"Ceo"}'),
    (cli, 'batch7-client@example.test', now(), '{"first_name":"Batch","last_name":"Client"}')
    on conflict (id) do nothing;
  insert into public.profiles (id, email, first_name, last_name, is_active)
    values (mgr, 'batch7-mgr@example.test', 'Batch', 'Manager', true),
           (emp, 'batch7-emp@example.test', 'Batch', 'Employee', true),
           (emp2, 'batch7-emp2@example.test', 'Batch', 'EmployeeTwo', true),
           (su, 'batch7-super@example.test', 'Batch', 'Super', true),
           (ceo, 'batch7-ceo@example.test', 'Batch', 'Ceo', true),
           (cli, 'batch7-client@example.test', 'Batch', 'Client', true)
    on conflict (id) do update set
      first_name = excluded.first_name, last_name = excluded.last_name, is_active = true;

  insert into public.memberships (user_id, organization_id, role, status) values
    (mgr, org, 'manager', 'active'),
    (emp, org, 'employee', 'active'),
    (emp2, org, 'employee', 'active'),
    (su, org, 'super_admin', 'active'),
    (ceo, org, 'ceo', 'active'),
    (cli, org, 'client', 'active')
    on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  insert into public.brand_members (brand_id, user_id) values (brand, mgr)
    on conflict (brand_id, user_id) do nothing;

  perform set_config('app.project_rpc', '1', true);
  insert into public.projects
    (id, organization_id, brand_id, name, status, priority, created_by_id)
    values (project, org, brand, 'Batch 07 Project', 'in_progress', 'medium', mgr)
    on conflict (id) do nothing;
  perform set_config('app.project_rpc', '0', true);
  insert into public.project_members (project_id, user_id, project_role)
    values (project, emp, 'member') on conflict do nothing;
  insert into public.project_finances (project_id, contract_amount)
    values (project, 1000)
    on conflict (project_id) do update set contract_amount = excluded.contract_amount;

  -- ------------------------------------------------- 1. general expenses
  -- Employees may not touch organization-level finance, and CEO/Super Admin actions still need AAL2.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_post_general_expense(10, today, 'Office', 'employee attempt');
    failures := failures || 'an employee posted a general expense'::text;
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rpc_general_expenses(1);
    failures := failures || 'an employee read general expenses'::text;
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_post_general_expense(10, today, 'Office', 'aal1 attempt');
    failures := failures || 'a CEO posted a general expense at AAL1'::text;
  exception when insufficient_privilege then
    if sqlerrm <> 'mfa_required' then failures := failures || ('general expense AAL1: ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  general_id := public.rpc_post_general_expense(12.34, today, ' Office ', ' printer paper ', 'batch7-general-1');
  replay_id := public.rpc_post_general_expense(12.34, today, 'Office', 'printer paper', 'batch7-general-1');
  if general_id is distinct from replay_id then
    failures := failures || 'general expense retry created another ledger entry'::text;
  end if;
  if (select count(*) from public.ledger_entries
      where organization_id = org and project_id is null and idempotency_key = 'batch7-general-1') <> 1 then
    failures := failures || 'general expense idempotency did not hold'::text;
  end if;
  begin
    perform public.rpc_post_general_expense(13.34, today, 'Office', 'printer paper', 'batch7-general-1');
    failures := failures || 'changed general expense payload was accepted on retry'::text;
  exception when serialization_failure then null;
  end;
  begin
    perform public.rpc_post_general_expense(12.345, today, 'Office', 'three decimals');
    failures := failures || 'a three-decimal general expense was accepted'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'validation' then failures := failures || ('three decimals: ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_post_general_expense(0, today, 'Office', 'zero');
    failures := failures || 'a zero general expense was accepted'::text;
  exception when invalid_parameter_value then null;
  end;
  if not exists (select 1 from public.ledger_entries
      where id = general_id and project_id is null and organization_id = org
        and kind = 'expense' and amount = 12.34 and category = 'Office' and note = 'printer paper') then
    failures := failures || 'general expense row is not organization-scoped'::text;
  end if;
  if not exists (select 1 from public.audit_logs
      where entity_id = general_id and action = 'finance.general_expense') then
    failures := failures || 'general expense was not audited'::text;
  end if;
  res := public.rpc_general_expenses(1);
  if not res @> jsonb_build_array(jsonb_build_object(
      'id', general_id, 'amount', 12.34, 'happened_on', today,
      'category', 'Office', 'note', 'printer paper', 'created_by', 'Batch Manager')) then
    failures := failures || 'general expense list did not return the posted row'::text;
  end if;

  -- ------------------------------------------------- 2. purchasing policy
  perform set_config('request.jwt.claims',
    json_build_object('sub', su, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_configure_purchasing(100, false, '{"Kit":"durable","Tape":"consumable"}'::jsonb);
  begin
    perform public.rpc_configure_purchasing(100, true, '{}'::jsonb);
    failures := failures || 'external rentals were re-enabled through configuration'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'external_rentals_disabled' then failures := failures || ('external config: ' || sqlerrm); end if;
  end;
  if (select allow_external_rentals from public.workspace_purchasing_policy where organization_id = org) then
    failures := failures || 'the stored purchasing policy still allows external rentals'::text;
  end if;
  begin
    perform public.rpc_record_external_rental(
      gen_random_uuid(), project, 'Vendor', now() + interval '1 day', now() + interval '2 days', 10);
    failures := failures || 'an external rental was recorded'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'external_rentals_disabled' then failures := failures || ('external rental: ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_configure_purchasing(100, false, '{}'::jsonb);
    failures := failures || 'a manager changed the purchasing policy'::text;
  exception when insufficient_privilege then null;
  end;

  -- ------------------------------------------------- 3. CEO-direct purchase flow
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_submit_purchase(p_durable, project, 'Durable drill', 50, 'Batch 07 durable fixture');
  perform public.rpc_submit_purchase(p_consumable, project, 'Tape rolls', 40, 'Batch 07 consumable fixture');

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_purchase_workspace(brand);
  select value into item from jsonb_array_elements(res->'requests')
    where value->>'id' = p_durable::text;
  if not (item->>'can_decide')::boolean or (item->>'can_forward')::boolean then
    failures := failures || 'the CEO cannot decide a submitted request or is offered forwarding'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_purchase_transition(p_durable, 1, 'forward');
    failures := failures || 'a manager forwarded a purchase instead of a direct CEO decision'::text;
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rpc_purchase_transition(p_durable, 1, 'approve');
    failures := failures || 'a manager approved a purchase'::text;
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_purchase_transition(p_durable, 1, 'approve');
  perform public.rpc_purchase_transition(p_consumable, 1, 'approve');
  begin
    perform public.rpc_purchase_transition(p_durable, 2, 'record', 50, today, 'Kit');
    failures := failures || 'a CEO recorded a purchase'::text;
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_purchase_transition(p_durable, 2, 'record', 50, today, 'Unknown');
    failures := failures || 'an unconfigured classification was recorded'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'validation' then failures := failures || ('unknown classification: ' || sqlerrm); end if;
  end;
  res := public.rpc_purchase_transition(p_durable, 2, 'record', 50, today, 'Kit');
  path := res->>'receipt_path';
  if res->>'status' <> 'awaiting_receipt' or path is null then
    failures := failures || 'recording a purchase did not await its receipt'::text;
  end if;
  if not exists (select 1 from public.purchase_requests r
      where r.id = p_durable and r.status = 'awaiting_receipt' and r.durable
        and r.recorded_by = mgr and r.recorded_at is not null and r.receipt_path = path
        and r.receipt_expired_at is null
        and r.receipt_expires_at between now() + interval '6 days' and now() + interval '8 days') then
    failures := failures || 'the seven-day receipt window or recorder fields are wrong'::text;
  end if;

  -- Evidence is private to the CEO/Super Admin and the recording manager; writes stay with the recorder.
  if not public.workspace_receipt_access(path, false) then
    failures := failures || 'the recording manager cannot read their own evidence'::text;
  end if;
  if not public.workspace_receipt_access(path, true) then
    failures := failures || 'the recording manager cannot write their own evidence'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if public.workspace_receipt_access(path, false) or public.workspace_receipt_access(path, true) then
    failures := failures || 'an employee accessed purchase evidence'::text;
  end if;
  res := public.rpc_purchase_workspace(brand);
  select value into item from jsonb_array_elements(res->'requests') where value->>'id' = p_durable::text;
  if item->>'receipt_path' is not null or (item->>'can_view_receipt')::boolean then
    failures := failures || 'an employee saw the purchase receipt path'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not public.workspace_receipt_access(path, false) then
    failures := failures || 'the CEO cannot read purchase evidence'::text;
  end if;
  if public.workspace_receipt_access(path, true) then
    failures := failures || 'the CEO was treated as the evidence recorder'::text;
  end if;
  res := public.rpc_purchase_workspace(brand);
  select value into item from jsonb_array_elements(res->'requests') where value->>'id' = p_durable::text;
  if item->>'receipt_path' is distinct from path or not (item->>'can_view_receipt')::boolean
     or (item->>'can_decide')::boolean then
    failures := failures || 'CEO purchase workspace fields are wrong'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  if public.workspace_receipt_access(path, false) then
    failures := failures || 'evidence was read at AAL1'::text;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', su, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not public.workspace_receipt_access(path, false) then
    failures := failures || 'the Super Admin cannot read purchase evidence'::text;
  end if;

  -- ------------------------------------------------- 4. seven-day expiry reset
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name) values ('finance-evidence', path);
  update public.purchase_requests set receipt_expires_at = now() - interval '1 minute'
    where id = p_durable;
  res := to_jsonb(public.rpc_expire_abandoned_receipts());
  if (res)::int < 1 then
    failures := failures || 'the abandoned receipt was not expired'::text;
  end if;
  if not exists (select 1 from public.purchase_requests r
      where r.id = p_durable and r.status = 'approved' and r.version = 4
        and r.actual is null and r.purchased_on is null and r.classification is null
        and not r.durable and r.receipt_path is null and r.recorded_by is null
        and r.recorded_at is null and r.receipt_expires_at is null
        and r.receipt_expired_at is not null) then
    failures := failures || 'expiry did not return the request to a clean approved state'::text;
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'finance-evidence' and name = path) then
    failures := failures || 'expired evidence was left in storage'::text;
  end if;
  if not exists (select 1 from public.audit_logs
      where entity_id = p_durable and action = 'purchase.receipt_expired'
        and actor_id is null and message = 'seven_day_expiry') then
    failures := failures || 'the expiry audit entry is missing or attributed to a user'::text;
  end if;

  res := public.rpc_purchase_transition(p_durable, 4, 'record', 50, today, 'Kit');
  path := res->>'receipt_path';
  -- A stale upload cannot finalize after the new window passes.
  insert into storage.objects (bucket_id, name) values ('finance-evidence', path);
  update public.purchase_requests set receipt_expires_at = now() - interval '1 minute'
    where id = p_durable;
  begin
    perform public.rpc_purchase_transition(p_durable, 5, 'finalize');
    failures := failures || 'an expired evidence upload finalized'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'receipt_expired' then failures := failures || ('expired finalize: ' || sqlerrm); end if;
  end;
  update public.purchase_requests set receipt_expires_at = now() + interval '7 days'
    where id = p_durable;
  res := public.rpc_purchase_transition(p_durable, 5, 'finalize');
  if res->>'status' <> 'recorded'
     or exists (select 1 from public.purchase_requests where id = p_durable and receipt_expires_at is not null) then
    failures := failures || 'a receipt within its window did not finalize'::text;
  end if;
  perform public.rpc_purchase_transition(p_durable, 6, 'verify');
  posted := public.rpc_purchase_transition(p_durable, 7, 'post');
  retry := public.rpc_purchase_transition(p_durable, 7, 'post');
  if posted->>'status' <> 'posted' or posted->>'ledger_id' is null
     or not (posted @> retry) or retry->>'status' <> 'posted'
     or retry->>'ledger_id' is distinct from posted->>'ledger_id' then
    failures := failures || 'a posted purchase retry changed the result'::text;
  end if;
  if (select count(*) from public.ledger_entries
      where project_id = project and idempotency_key = 'purchase:' || p_durable) <> 1 then
    failures := failures || 'a durable purchase did not post exactly one expense'::text;
  end if;
  if not exists (select 1 from public.equipment_assets
      where id = p_durable and brand_id = brand and name = 'Durable drill') then
    failures := failures || 'a durable purchase did not register one asset'::text;
  end if;

  -- The consumable posts as an expense but never becomes an asset.
  res := public.rpc_purchase_transition(p_consumable, 2, 'record', 40, today, 'Tape');
  path := res->>'receipt_path';
  if (select durable from public.purchase_requests where id = p_consumable) then
    failures := failures || 'a consumable was marked durable'::text;
  end if;
  insert into storage.objects (bucket_id, name) values ('finance-evidence', path);
  perform public.rpc_purchase_transition(p_consumable, 3, 'finalize');
  perform public.rpc_purchase_transition(p_consumable, 4, 'verify');
  perform public.rpc_purchase_transition(p_consumable, 5, 'post');
  if exists (select 1 from public.equipment_assets where id = p_consumable) then
    failures := failures || 'a consumable became a durable asset'::text;
  end if;
  if not exists (select 1 from public.ledger_entries
      where project_id = project and kind = 'expense' and amount = 40
        and idempotency_key = 'purchase:' || p_consumable) then
    failures := failures || 'a consumable was not posted as an expense'::text;
  end if;

  -- ------------------------------------------------- 5. duplicate equipment
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_save_equipment_asset(asset1, brand, 'Primary kit', 'Tools', 'Site',
    'SN-B7-1', 'REG-B7-1', 100, null);
  begin
    perform public.rpc_save_equipment_asset(gen_random_uuid(), brand, 'Serial clone', null, null,
      '  sn-b7-1 ', 'REG-B7-2', null, null);
    failures := failures || 'a duplicate serial number was accepted'::text;
  exception when unique_violation then
    if sqlerrm <> 'duplicate_serial_number' then failures := failures || ('duplicate serial: ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_save_equipment_asset(gen_random_uuid(), brand, 'Registration clone', null, null,
      'SN-B7-2', ' reg-b7-1 ', null, null);
    failures := failures || 'a duplicate registration number was accepted'::text;
  exception when unique_violation then
    if sqlerrm <> 'duplicate_registration_number' then
      failures := failures || ('duplicate registration: ' || sqlerrm);
    end if;
  end;
  update public.equipment_assets set archived = true where id = asset1;
  perform public.rpc_save_equipment_asset(gen_random_uuid(), brand, 'Replacement kit', null, null,
    'SN-B7-1', 'REG-B7-1', null, null);
  if (select count(*) from public.equipment_assets
      where organization_id = org and serial_number = 'SN-B7-1' and not archived) <> 1 then
    failures := failures || 'archiving did not release the duplicate serial number'::text;
  end if;

  -- ------------------------------------------------- 6. KPI role access and corrections
  insert into public.attendance_policies
    (organization_id, effective_on, approved_by, work_start, work_end, break_windows,
     weekends, holidays, tracked_users, geofence, retention_days, kpi_rules)
    values (org, today - 120, mgr, '10:00', '19:00', '[{"start":"13:00","end":"14:00"}]'::jsonb,
            array[0,6], '{}'::date[], array[emp,mgr,ceo], null, null, rules)
    on conflict (organization_id, effective_on) do update set
      approved_by = excluded.approved_by, tracked_users = excluded.tracked_users,
      kpi_rules = excluded.kpi_rules
    returning id into pol;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  team := public.rpc_kpi_team(closed_month);
  if not (team->>'active')::boolean then
    failures := failures || 'the closed KPI month is not active'::text;
  end if;
  select s.task_score, s.attendance_score into frozen_task, frozen_att
    from public.kpi_monthly_snapshots s
    where s.organization_id = org and s.user_id = emp and s.month = closed_month
    order by s.as_of desc limit 1;
  if frozen_task is null then
    failures := failures || 'team KPI read did not persist a closed snapshot'::text;
  end if;

  -- Role, not the permission grid, decides team access.
  update public.role_permissions set allowed = true
    where organization_id = org and role = 'manager' and permission = 'kpi.team.read';
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_kpi_team(closed_month);
    failures := failures || 'a permitted manager read the team KPI'::text;
  exception when insufficient_privilege then
    if sqlerrm <> 'forbidden' then failures := failures || ('manager team KPI: ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_kpi_correct(emp, closed_month, '{"score":42}'::jsonb, '{"score":7}'::jsonb, 'manager attempt');
    failures := failures || 'a manager corrected a KPI snapshot'::text;
  exception when insufficient_privilege then null;
  end;
  res := public.rpc_kpi_workspace(closed_month);
  if (res->>'can_read_team')::boolean then
    failures := failures || 'a manager is offered team KPI access'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_kpi_team(closed_month);
    failures := failures || 'an employee read the team KPI'::text;
  exception when insufficient_privilege then
    if sqlerrm <> 'forbidden' then failures := failures || ('employee team KPI: ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_kpi_correct(emp, closed_month, '{"score":42}'::jsonb, '{"score":7}'::jsonb, 'employee attempt');
    failures := failures || 'an employee corrected a KPI snapshot'::text;
  exception when insufficient_privilege then null;
  end;
  res := public.rpc_kpi_workspace(closed_month);
  if (res->>'can_read_team')::boolean then
    failures := failures || 'an employee is offered team KPI access'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_kpi_team(closed_month);
    failures := failures || 'the team KPI was read at AAL1'::text;
  exception when insufficient_privilege then
    if sqlerrm <> 'mfa_required' then failures := failures || ('team KPI AAL1: ' || sqlerrm); end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_kpi_correct(emp, date_trunc('month', today)::date,
      '{"score":42}'::jsonb, '{"score":7}'::jsonb, 'open month');
    failures := failures || 'an open month was corrected'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'validation' then failures := failures || ('open month: ' || sqlerrm); end if;
  end;
  begin
    perform public.rpc_kpi_correct(emp, closed_month,
      '{"score":42}'::jsonb, '{"score":7}'::jsonb, '   ');
    failures := failures || 'a blank correction reason was accepted'::text;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.rpc_kpi_correct(emp, closed_month,
      '{"score":"high"}'::jsonb, '{"score":7}'::jsonb, 'non numeric');
    failures := failures || 'a non-numeric correction score was accepted'::text;
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.rpc_kpi_correct(emp, (closed_month - interval '2 months')::date,
      '{"score":42}'::jsonb, '{"score":7}'::jsonb, 'no snapshot');
    failures := failures || 'a month without a snapshot was corrected'::text;
  exception when invalid_parameter_value then
    if sqlerrm <> 'snapshot_missing' then failures := failures || ('missing snapshot: ' || sqlerrm); end if;
  end;

  res := public.rpc_kpi_correct(emp, closed_month,
    '{"score":42,"note":"reviewed"}'::jsonb, '{"score":7,"note":"reviewed"}'::jsonb,
    'Audited correction fixture');
  corr1 := (res->>'id')::uuid;
  if corr1 is null then failures := failures || 'the CEO correction did not return an id'::text; end if;
  -- Separate transactions carry distinct timestamps; this test runs inside one, so order them.
  update public.kpi_snapshot_corrections set created_at = created_at - interval '1 minute'
    where id = corr1;

  res := public.rpc_kpi_correct(emp, closed_month,
    '{"score":43,"note":"second review"}'::jsonb, '{"score":8,"note":"second review"}'::jsonb,
    'Second audited correction');
  corr2 := (res->>'id')::uuid;

  select s.task_score, s.attendance_score into after_task, after_att
    from public.kpi_monthly_snapshots s
    where s.organization_id = org and s.user_id = emp and s.month = closed_month
    order by s.as_of desc limit 1;
  if after_task is distinct from frozen_task or after_att is distinct from frozen_att then
    failures := failures || 'a correction rewrote the frozen snapshot'::text;
  end if;

  team := public.rpc_kpi_team(closed_month);
  select value into item from jsonb_array_elements(team->'members')
    where value->>'user_id' = emp::text;
  if (item->'task'->>'score')::numeric <> 43 or (item->'attendance'->>'score')::numeric <> 8 then
    failures := failures || 'team KPI did not apply the latest correction'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_kpi_workspace(closed_month);
  if (res->'task'->>'score')::numeric <> 43 or (res->'attendance'->>'score')::numeric <> 8 then
    failures := failures || 'personal KPI did not apply the correction'::text;
  end if;
  hist := public.rpc_kpi_history(3);
  select value into item from jsonb_array_elements(hist) where value->>'month' = closed_month::text;
  if item is null or (item->'task'->>'score')::numeric <> 43 then
    failures := failures || 'KPI history did not apply the correction'::text;
  end if;
  if jsonb_array_length(hist) <> (select count(distinct month) from public.kpi_monthly_snapshots
      where organization_id = org and user_id = emp) then
    failures := failures || 'personal KPI history exposed another member'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  corrections := public.rpc_kpi_corrections(3);
  if jsonb_array_length(corrections) <> 2 then
    failures := failures || 'the correction log did not record both corrections'::text;
  end if;
  if not corrections->0 @> jsonb_build_object('id', corr2, 'reason', 'Second audited correction',
      'name', 'Batch Employee') then
    failures := failures || 'the latest correction is missing or unattributed'::text;
  end if;
  if (corrections->0->'previous_task'->>'score')::numeric <> 42
     or (corrections->1->'previous_task'->>'score')::numeric <> (frozen_task->>'score')::numeric then
    failures := failures || 'correction chaining does not preserve the previous result'::text;
  end if;
  if not exists (select 1 from public.audit_logs
      where action = 'kpi.correct' and entity_id in (corr1, corr2) and actor_id = ceo) then
    failures := failures || 'KPI corrections were not audited'::text;
  end if;

  -- Closed KPI tables stay inaccessible to API roles.
  if has_table_privilege('authenticated', 'public.kpi_snapshot_corrections', 'select')
     or has_table_privilege('anon', 'public.kpi_snapshot_corrections', 'select') then
    failures := failures || 'kpi_snapshot_corrections is directly readable'::text;
  end if;
  if has_function_privilege('anon', 'public.rpc_post_general_expense(numeric,date,text,text,text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_expire_abandoned_receipts()', 'execute') then
    failures := failures || 'a Batch 07 function is executable by anon'::text;
  end if;

  if cardinality(failures) > 0 then
    raise exception 'batch7_business_policies_smoke: % failed assertion(s): %',
      cardinality(failures), failures;
  end if;
  raise notice 'batch7_business_policies_smoke: PASS';
end;
$do$;
rollback;
