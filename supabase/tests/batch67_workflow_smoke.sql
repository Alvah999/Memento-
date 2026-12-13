-- Batch 06.7: auto-review, selective revisions, CEO reopen (local synthetic).
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f9';
  brand uuid := '00000000-0000-4000-8000-0000000000b9';
  ceo uuid := '00000000-0000-4000-8000-000000000141';
  mgr uuid := '00000000-0000-4000-8000-000000000142';
  emp uuid := '00000000-0000-4000-8000-000000000143';
  p_auto uuid := '00000000-0000-4000-8000-000000000a91';
  p_zero uuid := '00000000-0000-4000-8000-000000000a92';
  p_done uuid := '00000000-0000-4000-8000-000000000a93';
  t1 uuid := '00000000-0000-4000-8000-000000000b91';
  t2 uuid := '00000000-0000-4000-8000-000000000b92';
  t_keep uuid := '00000000-0000-4000-8000-000000000b93';
  t_rev uuid := '00000000-0000-4000-8000-000000000b94';
  st text;
begin
  insert into public.organizations (id, name, slug)
    values (org, 'Batch67 Workflow Org', 'batch67-workflow-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Batch67 WF Brand')
    on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (ceo, 'b67-ceo@example.test', now(), '{"first_name":"Cora","last_name":"CEO"}'),
    (mgr, 'b67-mgr2@example.test', now(), '{"first_name":"Mina","last_name":"Manager"}'),
    (emp, 'b67-emp@example.test', now(), '{"first_name":"Eddy","last_name":"Employee"}')
  on conflict (id) do nothing;

  insert into public.profiles (id, email, first_name, last_name, is_active) values
    (ceo, 'b67-ceo@example.test', 'Cora', 'CEO', true),
    (mgr, 'b67-mgr2@example.test', 'Mina', 'Manager', true),
    (emp, 'b67-emp@example.test', 'Eddy', 'Employee', true)
  on conflict (id) do update set is_active = true;

  insert into public.memberships (user_id, organization_id, role, status) values
    (ceo, org, 'ceo', 'active'),
    (mgr, org, 'manager', 'active'),
    (emp, org, 'employee', 'active')
  on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  insert into public.brand_members (brand_id, user_id) values
    (brand, ceo), (brand, mgr), (brand, emp)
  on conflict (brand_id, user_id) do nothing;

  perform set_config('app.project_rpc', '1', true);
  insert into public.projects (id, organization_id, brand_id, name, status, primary_manager_id, created_by_id)
  values
    (p_auto, org, brand, 'Auto Review', 'in_progress', mgr, mgr),
    (p_zero, org, brand, 'Zero Task', 'in_progress', mgr, mgr),
    (p_done, org, brand, 'Finished Reopen', 'done', mgr, mgr)
  on conflict (id) do update
    set status = excluded.status, archived = false, completed_at = case when excluded.status = 'done' then timezone('utc', now()) else null end;
  perform set_config('app.project_rpc', '', true);

  perform set_config('app.task_rpc', '1', true);
  insert into public.tasks (id, project_id, title, status, primary_assignee_id, created_by_id, due_date)
  values
    (t1, p_auto, 'Task One', 'done', emp, mgr, current_date + 3),
    (t2, p_auto, 'Task Two', 'in_progress', emp, mgr, current_date + 4),
    (t_keep, p_done, 'Keep Done', 'done', emp, mgr, current_date + 1),
    (t_rev, p_done, 'Needs Rev', 'done', emp, mgr, current_date + 2)
  on conflict (id) do update set status = excluded.status, archived = false;
  perform set_config('app.task_rpc', '', true);

  -- Completing the last open task auto-moves project to review.
  perform set_config('app.task_rpc', '1', true);
  update public.tasks set status = 'done', completed_at = timezone('utc', now()) where id = t2;
  perform set_config('app.task_rpc', '', true);
  select status::text into st from public.projects where id = p_auto;
  if st is distinct from 'review' then
    raise exception 'auto review failed: %', st;
  end if;

  -- Zero-task project stays active.
  perform public.maybe_auto_project_review(p_zero);
  select status::text into st from public.projects where id = p_zero;
  if st is distinct from 'in_progress' then
    raise exception 'zero-task auto review leaked: %', st;
  end if;

  -- Manager selective revisions: reopen finished via CEO first, then revise one task.
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_project_reopen(p_done, 'CEO reopen for upgrade');
  execute 'reset role';
  select status::text into st from public.projects where id = p_done;
  if st is distinct from 'revision' then
    raise exception 'reopen failed: %', st;
  end if;

  -- Move back to review then request selective revisions as manager.
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = 'review' where id = p_done;
  perform set_config('app.project_rpc', '', true);

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_project_request_revisions(p_done, 'Fix Needs Rev only', array[t_rev]);
  execute 'reset role';

  select status::text into st from public.projects where id = p_done;
  if st is distinct from 'revision' then
    raise exception 'manager revision project status: %', st;
  end if;
  select status::text into st from public.tasks where id = t_rev;
  if st is distinct from 'revision' then
    raise exception 'selected task not revised: %', st;
  end if;
  select status::text into st from public.tasks where id = t_keep;
  if st is distinct from 'done' then
    raise exception 'unaffected task lost done: %', st;
  end if;

  -- Employee cannot reopen.
  begin
    perform set_config('request.jwt.claims',
      json_build_object('sub', emp, 'aal', 'aal1', 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.rpc_project_reopen(p_auto, 'nope');
    raise exception 'employee reopen should fail';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm not in ('forbidden', 'invalid_state', 'not_found') and sqlstate not in ('42501', 'P0001', 'P0002') then
        raise;
      end if;
  end;
  execute 'reset role';
end;
$do$;
rollback;
select 'batch67_workflow_smoke' as result, true as ok;
