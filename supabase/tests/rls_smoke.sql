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
    'attachments', 'conversations', 'tasks'
  )
order by 1;
