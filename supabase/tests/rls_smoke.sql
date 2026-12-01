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
    'attachments', 'conversations', 'tasks', 'calendar_events', 'recurrence_rules'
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
