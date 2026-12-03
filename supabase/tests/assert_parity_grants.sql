-- Fail CI unless Phase 4/5 grant expectations hold after migrations 01–19.
do $$
begin
  if not has_function_privilege('authenticated', 'public.rpc_task_start(uuid)', 'execute') then
    raise exception 'authenticated missing rpc_task_start';
  end if;
  if not has_function_privilege('authenticated', 'public.rpc_workload(text, date, text)', 'execute') then
    raise exception 'authenticated missing rpc_workload';
  end if;
  if not has_function_privilege('authenticated', 'public.rpc_decide_approval(uuid, text, text, text)', 'execute') then
    raise exception 'authenticated missing rpc_decide_approval';
  end if;
  if has_function_privilege('anon', 'public.rpc_task_start(uuid)', 'execute') then
    raise exception 'anon must not execute rpc_task_start';
  end if;
  if has_function_privilege('anon', 'public.rpc_me()', 'execute') then
    raise exception 'anon must not execute rpc_me';
  end if;
  if not has_function_privilege('authenticated', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute') then
    raise exception 'authenticated missing rpc_registration_decide(uuid,text,text,text,uuid,uuid[])';
  end if;
  if to_regprocedure('public.rpc_registration_decide(uuid, text, text, text)') is not null then
    raise exception 'legacy rpc_registration_decide(uuid,text,text,text) must be dropped';
  end if;
  if to_regprocedure('public.rpc_registration_decide(uuid, text, text, text, uuid)') is not null then
    raise exception 'legacy rpc_registration_decide(uuid,text,text,text,uuid) must be dropped';
  end if;
  if not has_function_privilege('authenticated', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute') then
    raise exception 'authenticated missing rpc_admin_set_brand_memberships';
  end if;
  if has_function_privilege('authenticated', 'public.project_receivable(uuid)', 'execute') then
    raise exception 'authenticated must not execute project_receivable';
  end if;
  if not exists (
    select 1 from pg_indexes
    where tablename = 'file_blobs' and indexdef ilike '%organization_id%content_sha256%'
  ) then
    raise exception 'file_blobs org+sha unique index missing';
  end if;
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname = 'tasks' and not c.relrowsecurity
  ) then
    raise exception 'tasks RLS disabled';
  end if;
end $$;
