-- UP: revoke anon EXECUTE on SECURITY DEFINER helpers/RPCs; lock trigger-only fns
-- DOWN: re-grant execute to anon (not recommended)

-- Fix mutable search_path advisor on set_updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- Client-facing RPCs: authenticated only (never anon)
revoke all on function public.rpc_me() from public;
revoke all on function public.rpc_me() from anon;
grant execute on function public.rpc_me() to authenticated;

revoke all on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) from public;
revoke all on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) from anon;
grant execute on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) to authenticated;

revoke all on function public.rpc_registration_status() from public;
revoke all on function public.rpc_registration_status() from anon;
grant execute on function public.rpc_registration_status() to authenticated;

revoke all on function public.rpc_submit_registration(text) from public;
revoke all on function public.rpc_submit_registration(text) from anon;
grant execute on function public.rpc_submit_registration(text) to authenticated;

revoke all on function public.rpc_brand_contacts(uuid) from public;
revoke all on function public.rpc_brand_contacts(uuid) from anon;
grant execute on function public.rpc_brand_contacts(uuid) to authenticated;

-- RLS helpers: authenticated only
revoke all on function public.current_membership() from public;
revoke all on function public.current_membership() from anon;
grant execute on function public.current_membership() to authenticated;

revoke all on function public.current_org_id() from public;
revoke all on function public.current_org_id() from anon;
grant execute on function public.current_org_id() to authenticated;

revoke all on function public.current_role() from public;
revoke all on function public.current_role() from anon;
grant execute on function public.current_role() to authenticated;

revoke all on function public.is_manager() from public;
revoke all on function public.is_manager() from anon;
grant execute on function public.is_manager() to authenticated;

revoke all on function public.is_internal() from public;
revoke all on function public.is_internal() from anon;
grant execute on function public.is_internal() to authenticated;

revoke all on function public.require_privileged_mfa() from public;
revoke all on function public.require_privileged_mfa() from anon;
grant execute on function public.require_privileged_mfa() to authenticated;

revoke all on function public.can_view_project(uuid) from public;
revoke all on function public.can_view_project(uuid) from anon;
grant execute on function public.can_view_project(uuid) to authenticated;

revoke all on function public.can_manage_brand(uuid) from public;
revoke all on function public.can_manage_brand(uuid) from anon;
grant execute on function public.can_manage_brand(uuid) to authenticated;

revoke all on function public.is_task_assignee(uuid) from public;
revoke all on function public.is_task_assignee(uuid) from anon;
grant execute on function public.is_task_assignee(uuid) to authenticated;

revoke all on function public.can_read_attachment(uuid) from public;
revoke all on function public.can_read_attachment(uuid) from anon;
grant execute on function public.can_read_attachment(uuid) to authenticated;

revoke all on function public.can_write_attachment(uuid) from public;
revoke all on function public.can_write_attachment(uuid) from anon;
grant execute on function public.can_write_attachment(uuid) to authenticated;

revoke all on function public.organization_id_shared(uuid) from public;
revoke all on function public.organization_id_shared(uuid) from anon;
grant execute on function public.organization_id_shared(uuid) to authenticated;

-- Trigger / enforce helpers: not PostgREST-callable
revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon;
revoke all on function public.handle_new_user() from authenticated;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.checklist_enforce_patch()',
    'public.projects_enforce_mutations()',
    'public.tasks_enforce_employee_patch()',
    'public.tasks_enforce_patch()'
  ]
  loop
    begin
      execute format('revoke all on function %s from public', fn);
      execute format('revoke all on function %s from anon', fn);
      execute format('revoke all on function %s from authenticated', fn);
    exception when undefined_function then
      null;
    end;
  end loop;
end $$;
