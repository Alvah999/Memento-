-- UP: project_receivable is an internal finance helper, not a public RPC
-- DOWN: grant execute to authenticated (not recommended)

-- Keep SECURITY DEFINER body for use inside rpc_post_ledger (owner privileges).
-- Do not expose receivable math to PostgREST callers.
revoke all on function public.project_receivable(uuid) from public;
revoke all on function public.project_receivable(uuid) from anon;
revoke all on function public.project_receivable(uuid) from authenticated;

-- Defense in depth: refuse non-manager/non-visible calls if somehow invoked.
create or replace function public.project_receivable(p_project_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  recv numeric(18,2);
begin
  if not (public.is_manager() and public.can_view_project(p_project_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  with active as (
    select e.id, e.kind, e.amount, e.reverses_id
    from public.ledger_entries e
    where e.project_id = p_project_id
  ),
  reversed as (
    select reverses_id as id from active where reverses_id is not null
  ),
  payments as (
    select coalesce(sum(a.amount), 0) as total
    from active a
    where a.kind = 'payment'
      and a.reverses_id is null
      and a.id not in (select id from reversed where id is not null)
  )
  select coalesce((select contract_amount from public.project_finances where project_id = p_project_id), 0)
       - coalesce((select total from payments), 0)
  into recv;
  return recv;
end;
$$;

revoke all on function public.project_receivable(uuid) from public;
revoke all on function public.project_receivable(uuid) from anon;
revoke all on function public.project_receivable(uuid) from authenticated;
