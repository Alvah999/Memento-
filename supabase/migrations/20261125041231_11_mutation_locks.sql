-- UP: lock free-form mutations to Django action/RPC parity
-- DOWN: restore prior policies (not recommended)

-- ---------------------------------------------------------------------------
-- Projects: no free-form UPDATE (start/complete/archive via future RPCs)
-- ---------------------------------------------------------------------------

drop policy if exists projects_update on public.projects;

create or replace function public.projects_enforce_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Defense in depth if an UPDATE policy is re-added later.
  if new.brand_id is distinct from old.brand_id
     or new.organization_id is distinct from old.organization_id
     or new.status is distinct from old.status
     or new.completed_at is distinct from old.completed_at
     or new.archived is distinct from old.archived
     or new.primary_manager_id is distinct from old.primary_manager_id
     or new.created_by_id is distinct from old.created_by_id
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Brands: no free-form UPDATE (Django BrandDetailView is GET-only)
-- ---------------------------------------------------------------------------

drop policy if exists brands_update on public.brands;

revoke update on table public.brands from authenticated;
grant update (
  name, description, status, color, primary_manager_id, updated_at
) on table public.brands to authenticated;
-- No UPDATE policy => PostgREST still cannot mutate even with column grants.
-- Column grant kept for future executive RPC SECURITY INVOKER paths.

-- ---------------------------------------------------------------------------
-- Tasks: no DELETE (Django has no task-delete endpoint)
-- ---------------------------------------------------------------------------

drop policy if exists tasks_delete on public.tasks;

-- ---------------------------------------------------------------------------
-- Checklist: managers create/delete; assignees may toggle is_done only
-- ---------------------------------------------------------------------------

drop policy if exists checklist_write on public.checklist_items;
drop policy if exists checklist_select on public.checklist_items;
drop policy if exists checklist_insert on public.checklist_items;
drop policy if exists checklist_update on public.checklist_items;
drop policy if exists checklist_delete on public.checklist_items;

create policy checklist_select on public.checklist_items for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)));

create policy checklist_insert on public.checklist_items for insert to authenticated
  with check (
    exists (
      select 1 from public.tasks t
      where t.id = task_id
        and public.can_view_project(t.project_id)
        and public.is_manager()
    )
  );

create policy checklist_update on public.checklist_items for update to authenticated
  using (
    exists (
      select 1 from public.tasks t
      where t.id = task_id
        and public.can_view_project(t.project_id)
        and (public.is_manager() or public.is_task_assignee(t.id))
    )
  )
  with check (
    exists (
      select 1 from public.tasks t
      where t.id = task_id
        and public.can_view_project(t.project_id)
        and (public.is_manager() or public.is_task_assignee(t.id))
    )
  );

create policy checklist_delete on public.checklist_items for delete to authenticated
  using (
    exists (
      select 1 from public.tasks t
      where t.id = task_id
        and public.can_view_project(t.project_id)
        and public.is_manager()
    )
  );

create or replace function public.checklist_enforce_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_manager() then
    if new.title is distinct from old.title
       or new.required is distinct from old.required
       or new.task_id is distinct from old.task_id
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists checklist_enforce_patch on public.checklist_items;
create trigger checklist_enforce_patch
  before update on public.checklist_items
  for each row execute function public.checklist_enforce_patch();

-- ---------------------------------------------------------------------------
-- Approvals: manager-only (Django ApprovalListView)
-- ---------------------------------------------------------------------------

drop policy if exists approvals_select on public.approvals;
create policy approvals_select on public.approvals for select to authenticated
  using (
    public.is_manager()
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and public.can_view_project(t.project_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Finance RPC: payment/expense only, no archived, no overpay
-- ---------------------------------------------------------------------------

create or replace function public.project_receivable(p_project_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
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
       - coalesce((select total from payments), 0);
$$;

revoke all on function public.project_receivable(uuid) from public;
grant execute on function public.project_receivable(uuid) to authenticated;

create or replace function public.rpc_post_ledger(
  p_project_id uuid,
  p_kind public.ledger_kind,
  p_amount numeric,
  p_happened_on date,
  p_category text default '',
  p_note text default '',
  p_idempotency_key text default null
)
returns public.ledger_entries
language plpgsql security definer set search_path = public as $$
declare
  row public.ledger_entries;
  recv numeric(18,2);
begin
  perform public.require_privileged_mfa();
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind not in ('payment', 'expense') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if not public.can_view_project(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.projects p where p.id = p_project_id and p.archived) then
    raise exception 'archived' using errcode = 'P0001';
  end if;

  -- Serialize finance posts per project (Django select_for_update).
  perform 1 from public.projects where id = p_project_id for update;
  insert into public.project_finances (project_id) values (p_project_id)
  on conflict (project_id) do nothing;
  perform 1 from public.project_finances where project_id = p_project_id for update;

  if p_idempotency_key is not null and p_idempotency_key <> '' then
    select * into row from public.ledger_entries
    where project_id = p_project_id and idempotency_key = p_idempotency_key;
    if found then
      return row;
    end if;
  end if;

  if p_kind = 'payment' then
    recv := public.project_receivable(p_project_id);
    if round(p_amount, 2) > recv then
      raise exception 'overpay' using errcode = 'P0001';
    end if;
  end if;

  insert into public.ledger_entries (
    project_id, kind, amount, happened_on, category, note, idempotency_key, created_by_id
  ) values (
    p_project_id, p_kind, round(p_amount, 2), p_happened_on, coalesce(p_category, ''),
    coalesce(p_note, ''), nullif(p_idempotency_key, ''), auth.uid()
  )
  returning * into row;
  return row;
end;
$$;

revoke all on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) from public;
grant execute on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) to authenticated;
