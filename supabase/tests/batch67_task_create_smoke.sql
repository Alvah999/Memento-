-- Batch 06.7 task create / self-assign / recurrence / overdue (local).
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000fa';
  brand uuid := '00000000-0000-4000-8000-0000000000ba';
  ceo uuid := '00000000-0000-4000-8000-000000000151';
  mgr uuid := '00000000-0000-4000-8000-000000000152';
  emp uuid := '00000000-0000-4000-8000-000000000153';
  emp2 uuid := '00000000-0000-4000-8000-000000000154';
  project uuid := '00000000-0000-4000-8000-000000000a95';
  created jsonb;
  task uuid;
  st text;
  sent int;
begin
  insert into public.organizations (id, name, slug)
    values (org, 'Batch67 Task Org', 'batch67-task-org') on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Batch67 Task Brand') on conflict (id) do nothing;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (ceo, 'b67t-ceo@example.test', now(), '{"first_name":"Cora","last_name":"CEO"}'),
    (mgr, 'b67t-mgr@example.test', now(), '{"first_name":"Mina","last_name":"Manager"}'),
    (emp, 'b67t-emp@example.test', now(), '{"first_name":"Eddy","last_name":"Employee"}'),
    (emp2, 'b67t-emp2@example.test', now(), '{"first_name":"Eva","last_name":"Employee"}')
  on conflict (id) do nothing;
  insert into public.profiles (id, email, first_name, last_name, is_active) values
    (ceo, 'b67t-ceo@example.test', 'Cora', 'CEO', true),
    (mgr, 'b67t-mgr@example.test', 'Mina', 'Manager', true),
    (emp, 'b67t-emp@example.test', 'Eddy', 'Employee', true),
    (emp2, 'b67t-emp2@example.test', 'Eva', 'Employee', true)
  on conflict (id) do update set is_active = true;
  insert into public.memberships (user_id, organization_id, role, status) values
    (ceo, org, 'ceo', 'active'), (mgr, org, 'manager', 'active'),
    (emp, org, 'employee', 'active'), (emp2, org, 'employee', 'active')
  on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  insert into public.brand_members (brand_id, user_id) values
    (brand, ceo), (brand, mgr), (brand, emp), (brand, emp2)
  on conflict do nothing;

  perform set_config('app.project_rpc', '1', true);
  insert into public.projects (id, organization_id, brand_id, name, status, start_date, due_date, primary_manager_id, created_by_id)
  values (project, org, brand, 'Task Create Project', 'in_progress', current_date - 30, current_date + 60, mgr, mgr)
  on conflict (id) do update set status = 'in_progress', archived = false, start_date = current_date - 30, due_date = current_date + 60;
  insert into public.project_members (project_id, user_id, project_role) values
    (project, mgr, 'manager'), (project, emp, 'member'), (project, emp2, 'member'), (project, ceo, 'member')
  on conflict do nothing;
  perform set_config('app.project_rpc', '', true);

  -- Employee can create for self.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  created := public.rpc_create_task_in_hierarchy(
    project, 'Self task', current_date + 5, emp, null, 'desc', 'medium', current_date, 2, null, null, false
  );
  task := (created->>'id')::uuid;
  execute 'reset role';

  -- Employee cannot assign others.
  begin
    perform set_config('request.jwt.claims',
      json_build_object('sub', emp, 'aal', 'aal2', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.rpc_create_task_in_hierarchy(
      project, 'Bad assign', current_date + 5, emp2, null, '', 'medium', current_date, 1, null, null, false
    );
    raise exception 'employee foreign assign should fail';
  exception when others then
    if sqlerrm = 'employee foreign assign should fail' then raise; end if;
  end;
  execute 'reset role';

  -- Manager shared task + recurrence.
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  created := public.rpc_create_task_in_hierarchy(
    project, 'Shared recur', current_date + 7, emp, null, '', 'medium', current_date, 3, array[emp2], null, false
  );
  task := (created->>'id')::uuid;
  perform public.rpc_set_task_recurrence(task, 'weekly', 1, current_date + 60);
  execute 'reset role';

  perform set_config('app.task_rpc', '1', true);
  update public.tasks
    set status = 'done',
        completed_at = timezone('utc', now()),
        start_date = current_date - 14,
        due_date = current_date - 7
    where id = task;
  perform set_config('app.task_rpc', '', true);
  perform public.rpc_process_task_recurrences(current_date);
  select status::text into st from public.tasks where id = task;
  if st is distinct from 'todo' then
    raise exception 'recurrence reopen failed: %', st;
  end if;

  -- Overdue notify dedupe.
  perform set_config('app.task_rpc', '1', true);
  update public.tasks set due_date = current_date - 2, status = 'in_progress' where id = task;
  perform set_config('app.task_rpc', '', true);
  select (public.rpc_notify_overdue_tasks(current_date)->>'sent')::int into sent;
  if sent < 1 then raise exception 'overdue notify sent=0'; end if;
  select (public.rpc_notify_overdue_tasks(current_date)->>'sent')::int into sent;
  if sent <> 0 then raise exception 'overdue duplicate notifications: %', sent; end if;
end;
$do$;
rollback;
select 'batch67_task_create_smoke' as result, true as ok;
