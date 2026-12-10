-- Cross-brand isolation smoke for the batch-3 / phase-4 workspace surfaces.
--
-- Run as the database owner on the isolated Supabase stack after all migrations:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cross_brand_isolation_smoke.sql
--
-- Fixtures live in their own organization (…00f5) and roll back through the single
-- transaction the DO block runs in, so the demo seed and other smoke fixtures are untouched.
-- Role claims are simulated with request.jwt.claims exactly like phase4_attendance_smoke.sql.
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
  asset_a uuid := '00000000-0000-4000-8000-000000000701';
  asset_b uuid := '00000000-0000-4000-8000-000000000702';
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
    values (project_b, org, brand_b, 'Cross Brand B Project', 'in_progress', 'medium', mgr_b)
    on conflict (id) do nothing;
  perform set_config('app.project_rpc', '0', true);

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

  if cardinality(failures) > 0 then
    raise exception 'cross_brand_isolation_smoke: % failed assertion(s): %',
      cardinality(failures), failures;
  end if;
  raise notice 'cross_brand_isolation_smoke: PASS';
end;
$do$;
