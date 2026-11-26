-- UP: transactional RPC stubs (expand in later phases)
-- DOWN: drop functions

create or replace function public.rpc_me()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  m record;
  p public.profiles%rowtype;
begin
  select * into m from public.current_membership();
  if m.user_id is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select * into p from public.profiles where id = auth.uid();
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
      'approve', m.role in ('super_admin', 'ceo', 'manager'),
      'manage', m.role in ('super_admin', 'ceo', 'manager'),
      'org_settings', m.role in ('super_admin', 'ceo'),
      'audit', m.role = 'super_admin',
      'client', m.role = 'client'
    )
  );
end;
$$;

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
begin
  perform public.require_privileged_mfa();
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.organization_id = public.current_org_id()
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_idempotency_key is not null and p_idempotency_key <> '' then
    select * into row from public.ledger_entries
    where project_id = p_project_id and idempotency_key = p_idempotency_key;
    if found then
      return row;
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

grant execute on function public.rpc_me() to authenticated;
grant execute on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) to authenticated;
