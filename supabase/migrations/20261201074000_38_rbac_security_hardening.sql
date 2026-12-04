-- UP: Close RBAC write-gate regressions from migration 37
-- - Drop free-form projects_update (CEO approve must not rewrite schedule)
-- - Restore rpc_post_ledger manager+MFA+overpay guards (report.write is not finance write)
-- - Align rpc_me.permissions.finance with manager roles only
-- DOWN: re-apply migration 37 fragments (not recommended)

-- ---------------------------------------------------------------------------
-- Projects: no free-form PostgREST UPDATE (lifecycle via RPCs / Django actions)
-- ---------------------------------------------------------------------------
drop policy if exists projects_update on public.projects;

-- ---------------------------------------------------------------------------
-- Finance RPC: restore privileged manager path (not employee report.write)
-- ---------------------------------------------------------------------------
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
language plpgsql
security definer
set search_path = public
as $$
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

revoke all on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) from public, anon;
grant execute on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- rpc_me: finance stays manager-tier; report.write does not unlock ledger UI
-- ---------------------------------------------------------------------------
create or replace function public.rpc_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m record;
  p public.profiles%rowtype;
  matrix jsonb := '{}'::jsonb;
  perm text;
begin
  select * into m from public.current_membership();
  if m.user_id is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select * into p from public.profiles where id = auth.uid();

  perform public.ensure_role_permissions(m.organization_id);

  foreach perm in array public.rbac_permission_catalog() loop
    matrix := matrix || jsonb_build_object(perm, public.has_permission(perm));
  end loop;

  return jsonb_build_object(
    'id', p.id,
    'email', p.email,
    'first_name', p.first_name,
    'last_name', p.last_name,
    'name', trim(both from concat(p.first_name, ' ', p.last_name)),
    'phone', p.phone,
    'role', m.role,
    'organization', (select jsonb_build_object(
      'id', o.id, 'name', o.name, 'currency', o.currency, 'timezone', o.timezone
    ) from public.organizations o where o.id = m.organization_id),
    'permissions', jsonb_build_object(
      'finance', m.role in ('super_admin', 'ceo', 'manager'),
      'approve', public.has_permission('project.approve') or public.has_permission('report.approve'),
      'manage', public.has_permission('project.create')
        or public.has_permission('project.schedule.update')
        or public.has_permission('task.assign')
        or public.has_permission('project.recurrence.manage'),
      'org_settings', m.role in ('super_admin', 'ceo'),
      'audit', m.role = 'super_admin',
      'client', m.role = 'client',
      'matrix', matrix
    )
  );
end;
$$;

revoke all on function public.rpc_me() from public, anon;
grant execute on function public.rpc_me() to authenticated;
