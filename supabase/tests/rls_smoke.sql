-- Authorization smoke checks (run via Supabase SQL / CI with service role).
-- Every expectation below is asserted: failures raise, so
-- `psql -v ON_ERROR_STOP=1` fails the CI job.

-- 1–3, 5–7) Privilege expectations
do $do$
declare
  failures text[];
begin
  select array_agg(label order by ordinal) into failures
  from (values
    (1, $$receivable_anon_false$$, not has_function_privilege('anon', 'public.project_receivable(uuid)', 'execute')),
    (2, $$receivable_auth_false$$, not has_function_privilege('authenticated', 'public.project_receivable(uuid)', 'execute')),

    (3, $$rpc_me_anon_false$$, not has_function_privilege('anon', 'public.rpc_me()', 'execute')),
    (4, $$rpc_me_auth_true$$, has_function_privilege('authenticated', 'public.rpc_me()', 'execute')),
    (5, $$rpc_ledger_anon_false$$, not has_function_privilege('anon', 'public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text)', 'execute')),
    (6, $$rpc_ledger_auth_true$$, has_function_privilege('authenticated', 'public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text)', 'execute')),

    (7, $$handle_anon_false$$, not has_function_privilege('anon', 'public.handle_new_user()', 'execute')),
    (8, $$handle_auth_false$$, not has_function_privilege('authenticated', 'public.handle_new_user()', 'execute')),

    (9, $$approve_auth_true$$, has_function_privilege('authenticated', 'public.rpc_project_approve(uuid)', 'execute')),
    (10, $$approve_anon_false$$, not has_function_privilege('anon', 'public.rpc_project_approve(uuid)', 'execute')),
    (11, $$cal_upd_auth_true$$, has_function_privilege('authenticated', 'public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)', 'execute')),
    (12, $$set_rec_auth_true$$, has_function_privilege('authenticated', 'public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean)', 'execute')),
    (13, $$rules_insert_auth_false$$, not has_table_privilege('authenticated', 'public.recurrence_rules', 'insert')),
    (14, $$rules_select_auth_false$$, not has_table_privilege('authenticated', 'public.recurrence_rules', 'select')),

    (15, $$can_view_report_auth_true$$, has_function_privilege('authenticated', 'public.can_view_written_report(uuid)', 'execute')),
    (16, $$can_view_report_anon_false$$, not has_function_privilege('anon', 'public.can_view_written_report(uuid)', 'execute')),
    (17, $$report_save_auth_true$$, has_function_privilege('authenticated', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute')),
    (18, $$report_save_anon_false$$, not has_function_privilege('anon', 'public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid)', 'execute')),
    (19, $$report_submit_auth_true$$, has_function_privilege('authenticated', 'public.rpc_report_submit(uuid)', 'execute')),
    (20, $$report_submit_anon_false$$, not has_function_privilege('anon', 'public.rpc_report_submit(uuid)', 'execute')),
    (21, $$report_decide_auth_true$$, has_function_privilege('authenticated', 'public.rpc_report_decide(uuid, text, text)', 'execute')),
    (22, $$report_decide_anon_false$$, not has_function_privilege('anon', 'public.rpc_report_decide(uuid, text, text)', 'execute')),
    (23, $$report_link_auth_true$$, has_function_privilege('authenticated', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute')),
    (24, $$report_link_anon_false$$, not has_function_privilege('anon', 'public.rpc_report_link_attachment(uuid, uuid)', 'execute')),
    (25, $$written_reports_insert_auth_false$$, not has_table_privilege('authenticated', 'public.written_reports', 'insert')),
    (26, $$written_reports_update_auth_false$$, not has_table_privilege('authenticated', 'public.written_reports', 'update')),
    (27, $$report_attach_insert_auth_false$$, not has_table_privilege('authenticated', 'public.written_report_attachments', 'insert')),

    (28, $$can_view_deliverable_auth_true$$, has_function_privilege('authenticated', 'public.can_view_deliverable_submission(uuid)', 'execute')),
    (29, $$can_view_deliverable_anon_false$$, not has_function_privilege('anon', 'public.can_view_deliverable_submission(uuid)', 'execute')),
    (30, $$submit_review_auth_true$$, has_function_privilege('authenticated', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute')),
    (31, $$submit_review_anon_false$$, not has_function_privilege('anon', 'public.rpc_task_submit_review(uuid, text, uuid[])', 'execute')),
    (32, $$link_completion_auth_true$$, has_function_privilege('authenticated', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute')),
    (33, $$link_completion_anon_false$$, not has_function_privilege('anon', 'public.rpc_link_project_completion_files(uuid, uuid[], text)', 'execute')),
    (34, $$list_deliverables_auth_true$$, has_function_privilege('authenticated', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute')),
    (35, $$list_deliverables_anon_false$$, not has_function_privilege('anon', 'public.rpc_list_deliverable_submissions(uuid, uuid)', 'execute')),
    (36, $$send_chat_auth_true$$, has_function_privilege('authenticated', 'public.rpc_send_chat_message(uuid, text, uuid[], uuid)', 'execute')),
    (37, $$send_chat_anon_false$$, not has_function_privilege('anon', 'public.rpc_send_chat_message(uuid, text, uuid[], uuid)', 'execute')),
    (38, $$rename_attachment_auth_true$$, has_function_privilege('authenticated', 'public.rpc_rename_attachment(uuid, text)', 'execute')),
    (39, $$rename_attachment_anon_false$$, not has_function_privilege('anon', 'public.rpc_rename_attachment(uuid, text)', 'execute'))
  ) as t(ordinal, label, ok)
  where not ok;
  if failures is not null then
    raise exception 'rls_smoke: % failed assertion(s): %', cardinality(failures), failures;
  end if;
end;
$do$;

-- 4) Core business tables exist and keep RLS enabled
do $$
declare
  missing text;
  unprotected text;
begin
  select string_agg(name, ', ') into missing
  from (values
    ('messages'), ('ledger_entries'), ('notifications'), ('projects'), ('memberships'),
    ('attachments'), ('conversations'), ('tasks'), ('calendar_events'), ('recurrence_rules'),
    ('written_reports'), ('written_report_versions'), ('written_report_attachments'), ('written_report_decisions'),
    ('deliverable_submissions'), ('deliverable_submission_attachments'), ('message_attachments')
  ) as v(name)
  where not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname = v.name
  );

  select string_agg(c.relname, ', ') into unprotected
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and not c.relrowsecurity
    and c.relname in (
      'messages', 'ledger_entries', 'notifications', 'projects', 'memberships',
      'attachments', 'conversations', 'tasks', 'calendar_events', 'recurrence_rules',
      'written_reports', 'written_report_versions', 'written_report_attachments', 'written_report_decisions',
      'deliverable_submissions', 'deliverable_submission_attachments', 'message_attachments'
    );

  if missing is not null then
    raise exception 'rls_smoke: missing table(s): %', missing;
  end if;
  if unprotected is not null then
    raise exception 'rls_smoke: RLS disabled on: %', unprotected;
  end if;
end;
$$;
