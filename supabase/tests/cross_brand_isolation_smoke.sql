-- Cross-brand isolation smoke for the batch-3 / phase-4 workspace surfaces.
--
-- Run as the database owner on the isolated Supabase stack after all migrations:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cross_brand_isolation_smoke.sql
--
-- The transaction rolls back all fixture writes in its dedicated organization.
-- Role claims are simulated with request.jwt.claims exactly like phase4_attendance_smoke.sql.
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f5';
  brand_a uuid := '00000000-0000-4000-8000-0000000000b5';
  brand_b uuid := '00000000-0000-4000-8000-0000000000c5';
  mgr_a uuid := '00000000-0000-4000-8000-000000000111';
  emp_a uuid := '00000000-0000-4000-8000-000000000112';
  mgr_b uuid := '00000000-0000-4000-8000-000000000113';
  su uuid := '00000000-0000-4000-8000-000000000114';
  ceo uuid := '00000000-0000-4000-8000-000000000115';
  cli uuid := '00000000-0000-4000-8000-000000000116';
  project_b uuid := '00000000-0000-4000-8000-000000000601';
  project_a uuid := gen_random_uuid();
  material_a uuid := gen_random_uuid();
  material_b uuid := gen_random_uuid();
  linked_material uuid := gen_random_uuid();
  asset_a uuid := '00000000-0000-4000-8000-000000000701';
  asset_b uuid := '00000000-0000-4000-8000-000000000702';
  booking uuid := gen_random_uuid();
  purchase uuid := gen_random_uuid();
  returned_purchase uuid := gen_random_uuid();
  payment public.ledger_entries;
  replay public.ledger_entries;
  posted jsonb;
  evidence_path text;
  slot_start timestamptz := now() + interval '10 days';
  res jsonb;
  unprotected text;
  failures text[] := array[]::text[];
