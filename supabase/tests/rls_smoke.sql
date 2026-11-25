-- Manual / CI smoke stubs for RLS. Run with a role JWT context in later automation.
-- Expectation notes only — full pgTAP suite lands with Auth seed users.

-- 1) anon has no table privileges
-- 2) employee cannot select client memberships
-- 3) client cannot select ledger_entries / project_finances
-- 4) manager cannot can_view_project outside brand scope
-- 5) project_receivable not executable by authenticated

select has_function_privilege('authenticated', 'public.project_receivable(uuid)', 'execute') as receivable_exec_should_be_false;
