-- Batch 06.5 assignment smoke: Manager assigns employees on a draft project,
-- CEO approval activates the assignments, employees execute and submit,
-- managers review and request revisions, and cross-brand access is rejected.
--
-- Run as the database owner on the isolated Supabase stack after migrations:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/batch65_task_assignment_smoke.sql
--
-- Everything runs in one rolled-back transaction with request.jwt.claims fixture
-- identities, matching phase4_attendance_smoke.sql / cross_brand_isolation_smoke.sql.
begin;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f6';
  org2 uuid := '00000000-0000-4000-8000-0000000000f7';
  brand uuid := '00000000-0000-4000-8000-0000000000b6';
  brand2 uuid := '00000000-0000-4000-8000-0000000000b7';
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  emp3 uuid := '00000000-0000-4000-8000-000000000124';
  ceo uuid := '00000000-0000-4000-8000-000000000125';
  outsider uuid := '00000000-0000-4000-8000-000000000126';
begin
  insert into public.organizations (id, name, slug)
    values (org, 'Batch65 Assignment Org', 'batch65-assignment-org'),
           (org2, 'Batch65 Outsider Org', 'batch65-outsider-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Batch65 Brand'), (brand2, org2, 'Batch65 Other Brand')
    on conflict (id) do nothing;

  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (mgr, 'b65-mgr@example.test', now(), '{"first_name":"Mona","last_name":"Manager"}'),
    (emp1, 'b65-emp1@example.test', now(), '{"first_name":"Alpha","last_name":"Employee"}'),
    (emp2, 'b65-emp2@example.test', now(), '{"first_name":"Beta","last_name":"Employee"}'),
    (emp3, 'b65-emp3@example.test', now(), '{"first_name":"Gamma","last_name":"Employee"}'),
    (ceo, 'b65-ceo@example.test', now(), '{"first_name":"Cara","last_name":"Ceo"}'),
    (outsider, 'b65-out@example.test', now(), '{"first_name":"Otto","last_name":"Outsider"}')
    on conflict (id) do nothing;
  insert into public.profiles (id, email, first_name, last_name, is_active) values
    (mgr, 'b65-mgr@example.test', 'Mona', 'Manager', true),
    (emp1, 'b65-emp1@example.test', 'Alpha', 'Employee', true),
    (emp2, 'b65-emp2@example.test', 'Beta', 'Employee', true),
    (emp3, 'b65-emp3@example.test', 'Gamma', 'Employee', true),
    (ceo, 'b65-ceo@example.test', 'Cara', 'Ceo', true),
    (outsider, 'b65-out@example.test', 'Otto', 'Outsider', true)
    on conflict (id) do update set
      first_name = excluded.first_name, last_name = excluded.last_name, is_active = true;
  insert into public.memberships (user_id, organization_id, role, status) values
    (mgr, org, 'manager', 'active'),
    (emp1, org, 'employee', 'active'),
    (emp2, org, 'employee', 'active'),
    (emp3, org, 'employee', 'active'),
    (ceo, org, 'ceo', 'active'),
    (outsider, org2, 'manager', 'active')
    on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  perform public.ensure_role_permissions(org2);
  insert into public.brand_members (brand_id, user_id) values
    (brand, mgr), (brand, emp1), (brand, emp2)
    on conflict (brand_id, user_id) do nothing;
  insert into public.employee_profiles (user_id, organization_id, position, weekly_hours) values
    (emp1, org, 'Designer', 40),
    (emp2, org, 'Copywriter', 40),
    (emp3, org, 'Analyst', 40)
    on conflict (user_id) do update set weekly_hours = excluded.weekly_hours;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Manager creates the draft project with per-employee tasks.
