-- Authorization smoke checks (run via Supabase SQL / CI with service role).
-- Expectation: all flagged columns evaluate to the documented boolean.

-- 1) Internal receivable helper must not be callable by API roles
select
  has_function_privilege('anon', 'public.project_receivable(uuid)', 'execute') as receivable_anon_should_be_false,
  has_function_privilege('authenticated', 'public.project_receivable(uuid)', 'execute') as receivable_auth_should_be_false;

-- 2) Client RPCs must not be executable by anon
select
  has_function_privilege('anon', 'public.rpc_me()', 'execute') as rpc_me_anon_should_be_false,
  has_function_privilege('authenticated', 'public.rpc_me()', 'execute') as rpc_me_auth_should_be_true,
  has_function_privilege(
    'anon',
    'public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text)',
    'execute'
  ) as rpc_ledger_anon_should_be_false,
  has_function_privilege(
    'authenticated',
    'public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text)',
    'execute'
  ) as rpc_ledger_auth_should_be_true;

-- 3) Trigger-only helpers must not be PostgREST-callable
select
  has_function_privilege('anon', 'public.handle_new_user()', 'execute') as handle_anon_should_be_false,
  has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') as handle_auth_should_be_false;

-- 4) Core business tables keep RLS enabled
select relname, relrowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and relkind = 'r'
  and relname in (
    'messages', 'ledger_entries', 'notifications', 'projects', 'memberships',
    'attachments', 'conversations', 'tasks', 'calendar_events', 'recurrence_rules',
    'written_reports', 'written_report_versions', 'written_report_attachments', 'written_report_decisions',
    'deliverable_submissions', 'deliverable_submission_attachments', 'message_attachments'
  )
order by 1;

-- 5) Project/calendar workflow RPCs: authenticated execute, anon denied; rules table RPC-only
select
  has_function_privilege('authenticated', 'public.rpc_project_approve(uuid)', 'execute') as approve_auth_true,
  has_function_privilege('anon', 'public.rpc_project_approve(uuid)', 'execute') as approve_anon_false,
  has_function_privilege('authenticated', 'public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)', 'execute') as cal_upd_auth_true,
  has_function_privilege('authenticated', 'public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute') as set_rec_auth_true,
  has_table_privilege('authenticated', 'public.recurrence_rules', 'insert') as rules_insert_auth_false,
  has_table_privilege('authenticated', 'public.recurrence_rules', 'select') as rules_select_auth_false;

-- 6) Written reports: RLS on, table writes revoked, helpers/RPCs gated
select
  has_function_privilege('authenticated', 'public.can_view_written_report(uuid)', 'execute') as can_view_report_auth_true,
  has_function_privilege('anon', 'public.can_view_written_report(uuid)', 'execute') as can_view_report_anon_false,
  has_function_privilege('authenticated', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute') as report_save_auth_true,
  has_function_privilege('anon', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute') as report_save_anon_false,
  has_function_privilege('authenticated', 'public.rpc_report_submit(uuid)', 'execute') as report_submit_auth_true,
  has_function_privilege('anon', 'public.rpc_report_submit(uuid)', 'execute') as report_submit_anon_false,
  has_function_privilege('authenticated', 'public.rpc_report_decide(uuid, text, text)', 'execute') as report_decide_auth_true,
  has_function_privilege('anon', 'public.rpc_report_decide(uuid, text, text)', 'execute') as report_decide_anon_false,
  has_function_privilege('authenticated', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute') as report_link_auth_true,
  has_function_privilege('anon', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute') as report_link_anon_false,
  has_table_privilege('authenticated', 'public.written_reports', 'insert') as written_reports_insert_auth_false,
  has_table_privilege('authenticated', 'public.written_reports', 'update') as written_reports_update_auth_false,
  has_table_privilege('authenticated', 'public.written_report_attachments', 'insert') as report_attach_insert_auth_false;

-- 7) Deliverables / chat file RPCs: authenticated execute, anon denied
select
  has_function_privilege('authenticated', 'public.can_view_deliverable_submission(uuid)', 'execute') as can_view_deliverable_auth_true,
  has_function_privilege('anon', 'public.can_view_deliverable_submission(uuid)', 'execute') as can_view_deliverable_anon_false,
  has_function_privilege('authenticated', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute') as submit_review_auth_true,
  has_function_privilege('anon', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute') as submit_review_anon_false,
  has_function_privilege('authenticated', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute') as link_completion_auth_true,
  has_function_privilege('anon', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute') as link_completion_anon_false,
  has_function_privilege('authenticated', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute') as list_deliverables_auth_true,
  has_function_privilege('anon', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute') as list_deliverables_anon_false,
  has_function_privilege('authenticated', 'public.rpc_send_chat_message(uuid, text, uuid[])', 'execute') as send_chat_auth_true,
  has_function_privilege('anon', 'public.rpc_send_chat_message(uuid, text, uuid[])', 'execute') as send_chat_anon_false,
  has_function_privilege('authenticated', 'public.rpc_rename_attachment(uuid, text)', 'execute') as rename_attachment_auth_true,
  has_function_privilege('anon', 'public.rpc_rename_attachment(uuid, text)', 'execute') as rename_attachment_anon_false;
