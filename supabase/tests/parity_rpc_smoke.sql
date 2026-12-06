-- Phase 4 static SQL expectations for local Supabase.
-- Run after `supabase db reset` with seed data as authenticated roles.
-- This file documents required EXECUTE grants; it is not applied to Seoul.

-- Authenticated may execute lifecycle RPCs; anon must not.
select has_function_privilege('authenticated', 'public.rpc_task_start(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_send_chat_message(uuid, text, uuid[])', 'execute');
select has_function_privilege('authenticated', 'public.rpc_rename_attachment(uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.can_view_deliverable_submission(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_start(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_approve(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_request_completion(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_request_revisions(uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_complete(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_archive(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_project_update_schedule(uuid, date, date)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_delete_calendar_event(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_set_calendar_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_edit_project_occurrence(uuid, text, date, date, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_edit_calendar_occurrence(uuid, text, text, timestamptz, timestamptz)', 'execute');
select not has_function_privilege('anon', 'public.rpc_project_approve(uuid)', 'execute');
select not has_function_privilege('anon', 'public.rpc_delete_calendar_event(uuid)', 'execute');
select not has_table_privilege('authenticated', 'public.recurrence_rules', 'insert');
select not has_table_privilege('authenticated', 'public.recurrence_rules', 'select');

select has_function_privilege('authenticated', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_submit(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_decide(uuid, text, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_list(text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_get(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_unlink_attachment(uuid, uuid)', 'execute');
select not has_function_privilege('anon', 'public.rpc_report_decide(uuid, text, text)', 'execute');
select not has_function_privilege('anon', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_external_link(text, text, uuid, uuid, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_share_attachment(uuid, uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_delete_attachment(uuid)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute');
select has_function_privilege('authenticated', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute');
select has_function_privilege('authenticated', 'public.rpc_search(text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_notification_summary()', 'execute');
select has_function_privilege('authenticated', 'public.rpc_workload(text, date, text)', 'execute');
select has_function_privilege('authenticated', 'public.rpc_report_employees_directory()', 'execute');
select not has_function_privilege('anon', 'public.rpc_report_employees_directory()', 'execute');
select has_function_privilege('authenticated', 'public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)', 'execute');
select not has_function_privilege('anon', 'public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)', 'execute');
-- Project create is RPC-only (app.project_rpc); trigger helper not callable by API roles.
select not has_function_privilege('authenticated', 'public.projects_enforce_mutations()', 'execute');
select not has_function_privilege('anon', 'public.projects_enforce_mutations()', 'execute');

select not has_function_privilege('anon', 'public.rpc_task_start(uuid)', 'execute');
select not has_function_privilege('anon', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute');
select not has_function_privilege('anon', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute');
select not has_function_privilege('anon', 'public.rpc_send_chat_message(uuid, text, uuid[])', 'execute');
select not has_function_privilege('anon', 'public.rpc_rename_attachment(uuid, text)', 'execute');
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