begin
  -- ---------------------------------------------------------------- fixtures
  insert into public.organizations (id, name, slug)
    values (org, 'Cross Brand Smoke Org', 'cross-brand-smoke-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand_a, org, 'Cross Brand A'),
           (brand_b, org, 'Cross Brand B')
    on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (mgr_a, 'cross-mgr-a@example.test', now(), '{"first_name":"Cross","last_name":"ManagerA"}'),
    (emp_a, 'cross-emp-a@example.test', now(), '{"first_name":"Cross","last_name":"EmployeeA"}'),
    (mgr_b, 'cross-mgr-b@example.test', now(), '{"first_name":"Cross","last_name":"ManagerB"}'),
    (su, 'cross-super@example.test', now(), '{"first_name":"Cross","last_name":"Super"}'),
    (ceo, 'cross-ceo@example.test', now(), '{"first_name":"Cross","last_name":"Ceo"}'),
    (cli, 'cross-client@example.test', now(), '{"first_name":"Cross","last_name":"Client"}')
    on conflict (id) do nothing;
  insert into public.profiles (id, email, first_name, last_name, is_active)
    values (mgr_a, 'cross-mgr-a@example.test', 'Cross', 'ManagerA', true),
           (emp_a, 'cross-emp-a@example.test', 'Cross', 'EmployeeA', true),
           (mgr_b, 'cross-mgr-b@example.test', 'Cross', 'ManagerB', true),
           (su, 'cross-super@example.test', 'Cross', 'Super', true),
           (ceo, 'cross-ceo@example.test', 'Cross', 'Ceo', true),
           (cli, 'cross-client@example.test', 'Cross', 'Client', true)
    on conflict (id) do update set
      first_name = excluded.first_name, last_name = excluded.last_name, is_active = true;

  insert into public.memberships (user_id, organization_id, role, status) values
    (mgr_a, org, 'manager', 'active'),
    (emp_a, org, 'employee', 'active'),
    (mgr_b, org, 'manager', 'active'),
    (su, org, 'super_admin', 'active'),
    (ceo, org, 'ceo', 'active'),
    (cli, org, 'client', 'active')
    on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);

  insert into public.brand_members (brand_id, user_id) values
    (brand_a, mgr_a), (brand_a, emp_a), (brand_b, mgr_b)
    on conflict (brand_id, user_id) do nothing;

  perform set_config('app.project_rpc', '1', true);
  insert into public.projects
    (id, organization_id, brand_id, name, status, priority, created_by_id)
    values (project_b, org, brand_b, 'Cross Brand B Project', 'in_progress', 'medium', mgr_b),
           (project_a, org, brand_a, 'Operational Project', 'in_progress', 'medium', mgr_a)
    on conflict (id) do nothing;
  perform set_config('app.project_rpc', '0', true);
  insert into public.project_members (project_id,user_id,project_role) values (project_a,emp_a,'member');
  insert into public.project_finances (project_id,contract_amount) values (project_a,1000)
    on conflict (project_id) do update set contract_amount = excluded.contract_amount;

  insert into public.attachments (id, organization_id, brand_id, project_id, name, kind, external_url, uploaded_by_id)
    values (material_a, org, brand_a, project_a, 'Brand A material', 'link', 'https://example.test/a', emp_a),
           (material_b, org, brand_b, project_b, 'Brand B material', 'link', 'https://example.test/b', mgr_b),
           (linked_material, org, brand_a, project_a, 'Shared material', 'link', 'https://example.test/share', mgr_a);
  insert into public.attachment_shares(attachment_id, user_id) values (linked_material, emp_a);

  perform set_config('request.jwt.claims', json_build_object('sub', mgr_a, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if jsonb_array_length(public.rpc_search('Cross Brand B')->'brands') <> 0
    or jsonb_array_length(public.rpc_search('Cross Brand B')->'projects') <> 0
    or jsonb_array_length(public.rpc_search('Cross Brand A')->'brands') <> 1
    or jsonb_array_length(public.rpc_search('%%')->'brands') <> 0 then
    raise exception 'workspace search failed to respect RLS or literal matching';
  end if;
  begin
    perform public.rpc_delete_attachment(material_b);
    raise exception 'Manager could trash a different brand material';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rpc_delete_attachment(linked_material);
    raise exception 'shared material was moved to Trash';
  exception when check_violation then
    if SQLERRM <> 'material_in_use' then raise; end if;
  end;
  begin
    perform public.rpc_update_workspace_organization('Renamed', '', '', '');
    raise exception 'Manager could change organization settings';
  exception when insufficient_privilege then null;
  end;
  perform public.rpc_delete_attachment(material_a);
  perform public.rpc_delete_attachment(material_a);
  if public.can_read_attachment(material_a) or (select count(*) from public.rpc_list_material_trash(brand_a)) <> 1
    or (select count(*) from public.rpc_list_material_trash(brand_b)) <> 0 then
    raise exception 'Trash list, visible materials, or brand filtering is inconsistent';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_b, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_restore_material(material_a);
    raise exception 'Manager could restore a different brand material';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_a, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_restore_material(material_a);
    raise exception 'AAL1 restore succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_a, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_restore_material(material_a);
  perform public.rpc_restore_material(material_a);
  if not public.can_read_attachment(material_a) then raise exception 'restored material is unavailable'; end if;
  execute 'reset role';
  if (select count(*) from public.audit_logs where entity_id = material_a and action in ('material_trashed', 'material_restored')) <> 2 then
    raise exception 'duplicate or missing audit entries for Trash';
  end if;

  insert into public.equipment_assets (id, organization_id, brand_id, name, created_by) values
    (asset_a, org, brand_a, 'Brand A Kit', mgr_a),
    (asset_b, org, brand_b, 'Brand B Kit', mgr_b)
    on conflict (id) do nothing;

  -- ------------------------------------------- 1. manager of A sees only brand A
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr_a, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_equipment_workspace(null);
  if (select count(*) from jsonb_array_elements(res->'assets') a where a->>'id' = asset_a::text) <> 1 then
    failures := failures || 'manager A cannot see their own brand asset'::text;
  end if;
  if exists (select 1 from jsonb_array_elements(res->'assets') a where a->>'id' = asset_b::text) then
    failures := failures || 'manager A saw a brand B asset in the unfiltered workspace'::text;
  end if;

  res := public.rpc_equipment_workspace(brand_b);
  if jsonb_array_length(res->'assets') <> 0 then
    failures := failures || 'manager A read brand B assets by brand id'::text;
  end if;

  begin
    perform public.rpc_save_equipment_asset(
      gen_random_uuid(), brand_b, 'Cross brand write attempt');
    failures := failures || 'manager A saved an asset into brand B'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then
      failures := failures || ('manager A brand B write: unexpected error ' || sqlerrm);
    end if;
  end;

  begin
    perform public.rpc_book_equipment(
      gen_random_uuid(), project_b, array[asset_a], now() + interval '1 day', now() + interval '2 days');
    failures := failures || 'manager A booked equipment against a brand B project'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then
      failures := failures || ('manager A brand B booking: unexpected error ' || sqlerrm);
    end if;
  end;

  -- ------------------------------------------- 2. employee of A sees only brand A
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp_a, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_equipment_workspace(null);
  if exists (select 1 from jsonb_array_elements(res->'assets') a where a->>'id' = asset_b::text) then
    failures := failures || 'employee A saw a brand B asset'::text;
  end if;

  -- ------------------------------------------- 3. brand B manager is scoped to B only
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr_b, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_equipment_workspace(null);
  if exists (select 1 from jsonb_array_elements(res->'assets') a where a->>'id' = asset_a::text) then
    failures := failures || 'manager B saw a brand A asset'::text;
  end if;
  if (select count(*) from jsonb_array_elements(res->'assets') a where a->>'id' = asset_b::text) <> 1 then
    failures := failures || 'manager B cannot see their own brand asset'::text;
  end if;

  -- ------------------------------------------- 4. org leadership sees both brands
  perform set_config('request.jwt.claims',
    json_build_object('sub', su, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_equipment_workspace(null);
  if (select count(*) from jsonb_array_elements(res->'assets') a
        where a->>'id' in (asset_a::text, asset_b::text)) <> 2 then
    failures := failures || 'super admin cannot see both brands'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  res := public.rpc_equipment_workspace(null);
  if (select count(*) from jsonb_array_elements(res->'assets') a
        where a->>'id' in (asset_a::text, asset_b::text)) <> 2 then
    failures := failures || 'ceo cannot see both brands'::text;
  end if;

  -- ------------------------------------------- 5. clients are excluded from the workspace
  perform set_config('request.jwt.claims',
    json_build_object('sub', cli, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_equipment_workspace(null);
    failures := failures || 'client read the equipment workspace'::text;
  exception when others then
    if sqlerrm <> 'forbidden' then
      failures := failures || ('client equipment workspace: unexpected error ' || sqlerrm);
    end if;
  end;

  -- ------------------------------------------- 6. direct table access is closed
  if has_table_privilege('anon', 'public.equipment_assets', 'select')
     or has_table_privilege('authenticated', 'public.equipment_assets', 'select') then
    failures := failures || 'equipment_assets is directly readable by API roles'::text;
  end if;
  if has_table_privilege('anon', 'public.equipment_bookings', 'select')
     or has_table_privilege('authenticated', 'public.equipment_bookings', 'select') then
    failures := failures || 'equipment_bookings is directly readable by API roles'::text;
  end if;
  if has_table_privilege('anon', 'public.attendance_requests', 'select')
     or has_table_privilege('authenticated', 'public.attendance_requests', 'select') then
    failures := failures || 'attendance_requests is directly readable by API roles'::text;
  end if;

  -- Every phase-4/batch-3 table must keep RLS on. Tables without policies are
  -- default-deny for API roles; access is exclusively through SECURITY DEFINER RPCs.
  select string_agg(c.relname, ', ') into unprotected from (
    select c.relname from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      and c.relname in (
        'equipment_assets', 'equipment_bookings', 'equipment_booking_items',
        'attendance_policies', 'attendance_events', 'attendance_locations',
        'attendance_corrections', 'attendance_requests',
        'kpi_work_report_ratings', 'kpi_monthly_snapshots',
        'workspace_purchasing_policy', 'purchase_requests', 'equipment_external_rentals')
  ) c;
  if unprotected is not null then
    failures := failures || ('RLS disabled on: ' || unprotected);
  end if;

  -- Finance posts require AAL2 and a scoped project. A retry must match its original payload.
  perform set_config('request.jwt.claims', json_build_object('sub',mgr_a,'aal','aal1','role','authenticated')::text, true);
  begin
    perform public.rpc_post_ledger(project_a,'payment',125.50,current_date,'','deposit','contract-deposit');
    raise exception 'AAL1 posted a ledger entry';
  exception when sqlstate '42501' then
    if sqlerrm <> 'mfa_required' then raise; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub',mgr_a,'aal','aal2','role','authenticated')::text, true);
  payment := public.rpc_post_ledger(project_a,'payment',125.50,current_date,'','deposit','contract-deposit');
  replay := public.rpc_post_ledger(project_a,'payment',125.50,current_date,'','deposit','contract-deposit');
  if payment.id <> replay.id then raise exception 'finance retry created another entry'; end if;
  begin
    perform public.rpc_post_ledger(project_a,'payment',126,current_date,'','deposit','contract-deposit');
    raise exception 'ledger retry accepted a changed amount';
  exception when serialization_failure then null;
  end;
  begin
    perform public.rpc_post_ledger(project_b,'expense',1,current_date);
    raise exception 'manager posted into an out-of-scope project';
  exception when no_data_found then null;
  end;
  begin
    perform public.rpc_post_ledger(project_a,'payment',875,current_date);
    raise exception 'payment exceeded the remaining receivable';
  exception when raise_exception then
    if sqlerrm <> 'overpay' then raise; end if;
  end;
  perform public.rpc_post_ledger(project_a,'expense',50.25,current_date);
  res := public.rpc_finance_project_balances(project_a)->0;
  if (res->>'received')::numeric is distinct from 125.50
     or (res->>'receivable')::numeric is distinct from 874.50
     or (res->>'expense')::numeric is distinct from 50.25
     or (res->>'profit')::numeric is distinct from 949.75 then
    raise exception 'financial balances disagree with posted entries';
  end if;
  insert into public.ledger_entries(project_id,kind,amount,happened_on,reverses_id,created_by_id)
    values(project_a,'reversal',125.50,current_date,payment.id,mgr_a);
  res := public.rpc_finance_project_balances(project_a)->0;
  if (res->>'received')::numeric is distinct from 0 or (res->>'receivable')::numeric is distinct from 1000 then
    raise exception 'reversed payment still contributes to the balances';
  end if;

  -- Equipment availability is enforced by the database, including overlapping resize and stale writes.
  perform public.rpc_book_equipment(booking,project_a,array[asset_a],slot_start,slot_start + interval '2 hours');
  perform public.rpc_book_equipment(booking,project_a,array[asset_a],slot_start,slot_start + interval '2 hours');
  perform public.rpc_change_equipment_booking(booking,1,slot_start + interval '1 hour',slot_start + interval '4 hours');
  begin
    perform public.rpc_book_equipment(gen_random_uuid(),project_a,array[asset_a],slot_start + interval '3 hours',slot_start + interval '5 hours');
    raise exception 'overlapping equipment reservation succeeded';
  exception when exclusion_violation then null;
  end;
  begin
    perform public.rpc_change_equipment_booking(booking,1,p_cancel => true);
    raise exception 'stale equipment cancellation succeeded';
  exception when serialization_failure then null;
  end;
  perform public.rpc_change_equipment_booking(booking,2,p_cancel => true);
  perform public.rpc_change_equipment_booking(booking,2,p_cancel => true);
  perform public.rpc_book_equipment(gen_random_uuid(),project_a,array[asset_a],slot_start + interval '3 hours',slot_start + interval '5 hours');

  -- Purchasing follows the assignee/manager/CEO chain, and incomplete evidence cannot advance.
  perform set_config('request.jwt.claims', json_build_object('sub',su,'aal','aal2','role','authenticated')::text, true);
  perform public.rpc_configure_purchasing(100,false,'{"fixture-kit":"durable"}'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub',emp_a,'aal','aal2','role','authenticated')::text, true);
  perform public.rpc_submit_purchase(purchase,project_a,'Local operational purchase',50,'Fixture');
  perform public.rpc_submit_purchase(purchase,project_a,'Local operational purchase',50,'Fixture');
  perform public.rpc_submit_purchase(returned_purchase,project_a,'Local returned purchase',130,'Fixture');
  begin
    perform public.rpc_finance_project_balances(project_a);
    raise exception 'employee accessed finance balances';
  exception when insufficient_privilege then null;
  end;
  res := public.rpc_workspace_directory();
  if not res @> jsonb_build_array(jsonb_build_object('id',mgr_a))
     or res @> jsonb_build_array(jsonb_build_object('id',mgr_b))
     or res @> jsonb_build_array(jsonb_build_object('id',cli)) then
    raise exception 'employee directory exceeded its brand scope';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub',mgr_a,'aal','aal2','role','authenticated')::text, true);
  begin
    perform public.rpc_admin_set_brand_memberships(mgr_a,array[brand_a,brand_b]);
    raise exception 'manager was allowed to assign their own brands';
  exception when insufficient_privilege then null;
  end;
  perform public.rpc_purchase_transition(purchase,1,'forward');
  perform public.rpc_purchase_transition(returned_purchase,1,'forward');
  begin
    perform public.rpc_purchase_transition(purchase,1,'forward');
    raise exception 'duplicate forwarding was accepted';
  exception when serialization_failure then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub',ceo,'aal','aal2','role','authenticated')::text, true);
  perform public.rpc_purchase_transition(purchase,2,'approve');
  begin
    perform public.rpc_purchase_transition(returned_purchase,2,'approve');
    raise exception 'estimate above the synthetic ceiling was approved';
  exception when invalid_parameter_value then
    if sqlerrm <> 'purchase_limit' then raise; end if;
  end;
  perform public.rpc_purchase_transition(returned_purchase,2,'return');
  perform set_config('request.jwt.claims', json_build_object('sub',mgr_a,'aal','aal2','role','authenticated')::text, true);
  begin
    perform public.rpc_purchase_transition(returned_purchase,3,'record',30,current_date);
    raise exception 'returned request became a purchase';
  exception when insufficient_privilege then null;
  end;
  res := public.rpc_purchase_transition(purchase,3,'record',50,current_date,'fixture-kit');
  evidence_path := res->>'receipt_path';
  begin
    perform public.rpc_purchase_transition(purchase,4,'finalize');
    raise exception 'purchase finalized without a receipt';
  exception when invalid_parameter_value then
    if sqlerrm <> 'receipt_missing' then raise; end if;
  end;
  begin
    perform public.rpc_purchase_transition(purchase,4,'post');
    raise exception 'unverified purchase posted to the ledger';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects(bucket_id,name) values ('finance-evidence',evidence_path);
  perform public.rpc_purchase_transition(purchase,4,'finalize');
  perform public.rpc_purchase_transition(purchase,5,'verify');
  posted := public.rpc_purchase_transition(purchase,6,'post');
  if not posted @> public.rpc_purchase_transition(purchase,6,'post') or posted->>'ledger_id' is null
     or (select count(*) from public.ledger_entries where project_id = project_a and idempotency_key = 'purchase:' || purchase) <> 1
     or (select count(*) from public.equipment_assets where id = purchase and brand_id = brand_a) <> 1 then
    raise exception 'purchase retry failed to preserve one expense and one durable asset';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub',su,'aal','aal2','role','authenticated')::text, true);
  perform public.rpc_admin_set_brand_memberships(mgr_a,array[brand_a,brand_b]);
  perform public.rpc_admin_set_membership(emp_a,'employee','suspended');
  if public.rpc_workspace_directory() @> jsonb_build_array(jsonb_build_object('id',emp_a)) then
    raise exception 'suspended employee remains in the directory';
  end if;
  perform public.rpc_admin_set_membership(emp_a,'employee','active');
  perform set_config('request.jwt.claims', json_build_object('sub',mgr_a,'aal','aal2','role','authenticated')::text, true);
  res := public.rpc_workspace_directory();
  if not res @> jsonb_build_array(jsonb_build_object('id',mgr_a,'brands',jsonb_build_array('Cross Brand A','Cross Brand B')))
     or not res @> jsonb_build_array(jsonb_build_object('id',mgr_b))
     or not res @> jsonb_build_array(jsonb_build_object('id',emp_a)) then
    raise exception 'authorized staff and multi-brand changes did not persist';
  end if;

  if cardinality(failures) > 0 then
    raise exception 'cross_brand_isolation_smoke: % failed assertion(s): %',
      cardinality(failures), failures;
  end if;
  raise notice 'cross_brand_isolation_smoke: PASS';
end;
$do$;
rollback;