-- ---------------------------------------------------------------------------
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f6';
  brand uuid := '00000000-0000-4000-8000-0000000000b6';
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  project uuid;
  task_a uuid;
  task_b uuid;
  created jsonb;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  created := public.rpc_submit_project_intake(
    '00000000-0000-4000-8000-000000000901',
    0,
    jsonb_build_object(
      'brand_id', brand,
      'name', 'Batch 06.5 Assignment Project',
      'primary_manager_id', mgr,
      'member_ids', jsonb_build_array(emp1, emp2),
      'start_date', current_date::text,
      'due_date', (current_date + 30)::text,
      'contract_amount', '5000',
      'expense_budget', '1500',
      'description', 'Draft with employee-specific assignments',
      'recurrence', jsonb_build_object('frequency', 'none')
    ),
    jsonb_build_array(
      jsonb_build_object(
        'key', 'a',
        'title', 'Draft creative brief',
        'assignee_id', emp1,
        'due_date', (current_date + 10)::text,
        'parent_key', null,
        'description', 'Write the brief',
        'priority', 'high',
        'start_date', current_date::text,
        'estimated_hours', 8,
        'collaborator_ids', jsonb_build_array(emp2),
        'checklist', jsonb_build_array(
          jsonb_build_object('title', 'Draft', 'required', true),
          jsonb_build_object('title', 'Optional polish', 'required', false)
        ),
        'requires_deliverable', true
      ),
      jsonb_build_object(
        'key', 'b',
        'title', 'Review draft',
        'assignee_id', emp2,
        'due_date', (current_date + 12)::text,
        'parent_key', 'a',
        'collaborator_ids', '[]'::jsonb,
        'checklist', jsonb_build_array('Read the draft'),
        'estimated_hours', 4,
        'requires_deliverable', false
      )
    )
  );
  project := (created->>'id')::uuid;
  execute 'reset role';

  if (select status from public.projects where id = project) <> 'planned' then
    raise exception 'intake project should start planned';
  end if;
  select id into task_a from public.tasks where project_id = project and title = 'Draft creative brief';
  select id into task_b from public.tasks where project_id = project and title = 'Review draft';
  if task_a is null or task_b is null
     or (select parent_id from public.tasks where id = task_b) is distinct from task_a then
    raise exception 'intake did not create the hierarchical task set';
  end if;
  if (select requires_deliverable from public.tasks where id = task_a) is not true
     or (select count(*) from public.checklist_items where task_id = task_a) <> 2
     or (select count(*) from public.task_contributors where task_id = task_a and user_id = emp2) <> 1 then
    raise exception 'task options or collaborators were not persisted';
  end if;
  if (select count(*) from public.project_members
      where project_id = project and user_id in (emp1, emp2)) <> 2 then
    raise exception 'assignees and collaborators should be project members';
  end if;
  if exists (
    select 1 from public.notifications n
    where n.recipient_id in (emp1, emp2)
      and n.dedup_key like 'assign:%'
  ) then
    raise exception 'draft assignments must not notify before CEO approval';
  end if;
  if (select count(*) from public.task_assignment_events
      where project_id = project and kind = 'assigned') <> 2 then
    raise exception 'draft assignment history missing';
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Owner fixture: a review attachment the employee will submit.
-- ---------------------------------------------------------------------------
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f6';
  brand uuid := '00000000-0000-4000-8000-0000000000b6';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  project uuid;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  insert into public.attachments (
    id, organization_id, brand_id, project_id, name, kind, storage_path, uploaded_by_id
  ) values (
    '00000000-0000-4000-8000-000000000821', org, brand, project,
    'brief-v1.pdf', 'file', 'batch65/brief-v1.pdf', emp1
  );
end;
$do$;

