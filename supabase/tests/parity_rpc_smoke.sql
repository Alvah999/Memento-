-- Phase 4 static SQL expectations for local Supabase.
-- Run after `supabase db reset`. Every expectation is asserted: any false
-- value raises, so `psql -v ON_ERROR_STOP=1` fails the CI job.

do $do$
declare
  failures text[];
begin
  select array_agg(label order by ordinal) into failures
  from (values
    (1, $$has_function_privilege('authenticated', 'public.rpc_task_start(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_task_start(uuid)', 'execute')),
    (2, $$has_function_privilege('authenticated', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute')),
    (3, $$has_function_privilege('authenticated', 'public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_create_task(uuid, text, date, uuid, text, text, date, numeric)', 'execute')),
    (4, $$has_function_privilege('authenticated', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute')),
    (5, $$has_function_privilege('authenticated', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute')),
    (6, $$has_function_privilege('authenticated', 'public.rpc_send_chat_message(uuid, text, uuid[], uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_send_chat_message(uuid, text, uuid[], uuid)', 'execute')),
    (7, $$has_function_privilege('authenticated', 'public.rpc_rename_attachment(uuid, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_rename_attachment(uuid, text)', 'execute')),
    (8, $$has_function_privilege('authenticated', 'public.can_view_deliverable_submission(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.can_view_deliverable_submission(uuid)', 'execute')),
    (9, $$has_function_privilege('authenticated', 'public.rpc_project_start(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_start(uuid)', 'execute')),
    (10, $$has_function_privilege('authenticated', 'public.rpc_project_approve(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_approve(uuid)', 'execute')),
    (11, $$has_function_privilege('authenticated', 'public.rpc_project_request_completion(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_request_completion(uuid)', 'execute')),
    (12, $$has_function_privilege('authenticated', 'public.rpc_project_request_revisions(uuid, text, uuid[])', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_request_revisions(uuid, text, uuid[])', 'execute')),
    (13, $$has_function_privilege('authenticated', 'public.rpc_project_complete(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_complete(uuid)', 'execute')),
    (14, $$has_function_privilege('authenticated', 'public.rpc_project_archive(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_archive(uuid)', 'execute')),
    (15, $$has_function_privilege('authenticated', 'public.rpc_project_update_schedule(uuid, date, date)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_project_update_schedule(uuid, date, date)', 'execute')),
    (16, $$has_function_privilege('authenticated', 'public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)', 'execute')),
    (17, $$has_function_privilege('authenticated', 'public.rpc_delete_calendar_event(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_delete_calendar_event(uuid)', 'execute')),
    (18, $$has_function_privilege('authenticated', 'public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute')),
    (19, $$has_function_privilege('authenticated', 'public.rpc_set_calendar_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_set_calendar_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute')),
    (20, $$has_function_privilege('authenticated', 'public.rpc_edit_project_occurrence(uuid, text, date, date, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_edit_project_occurrence(uuid, text, date, date, text)', 'execute')),
    (21, $$has_function_privilege('authenticated', 'public.rpc_edit_calendar_occurrence(uuid, text, text, timestamptz, timestamptz)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_edit_calendar_occurrence(uuid, text, text, timestamptz, timestamptz)', 'execute')),
    (22, $$not has_function_privilege('anon', 'public.rpc_project_approve(uuid)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_project_approve(uuid)', 'execute')),
    (23, $$not has_function_privilege('anon', 'public.rpc_delete_calendar_event(uuid)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_delete_calendar_event(uuid)', 'execute')),
    (24, $$not has_table_privilege('authenticated', 'public.recurrence_rules', 'insert')$$, not has_table_privilege('authenticated', 'public.recurrence_rules', 'insert')),
    (25, $$not has_table_privilege('authenticated', 'public.recurrence_rules', 'select')$$, not has_table_privilege('authenticated', 'public.recurrence_rules', 'select')),
    (26, $$has_function_privilege('authenticated', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute')),
    (27, $$has_function_privilege('authenticated', 'public.rpc_report_submit(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_submit(uuid)', 'execute')),
    (28, $$has_function_privilege('authenticated', 'public.rpc_report_decide(uuid, text, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_decide(uuid, text, text)', 'execute')),
    (29, $$has_function_privilege('authenticated', 'public.rpc_report_list(text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_list(text)', 'execute')),
    (30, $$has_function_privilege('authenticated', 'public.rpc_report_get(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_get(uuid)', 'execute')),
    (31, $$has_function_privilege('authenticated', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute')),
    (32, $$has_function_privilege('authenticated', 'public.rpc_report_unlink_attachment(uuid, uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_unlink_attachment(uuid, uuid)', 'execute')),
    (33, $$not has_function_privilege('anon', 'public.rpc_report_decide(uuid, text, text)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_report_decide(uuid, text, text)', 'execute')),
    (34, $$not has_function_privilege('anon', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute')),
    (35, $$has_function_privilege('authenticated', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute')),
    (36, $$has_function_privilege('authenticated', 'public.rpc_create_external_link(text, text, uuid, uuid, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_create_external_link(text, text, uuid, uuid, text)', 'execute')),
    (37, $$has_function_privilege('authenticated', 'public.rpc_share_attachment(uuid, uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_share_attachment(uuid, uuid)', 'execute')),
    (38, $$has_function_privilege('authenticated', 'public.rpc_delete_attachment(uuid)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_delete_attachment(uuid)', 'execute')),
    (39, $$has_function_privilege('authenticated', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute')),
    (40, $$has_function_privilege('authenticated', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute')),
    (41, $$has_function_privilege('authenticated', 'public.rpc_search(text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_search(text)', 'execute')),
    (42, $$has_function_privilege('authenticated', 'public.rpc_notification_summary()', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_notification_summary()', 'execute')),
    (43, $$has_function_privilege('authenticated', 'public.rpc_workload(text, date, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_workload(text, date, text)', 'execute')),
    (44, $$has_function_privilege('authenticated', 'public.rpc_report_employees_directory()', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_report_employees_directory()', 'execute')),
    (45, $$not has_function_privilege('anon', 'public.rpc_report_employees_directory()', 'execute')$$, not has_function_privilege('anon', 'public.rpc_report_employees_directory()', 'execute')),
    (46, $$has_function_privilege('authenticated', 'public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)', 'execute')$$, has_function_privilege('authenticated', 'public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)', 'execute')),
    (47, $$not has_function_privilege('anon', 'public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_create_project(uuid, text, uuid, date, date, uuid[], numeric, text)', 'execute')),
    (48, $$not has_function_privilege('authenticated', 'public.projects_enforce_mutations()', 'execute')$$, not has_function_privilege('authenticated', 'public.projects_enforce_mutations()', 'execute')),
    (49, $$not has_function_privilege('anon', 'public.projects_enforce_mutations()', 'execute')$$, not has_function_privilege('anon', 'public.projects_enforce_mutations()', 'execute')),
    (50, $$not has_function_privilege('anon', 'public.rpc_task_start(uuid)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_task_start(uuid)', 'execute')),
    (51, $$not has_function_privilege('anon', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute')$$, not has_function_privilege('anon', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute')),
    (52, $$not has_function_privilege('anon', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute')),
    (53, $$not has_function_privilege('anon', 'public.rpc_send_chat_message(uuid, text, uuid[], uuid)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_send_chat_message(uuid, text, uuid[], uuid)', 'execute')),
    (54, $$not has_function_privilege('anon', 'public.rpc_rename_attachment(uuid, text)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_rename_attachment(uuid, text)', 'execute')),
    (55, $$not has_function_privilege('anon', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_create_attachment(text, text, bigint, text, uuid, uuid, text)', 'execute')),
    (56, $$not has_function_privilege('anon', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute')$$, not has_function_privilege('anon', 'public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])', 'execute')),
    (57, $$not has_function_privilege('anon', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute')$$, not has_function_privilege('anon', 'public.rpc_admin_set_brand_memberships(uuid, uuid[])', 'execute')),
    (58, $$not has_function_privilege('anon', 'public.rpc_workload(text, date, text)', 'execute')$$, not has_function_privilege('anon', 'public.rpc_workload(text, date, text)', 'execute'))
  ) as t(ordinal, label, ok)
  where not ok;
  if failures is not null then
    raise exception 'parity_rpc_smoke: % failed assertion(s): %', cardinality(failures), failures;
  end if;
end;
$do$;

-- Dedup uniqueness is org-scoped.
do $$
begin
  if not exists (
    select 1 from pg_indexes
    where tablename = 'file_blobs' and indexdef ilike '%organization_id%content_sha256%'
  ) then
    raise exception 'parity_rpc_smoke: file_blobs missing organization_id + content_sha256 index';
  end if;
end;
$$;

-- Attachments soft-delete must not cascade-delete blobs (ON DELETE RESTRICT).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.attachments'::regclass
      and confrelid = 'public.file_blobs'::regclass
      and confdeltype = 'r'
  ) then
    raise exception 'parity_rpc_smoke: attachments -> file_blobs FK is not ON DELETE RESTRICT';
  end if;
end;
$$;
