-- Batch 06.7: Super Admin inherits CEO/Manager lifecycle + attendance/purchase gates.
-- Local synthetic; rolled back. Preserves MFA + no-self-approval checks.
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f8';
  brand uuid := '00000000-0000-4000-8000-0000000000b8';
  sa uuid := '00000000-0000-4000-8000-000000000151';
  ceo uuid := '00000000-0000-4000-8000-000000000152';
  mgr uuid := '00000000-0000-4000-8000-000000000153';
  emp uuid := '00000000-0000-4000-8000-000000000154';
  project uuid := '00000000-0000-4000-8000-000000000a81';
  task uuid := '00000000-0000-4000-8000-000000000b81';
  purchase uuid := '00000000-0000-4000-8000-000000000c81';
  req_mgr uuid := '00000000-0000-4000-8000-000000000d81';
  req_ceo uuid := '00000000-0000-4000-8000-000000000d82';
  corr uuid := '00000000-0000-4000-8000-000000000d83';
  ws jsonb;
  inbox jsonb;
  st text;
  due_date date := current_date + 14;
begin
  insert into public.organizations (id, name, slug)
    values (org, 'Batch67 SA Org', 'batch67-sa-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Batch67 SA Brand')
    on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (sa, 'b67-sa@example.test', now(), '{"first_name":"Sam","last_name":"Admin"}'),
    (ceo, 'b67-sa-ceo@example.test', now(), '{"first_name":"Cora","last_name":"CEO"}'),
    (mgr, 'b67-sa-mgr@example.test', now(), '{"first_name":"Mina","last_name":"Manager"}'),
    (emp, 'b67-sa-emp@example.test', now(), '{"first_name":"Eddy","last_name":"Employee"}')
  on conflict (id) do nothing;

  insert into public.profiles (id, email, first_name, last_name, is_active) values
    (sa, 'b67-sa@example.test', 'Sam', 'Admin', true),
    (ceo, 'b67-sa-ceo@example.test', 'Cora', 'CEO', true),
    (mgr, 'b67-sa-mgr@example.test', 'Mina', 'Manager', true),
    (emp, 'b67-sa-emp@example.test', 'Eddy', 'Employee', true)
  on conflict (id) do update set is_active = true;

  insert into public.memberships (user_id, organization_id, role, status) values
    (sa, org, 'super_admin', 'active'),
    (ceo, org, 'ceo', 'active'),
    (mgr, org, 'manager', 'active'),
    (emp, org, 'employee', 'active')
  on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  insert into public.brand_members (brand_id, user_id) values
    (brand, sa), (brand, ceo), (brand, mgr), (brand, emp)
  on conflict (brand_id, user_id) do nothing;

  -- Helpers
  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  if not public.is_ceo_equivalent() or not public.is_manager_equivalent() then
    raise exception 'SA helpers failed';
  end if;
  if not public.has_permission('project.approve')
     or not public.has_permission('project.schedule.update')
     or not public.has_permission('task.assign') then
    raise exception 'SA has_permission short-circuit failed';
  end if;

  -- Project lifecycle as SA (approve + reopen)
  perform set_config('app.project_rpc', '1', true);
  insert into public.projects (
    id, organization_id, brand_id, name, status, primary_manager_id, created_by_id,
    start_date, due_date
  ) values (
    project, org, brand, 'SA Lifecycle', 'planned', mgr, mgr, current_date, due_date
  ) on conflict (id) do update
    set status = 'planned', archived = false, completed_at = null;
  insert into public.project_members (project_id, user_id, project_role) values
    (project, sa, 'manager'), (project, mgr, 'manager'), (project, emp, 'member')
  on conflict do nothing;
  perform set_config('app.project_rpc', '', true);

  execute 'set local role authenticated';
  perform public.rpc_project_approve(project);
  select status::text into st from public.projects where id = project;
  if st is distinct from 'in_progress' then
    raise exception 'SA project approve failed: %', st;
  end if;

  -- Reopen finished project (CEO inheritance)
  execute 'reset role';
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'done', completed_at = timezone('utc', now()), archived = false where id = project;
  perform set_config('app.project_rpc', '', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_project_reopen(project, 'sa reopen');
  select status::text into st from public.projects where id = project;
  if st is distinct from 'revision' then
    raise exception 'SA project reopen failed: %', st;
  end if;

  perform set_config('app.task_rpc', '1', true);
  insert into public.tasks (id, project_id, title, status, primary_assignee_id, created_by_id, due_date, start_date)
    values (task, project, 'SA Task', 'todo', emp, sa, due_date, current_date)
  on conflict (id) do update set status = 'todo', archived = false, due_date = excluded.due_date, start_date = current_date;
  perform set_config('app.task_rpc', '', true);

  -- SA can write schedule directly (Manager inheritance via has_permission)
  update public.tasks t set start_date = current_date + 1, estimated_hours = 3 where t.id = task;
  if not found then raise exception 'SA schedule update failed'; end if;

  execute 'reset role';
  insert into public.workspace_purchasing_policy (organization_id, purchase_limit, allow_external_rentals, classifications)
    values (org, 500, false, '{"Kit":"durable"}'::jsonb)
  on conflict (organization_id) do update set purchase_limit = 500, classifications = '{"Kit":"durable"}'::jsonb;
  insert into public.project_finances (project_id, contract_amount)
    values (project, 1000)
  on conflict (project_id) do update set contract_amount = excluded.contract_amount;

  -- Purchase decide as SA
  insert into public.purchase_requests (
    id, organization_id, brand_id, project_id, item, estimate, reason, status, version, requester_id
  ) values (
    purchase, org, brand, project, 'SA Gear', 100.00, 'test', 'submitted', 1, emp
  ) on conflict (id) do update set status = 'submitted', version = 1;

  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := public.rpc_purchase_workspace(brand);
  if not exists (
       select 1 from jsonb_array_elements(coalesce(ws->'requests', '[]'::jsonb)) r
       where r->>'id' = purchase::text and coalesce((r->>'can_decide')::boolean, false)
     ) then
    raise exception 'SA purchase can_decide false: %', ws;
  end if;
  perform public.rpc_purchase_transition(purchase, 1, 'approve');
  execute 'reset role';
  select status into st from public.purchase_requests where id = purchase;
  if st is distinct from 'approved' then
    raise exception 'SA purchase approve failed: %', st;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- Attendance workspace flags
  ws := public.rpc_attendance_workspace(null);
  if not coalesce((ws->>'can_review_request')::boolean, false)
     or not coalesce((ws->>'can_review_correction')::boolean, false)
     or not coalesce((ws->>'can_review_location')::boolean, false) then
    raise exception 'SA attendance review flags missing: %', ws;
  end if;

  -- Manager-stage leave request → SA reviews like Manager
  execute 'reset role';
  insert into public.attendance_requests (
    id, organization_id, user_id, kind, start_day, end_day, note, status
  ) values (
    req_mgr, org, emp, 'leave', current_date + 2, current_date + 3, 'leave', 'pending'
  ) on conflict (id) do update set status = 'pending', user_id = emp;

  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  inbox := public.rpc_attendance_request_inbox(null);
  if not exists (
    select 1 from jsonb_array_elements(inbox) r where r->>'id' = req_mgr::text
  ) then
    raise exception 'SA inbox missing pending request: %', inbox;
  end if;
  perform public.rpc_attendance_request_decide(req_mgr, 'approved', 'sa manager stage');
  execute 'reset role';
  select status into st from public.attendance_requests where id = req_mgr;
  if st is distinct from 'manager_approved' then
    raise exception 'SA manager-stage decide failed: %', st;
  end if;

  -- CEO-stage finalize as SA
  execute 'reset role';
  insert into public.attendance_requests (
    id, organization_id, user_id, kind, start_day, end_day, note, status, manager_decided_by, manager_decided_at
  ) values (
    req_ceo, org, emp, 'leave', current_date + 5, current_date + 6, 'leave2', 'manager_approved', mgr, now()
  ) on conflict (id) do update
    set status = 'manager_approved', user_id = emp, manager_decided_by = mgr;

  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_attendance_request_decide(req_ceo, 'approved', 'sa ceo stage');
  execute 'reset role';
  select status into st from public.attendance_requests where id = req_ceo;
  if st is distinct from 'approved' then
    raise exception 'SA ceo-stage decide failed: %', st;
  end if;

  -- Correction decide as SA
  execute 'reset role';
  insert into public.attendance_corrections (
    id, organization_id, user_id, work_day, reason, status
  ) values (
    corr, org, emp, current_date - 1, 'missed punch', 'pending'
  ) on conflict (id) do update set status = 'pending', user_id = emp;
  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_attendance_correction_decide(corr, 'approved', 'sa corr');
  execute 'reset role';
  select status into st from public.attendance_corrections where id = corr;
  if st is distinct from 'approved' then
    raise exception 'SA correction decide failed: %', st;
  end if;

  -- No self-approval: SA cannot decide own request
  execute 'reset role';
  insert into public.attendance_requests (
    id, organization_id, user_id, kind, start_day, end_day, note, status
  ) values (
    '00000000-0000-4000-8000-000000000d84', org, sa, 'leave', current_date + 8, current_date + 8, 'self', 'pending'
  ) on conflict (id) do update set status = 'pending', user_id = sa;
  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.rpc_attendance_request_decide('00000000-0000-4000-8000-000000000d84', 'approved', 'self');
    raise exception 'SA self-approval should fail';
  exception when others then
    if sqlerrm = 'SA self-approval should fail' then raise; end if;
    if sqlerrm is distinct from 'invalid_state' then
      raise exception 'unexpected self-approval error: %', sqlerrm;
    end if;
  end;

  -- AAL1 still blocked on privileged decide
  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_attendance_correction_decide(corr, 'rejected', 'no mfa');
    raise exception 'AAL1 should require MFA';
  exception when others then
    if sqlerrm = 'AAL1 should require MFA' then raise; end if;
    if sqlerrm is distinct from 'mfa_required' then
      raise exception 'unexpected MFA error: %', sqlerrm;
    end if;
  end;

  execute 'reset role';
  raise notice 'batch67_super_admin_smoke OK';
end;
$do$;
rollback;