-- ---------------------------------------------------------------------------
-- Picker, summary and authorization gates.
-- ---------------------------------------------------------------------------
do $do$
declare
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  emp3 uuid := '00000000-0000-4000-8000-000000000124';
  project uuid;
  people jsonb;
  summary jsonb;
  workload numeric;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  people := public.rpc_project_assignment_people(project, null, null);
  if not exists (
    select 1 from jsonb_array_elements(people) p
    where (p->>'id')::uuid = emp1 and p->>'avatar' = 'A'
      and (p->>'workload_percent')::numeric = 20
  ) or exists (
    select 1 from jsonb_array_elements(people) p where (p->>'id')::uuid = emp3
  ) then
    raise exception 'assignment picker roster/workload mismatch: %', people;
  end if;
  people := public.rpc_project_assignment_people(project, null, 'Beta');
  if jsonb_array_length(people) <> 1 or (people->0->>'id')::uuid <> emp2 then
    raise exception 'assignment picker search mismatch: %', people;
  end if;

  summary := public.rpc_project_assignment_summary(project);
  if (summary#>>'{project,proposed_budget}')::numeric <> 1500
     or (summary#>>'{totals,people}')::int <> 2
     or (summary#>>'{totals,tasks}')::int <> 2
     or (summary#>>'{totals,assigned}')::int <> 2
     or (summary#>>'{totals,unassigned}')::int <> 0
     or jsonb_array_length(summary->'history') < 2 then
    raise exception 'assignment summary totals mismatch: %', summary;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(summary->'people') p
    where (p->>'id')::uuid = emp1
      and (p->>'open_tasks')::int = 1
      and (p->>'completed_tasks')::int = 0
      and (p->>'collaborating_tasks')::int = 0
  ) or not exists (
    select 1 from jsonb_array_elements(summary->'people') p
    where (p->>'id')::uuid = emp2
      and (p->>'collaborating_tasks')::int = 1
  ) then
    raise exception 'assignment summary people mismatch: %', summary->'people';
  end if;
  select (p->>'workload_percent')::numeric into workload
  from jsonb_array_elements(summary->'people') p where (p->>'id')::uuid = emp2;
  if workload <> 10 then
    raise exception 'assignment summary workload mismatch: %', workload;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(summary->'people') p,
      jsonb_array_elements(p->'tasks') t
    where (t->>'title') = 'Draft creative brief'
      and (t->>'requires_deliverable')::boolean
      and (t->>'checklist_total')::int = 2
      and jsonb_array_length(t->'collaborators') = 1
  ) then
    raise exception 'assignment summary task options missing';
  end if;

  -- Employees cannot read the manager/CEO summary or mutate assignments.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp1, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  begin
    perform public.rpc_project_assignment_summary(project);
    raise exception 'employee read the assignment summary';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rpc_create_task(project, 'Unauthorized task', (current_date + 5)::date, emp2);
    raise exception 'employee created a task';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rpc_task_reassign(
      (select id from public.tasks where project_id = project and title = 'Review draft'), emp1);
    raise exception 'employee reassigned a task';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.rpc_task_set_contributors(
      (select id from public.tasks where project_id = project and title = 'Draft creative brief'),
      array[emp2]);
    raise exception 'employee changed collaborators';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
end;
$do$;

-- ---------------------------------------------------------------------------
-- Draft changes stay silent and roster rules hold.
-- ---------------------------------------------------------------------------
do $do$
declare
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  emp3 uuid := '00000000-0000-4000-8000-000000000124';
  project uuid;
  task_a uuid;
  task_b uuid;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  select id into task_a from public.tasks where project_id = project and title = 'Draft creative brief';
  select id into task_b from public.tasks where project_id = project and title = 'Review draft';
  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  begin
    perform public.rpc_task_set_contributors(task_a, array[emp3]);
    raise exception 'off-roster collaborator was accepted';
  exception when insufficient_privilege then null;
  end;

  perform public.rpc_task_set_contributors(task_a, array[emp2]);
  perform public.rpc_task_reassign(task_b, emp1);
  perform public.rpc_task_reassign(task_b, emp2);
  execute 'reset role';

  if exists (
    select 1 from public.notifications n
    where n.recipient_id in (emp1, emp2) and n.dedup_key like 'assign:%'
  ) then
    raise exception 'draft reassignment notified before CEO approval';
  end if;
  if (select count(*) from public.task_assignment_events
      where project_id = project and kind = 'reassigned') <> 2 then
    raise exception 'draft reassignment history missing';
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- CEO approval activates the assignments.
-- ---------------------------------------------------------------------------
do $do$
declare
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  ceo uuid := '00000000-0000-4000-8000-000000000125';
  project uuid;
  summary jsonb;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  perform set_config('request.jwt.claims',
    json_build_object('sub', ceo, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_project_approve(project);
  summary := public.rpc_project_assignment_summary(project);
  execute 'reset role';

  if (select status from public.projects where id = project) <> 'in_progress' then
    raise exception 'CEO approval did not activate the project';
  end if;
  if (select count(*) from public.notifications
      where dedup_key like 'project-active:' || project::text || ':%') <> 2
     or not exists (
       select 1 from public.notifications n
       where n.recipient_id = emp1 and n.dedup_key = 'project-active:' || project::text || ':' || emp1::text
     )
     or not exists (
       select 1 from public.notifications n
       where n.recipient_id = emp2 and n.dedup_key = 'project-active:' || project::text || ':' || emp2::text
     ) then
    raise exception 'activation notifications missing';
  end if;
  if (select count(*) from public.task_assignment_events
      where project_id = project and kind = 'activated') <> 2 then
    raise exception 'activation history missing';
  end if;
  if (summary#>>'{project,status}') <> 'in_progress'
     or (summary#>>'{project,proposed_budget}')::numeric <> 1500 then
    raise exception 'CEO approval overlay summary mismatch: %', summary->'project';
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Cross-brand isolation and history visibility.
-- ---------------------------------------------------------------------------
do $do$
declare
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  emp3 uuid := '00000000-0000-4000-8000-000000000124';
  outsider uuid := '00000000-0000-4000-8000-000000000126';
  project uuid;
  task_a uuid;
  visible int;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  select id into task_a from public.tasks where project_id = project and title = 'Draft creative brief';

  -- Off-project employee cannot read assignment history.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp3, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into visible from public.task_assignment_events where project_id = project;
  execute 'reset role';
  if visible <> 0 then
    raise exception 'off-project employee read assignment history';
  end if;

  -- Project collaborator can read it.
  perform set_config('request.jwt.claims',
    json_build_object('sub', emp2, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into visible from public.task_assignment_events where project_id = project;
  execute 'reset role';
  if visible < 4 then
    raise exception 'project member could not read assignment history: %', visible;
  end if;

  -- Another organization's manager cannot touch the project.
  perform set_config('request.jwt.claims',
    json_build_object('sub', outsider, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.rpc_project_assignment_summary(project);
    raise exception 'cross-org summary succeeded';
  exception when no_data_found then null;
  end;
  begin
    perform public.rpc_task_set_contributors(task_a, array[emp2]);
    raise exception 'cross-org collaborator change succeeded';
  exception when no_data_found then null;
  end;
  begin
    perform public.rpc_task_reassign(task_a, emp2);
    raise exception 'cross-org reassignment succeeded';
  exception when no_data_found then null;
  end;
  begin
    perform public.rpc_project_assignment_people(project, null, null);
    raise exception 'cross-org picker succeeded';
  exception when insufficient_privilege or no_data_found then null;
  end;
  execute 'reset role';
end;
$do$;

-- ---------------------------------------------------------------------------
-- Employee executes the subtask; manager reviews it.
-- ---------------------------------------------------------------------------
do $do$
declare
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  project uuid;
  task_b uuid;
  approval uuid;
  result jsonb;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  select id into task_b from public.tasks where project_id = project and title = 'Review draft';

  perform set_config('request.jwt.claims',
    json_build_object('sub', emp2, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_task_start(task_b);
  update public.checklist_items set is_done = true where task_id = task_b;
  result := public.rpc_task_submit_review(task_b, 'Reviewed', null);
  approval := (result->>'approval_id')::uuid;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_decide_approval(approval, 'approve', '', 'Accepted');
  execute 'reset role';

  if (select status from public.tasks where id = task_b) <> 'done' then
    raise exception 'subtask review did not complete the task';
  end if;
  if not exists (
    select 1 from public.notifications
    where recipient_id = emp2 and dedup_key = 'decision:' || approval::text
  ) then
    raise exception 'assignee was not notified of the review decision';
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Employee executes the deliverable task; revision round-trip preserves history.
-- ---------------------------------------------------------------------------
do $do$
declare
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp1 uuid := '00000000-0000-4000-8000-000000000122';
  project uuid;
  task_a uuid;
  attachment uuid := '00000000-0000-4000-8000-000000000821';
  approval1 uuid;
  approval2 uuid;
  result jsonb;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  select id into task_a from public.tasks where project_id = project and title = 'Draft creative brief';

  perform set_config('request.jwt.claims',
    json_build_object('sub', emp1, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_task_start(task_a);
  update public.checklist_items set is_done = true where task_id = task_a and required;
  begin
    perform public.rpc_task_submit_review(task_a, 'No file', null);
    raise exception 'submission without a required deliverable succeeded';
  exception when raise_exception then
    if SQLERRM <> 'deliverable_required' then raise; end if;
  end;
  result := public.rpc_task_submit_review(task_a, 'First version', array[attachment]);
  approval1 := (result->>'approval_id')::uuid;
  if (result->>'version_number')::int <> 1 then
    raise exception 'first submission version mismatch: %', result;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_decide_approval(approval1, 'request-revision', 'Clarify the audience', '');
  if (select status from public.tasks where id = task_a) <> 'revision' then
    raise exception 'revision decision did not return the task';
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', emp1, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_task_start(task_a);
  result := public.rpc_task_submit_review(task_a, 'Second version', array[attachment]);
  approval2 := (result->>'approval_id')::uuid;
  if (result->>'version_number')::int <> 2 then
    raise exception 'revision submission version mismatch: %', result;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform public.rpc_decide_approval(approval2, 'approve', '', 'Approved');
  execute 'reset role';

  if (select status from public.tasks where id = task_a) <> 'done' then
    raise exception 'approval did not complete the deliverable task';
  end if;
  if (select count(*) from public.deliverable_submissions
      where task_id = task_a and kind = 'task_review') <> 2
     or (select count(*) from public.approvals where task_id = task_a) <> 2 then
    raise exception 'submission or approval history was not preserved';
  end if;
  if not exists (
    select 1 from public.notifications where recipient_id = emp1
      and dedup_key = 'decision:' || approval1::text
  ) or not exists (
    select 1 from public.notifications where recipient_id = emp1
      and dedup_key = 'decision:' || approval2::text
  ) then
    raise exception 'revision/approval decisions did not notify the assignee';
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Unassigned work is surfaced separately, then assignable.
-- ---------------------------------------------------------------------------
do $do$
declare
  mgr uuid := '00000000-0000-4000-8000-000000000121';
  emp2 uuid := '00000000-0000-4000-8000-000000000123';
  project uuid;
  loose uuid := '00000000-0000-4000-8000-000000000631';
  summary jsonb;
begin
  select id into project from public.projects where name = 'Batch 06.5 Assignment Project';
  insert into public.tasks (id, project_id, title, description, status, priority, due_date)
    values (loose, project, 'Unscoped research task', '', 'todo', 'medium', current_date + 20);

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  summary := public.rpc_project_assignment_summary(project);
  if jsonb_array_length(summary->'unassigned') <> 1
     or (summary#>>'{unassigned,0,title}') <> 'Unscoped research task'
     or (summary#>>'{totals,unassigned}')::int <> 1 then
    raise exception 'unassigned tasks were not surfaced: %', summary->'unassigned';
  end if;
  perform public.rpc_task_reassign(loose, emp2);
  execute 'reset role';

  if not exists (
    select 1 from public.notifications
    where recipient_id = emp2 and dedup_key = 'assign:' || loose::text || ':' || emp2::text
  ) then
    raise exception 'post-approval reassignment did not notify the employee';
  end if;
  if not exists (
    select 1 from public.task_assignment_events
    where task_id = loose and kind = 'reassigned' and assignee_id = emp2
  ) then
    raise exception 'post-approval reassignment history missing';
  end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Grants.
-- ---------------------------------------------------------------------------
do $do$
begin
  if has_table_privilege('anon', 'public.task_assignment_events', 'SELECT')
     or has_function_privilege('anon', 'public.rpc_project_assignment_summary(uuid)', 'execute')
     or has_function_privilege('anon', 'public.rpc_project_assignment_people(uuid, uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.rpc_task_set_contributors(uuid, uuid[])', 'execute') then
    raise exception 'anon received batch 06.5 assignment privileges';
  end if;
  if not has_function_privilege('authenticated', 'public.rpc_project_assignment_summary(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.rpc_task_set_contributors(uuid, uuid[])', 'execute') then
    raise exception 'authenticated lost batch 06.5 assignment privileges';
  end if;
end;
$do$;

rollback;
