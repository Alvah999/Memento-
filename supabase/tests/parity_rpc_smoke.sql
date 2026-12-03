-- Phase 4 static SQL expectations for local Supabase.
-- Run after `supabase db reset` with seed data as authenticated roles.
-- This file documents required EXECUTE grants; it is not applied to Seoul.

-- Authenticated may execute lifecycle RPCs; anon must not.
select has_function_privilege('authenticated', 'public.rpc_task_start(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_task_submit_review(uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_start(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_complete(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_archive(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_external_link(text, text, uuid, uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_share_attachment(uuid, uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_delete_attachment(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute');
select has_function_privilege('authenticated', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute');
select has_function_privilege('authenticated', 'public.rpc_search(text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_notification_summary()', 'execute');
select has_function_privilege('authenticated', 'public.rpc_workload(text, date, text)', 'execute');

select not has_function_privilege('anon', 'public.rpc_task_start(uuid)', 'execute');
select not has_function_privilege('anon', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute');
select not has_function_privilege('anon', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute');
select not has_function_privilege('anon', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute');
select not has_function_privilege('anon', 'public.rpc_workload(text, date, text)', 'execute');

-- Dedup uniqueness is org-scoped.
select indexname from pg_indexes
where tablename = 'file_blobs' and indexdef ilike '%organization_id%content_sha256%';

-- Attachments soft-delete must not cascade-delete blobs via FK restrict.
select confdeltype from pg_constraint
where conname like '%blob%' and conrelid = 'public.attachments'::regclass;
