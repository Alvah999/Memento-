-- Batch 06.6: proposed expense budget is stored apart from contract revenue.
-- Run on the isolated database after migrations:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/batch66_expense_budget_smoke.sql
begin;

do $do$
declare
  summary text := pg_get_functiondef('public.rpc_project_assignment_summary(uuid)'::regprocedure);
  intake text := pg_get_functiondef('public.rpc_submit_project_intake(uuid, bigint, jsonb, jsonb)'::regprocedure);
  schedule text := pg_get_functiondef('public.rpc_project_update_schedule(uuid, date, date)'::regprocedure);
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'project_finances' and column_name = 'expense_budget'
  ) then
    raise exception 'expense_budget column missing';
  end if;
  if position('pf.expense_budget' in summary) = 0 or position('pf.contract_amount' in summary) > 0 then
    raise exception 'assignment summary still aliases contract revenue as proposed budget';
  end if;
  if position('expense_budget' in intake) = 0 or position('contract_amount' in intake) = 0 then
    raise exception 'intake must keep contract revenue and write expense budget separately';
  end if;
  if position('task_outside_project' in schedule) = 0 then
    raise exception 'schedule update does not reject tasks left outside the project';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'guard_task_schedule_bounds' and tgrelid = 'public.tasks'::regclass
  ) then
    raise exception 'task schedule bound trigger missing';
  end if;
end;
$do$;

rollback;
