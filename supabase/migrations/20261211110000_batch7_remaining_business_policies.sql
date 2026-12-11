-- Batch 07: remaining approved business policies.
--
-- 1. Finance: general (non-project) expenses; CEO-only purchase approval; CEO/Super Admin
--    evidence read privacy; manager receipt verification; seven-day unsubmitted receipt expiry.
-- 2. Equipment: duplicate serial/registration prevention; external rentals hard-disabled.
-- 3. KPI: CEO/Super Admin-only team access; append-only audited corrections over frozen results.
--
-- Additive only. Existing rows and history are preserved: no snapshot is rewritten and no
-- existing purchase request is deleted. Policy changes apply prospectively.

-- ---------------------------------------------------------------------------------------------
-- 1. General expenses (organization-scoped ledger entries)
-- ---------------------------------------------------------------------------------------------

alter table public.ledger_entries add column organization_id uuid references public.organizations(id) on delete cascade;
alter table public.ledger_entries alter column project_id drop not null;
alter table public.ledger_entries add constraint ledger_entries_scope_check
  check ((project_id is null) <> (organization_id is null));

create unique index native_ledger_general_idempotency_once
  on public.ledger_entries (organization_id, idempotency_key)
  where project_id is null and idempotency_key is not null and idempotency_key <> '';

create index ledger_entries_general_lookup
  on public.ledger_entries (organization_id, happened_on desc)
  where project_id is null;

create function public.rpc_post_general_expense(
  p_amount numeric, p_happened_on date, p_category text default '', p_note text default '',
  p_idempotency_key text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
  category text := trim(coalesce(p_category, ''));
  note text := trim(coalesce(p_note, ''));
  entry public.ledger_entries;
begin
  perform public.require_privileged_mfa();
  if org is null or auth.uid() is null or not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000000000000 or round(p_amount, 2) <> p_amount
     or p_happened_on is null or length(category) > 80 or length(note) > 2000
     or (key is not null and length(key) > 200) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if key is not null then
    select * into entry from public.ledger_entries e
    where e.organization_id = org and e.project_id is null and e.idempotency_key = key;
    if found then
      if entry.kind <> 'expense' or entry.amount <> p_amount or entry.happened_on <> p_happened_on
         or entry.category <> category or entry.note <> note or entry.created_by_id <> auth.uid() then
        raise exception 'edit_conflict' using errcode = '40001';
      end if;
      return entry.id;
    end if;
  end if;
  insert into public.ledger_entries
    (organization_id, kind, amount, happened_on, category, note, idempotency_key, created_by_id)
    values (org, 'expense', p_amount, p_happened_on, category, note, key, auth.uid())
    returning * into entry;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (org, auth.uid(), 'finance.general_expense', 'ledger_entry', entry.id, '');
  return entry.id;
end;
$$;
revoke all on function public.rpc_post_general_expense(numeric, date, text, text, text) from public, anon;
grant execute on function public.rpc_post_general_expense(numeric, date, text, text, text) to authenticated;

create function public.rpc_general_expenses(p_months integer default 12)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  span integer := least(greatest(coalesce(p_months, 12), 1), 60);
begin
  perform public.require_privileged_mfa();
  if org is null or auth.uid() is null or not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'amount', e.amount, 'happened_on', e.happened_on, 'category', e.category,
      'note', e.note, 'created_at', e.created_at,
      'created_by', trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))
    ) order by e.happened_on desc, e.created_at desc)
    from public.ledger_entries e left join public.profiles p on p.id = e.created_by_id
    where e.organization_id = org and e.project_id is null and e.kind = 'expense'
      and e.happened_on >= (date_trunc('month', today) - make_interval(months => span - 1))::date
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.rpc_general_expenses(integer) from public, anon;
grant execute on function public.rpc_general_expenses(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Purchasing: CEO-only approval, receipt privacy, seven-day expiry
-- ---------------------------------------------------------------------------------------------

alter table public.purchase_requests
  add column recorded_at timestamptz,
  add column receipt_expires_at timestamptz,
  add column receipt_expired_at timestamptz;

create index purchase_requests_receipt_expiry
  on public.purchase_requests (receipt_expires_at)
  where status = 'awaiting_receipt';

-- External rentals were approved as disabled. Keep the stored requests, force every policy flag
-- off, and reject re-enabling through configuration.
update public.workspace_purchasing_policy set allow_external_rentals = false where allow_external_rentals;

create or replace function public.rpc_configure_purchasing(p_limit numeric, p_external boolean, p_classifications jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare org uuid := public.current_org_id();
begin
  if org is null or public.current_role() is distinct from 'super_admin' then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.require_privileged_mfa();
  if p_external is null or p_external then raise exception 'external_rentals_disabled' using errcode = '22023'; end if;
  if jsonb_typeof(p_classifications) is distinct from 'object'
     or (p_limit is not null and (p_limit <= 0 or round(p_limit, 2) <> p_limit)) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(p_classifications) c where length(trim(c.key)) not between 1 and 80
      or c.value not in ('"durable"'::jsonb, '"consumable"'::jsonb)) then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.workspace_purchasing_policy values (org, p_limit, false, p_classifications)
  on conflict (organization_id) do update set purchase_limit = excluded.purchase_limit,
    allow_external_rentals = false, classifications = excluded.classifications;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
  values (org, auth.uid(), 'purchasing.configure', 'organization', org, '');
end;
$$;

-- Evidence is readable by the CEO and Super Admin at AAL2, and by the manager who recorded the
-- upload so they can verify it. A manager may write only their own receipt, while the request is
-- still awaiting its upload.
create or replace function public.workspace_receipt_access(p_path text, p_write boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.purchase_requests r
    where r.receipt_path = p_path
      and r.organization_id = public.current_org_id()
      and (select auth.jwt()->>'aal') = 'aal2'
      and (
        (not p_write and (public.current_role() in ('ceo', 'super_admin')
          or (r.recorded_by = auth.uid() and public.workspace_finance_scope(r.project_id))))
        or (p_write and r.status = 'awaiting_receipt' and r.recorded_by = auth.uid()
          and public.workspace_finance_scope(r.project_id))
      )
  );
$$;
revoke all on function public.workspace_receipt_access(text, boolean) from public, anon;
grant execute on function public.workspace_receipt_access(text, boolean) to authenticated;

create or replace function public.rpc_purchase_workspace(p_brand_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  policy public.workspace_purchasing_policy;
  actor_role text := public.current_role();
  actor_aal text := (select auth.jwt()->>'aal');
begin
  if org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_purchasing_policy where organization_id = org;
  return jsonb_build_object(
    'external_enabled', false,
    'classifications', case when public.is_manager() then coalesce(policy.classifications, '{}'::jsonb) else '{}'::jsonb end,
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'project_id',r.project_id,'brand_id',r.brand_id,'item',r.item,'estimate',r.estimate,
        'reason',r.reason,'status',r.status,'version',r.version,'created_at',r.created_at,
        'actual',case when public.workspace_finance_scope(r.project_id) then r.actual end,
        'receipt_path',case when
            (actor_role in ('ceo', 'super_admin') and actor_aal = 'aal2')
            or (r.recorded_by = auth.uid() and public.workspace_finance_scope(r.project_id))
          then r.receipt_path end,
        'can_view_receipt', (actor_role in ('ceo', 'super_admin') and actor_aal = 'aal2')
          or (r.recorded_by = auth.uid() and public.workspace_finance_scope(r.project_id)),
        'can_upload',r.status = 'awaiting_receipt' and r.recorded_by = auth.uid() and public.workspace_finance_scope(r.project_id)
          and (r.receipt_expires_at is null or r.receipt_expires_at > now()),
        'can_forward',false,
        'can_decide',r.status in ('submitted', 'forwarded') and actor_role = 'ceo',
        'can_record',r.status = 'approved' and actor_role = 'manager' and public.can_manage_brand(r.brand_id),
        'can_verify',r.status = 'recorded' and public.workspace_finance_scope(r.project_id),
        'can_post',r.status = 'verified' and public.workspace_finance_scope(r.project_id)
      ) order by r.created_at desc)
      from public.purchase_requests r where r.organization_id = org and (p_brand_id is null or r.brand_id = p_brand_id)
        and public.can_view_project(r.project_id)
        and (r.requester_id = auth.uid() or public.can_manage_brand(r.brand_id))
    ), '[]'::jsonb),
    'rentals', '[]'::jsonb
  );
end;
$$;

create or replace function public.rpc_purchase_transition(
  p_id uuid, p_version bigint, p_action text, p_actual numeric default null,
  p_date date default null, p_classification text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  row public.purchase_requests;
  role_name text := public.current_role();
  policy public.workspace_purchasing_policy;
  entry public.ledger_entries;
begin
  perform public.require_privileged_mfa();
  select * into row from public.purchase_requests where id = p_id and organization_id = public.current_org_id() for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.workspace_operational_project(row.project_id);
  if p_action = 'post' and row.status = 'posted' and public.workspace_finance_scope(row.project_id) then
    return jsonb_build_object('status',row.status,'ledger_id',row.ledger_id);
  end if;
  if row.version is distinct from p_version then raise exception 'edit_conflict' using errcode = '40001'; end if;
  select * into policy from public.workspace_purchasing_policy where organization_id = row.organization_id;
  -- The approved policy is a direct CEO decision: managers no longer forward a request.
  if p_action in ('approve','return') and row.status in ('submitted', 'forwarded') and role_name = 'ceo' then
    if p_action = 'approve' and policy.purchase_limit is not null and row.estimate > policy.purchase_limit then
      raise exception 'purchase_limit' using errcode = '22023';
    end if;
    row.status := case when p_action = 'approve' then 'approved' else 'returned' end;
  elsif p_action = 'record' and row.status = 'approved' and role_name = 'manager' and public.can_manage_brand(row.brand_id)
    and public.workspace_finance_scope(row.project_id) then
    if p_actual is null or p_actual <= 0 or round(p_actual,2) <> p_actual or p_date is null
       or (p_classification is not null and not coalesce(policy.classifications ? p_classification, false))
       or (policy.purchase_limit is not null and p_actual > policy.purchase_limit) then
      raise exception 'validation' using errcode = '22023';
    end if;
    row.actual := p_actual;
    row.purchased_on := p_date;
    row.classification := p_classification;
    row.durable := coalesce(policy.classifications->>p_classification = 'durable', false);
    row.receipt_path := row.organization_id::text || '/' || row.id::text || '/receipt';
    row.recorded_by := auth.uid();
    row.recorded_at := now();
    row.receipt_expires_at := now() + interval '7 days';
    row.receipt_expired_at := null;
    row.status := 'awaiting_receipt';
  elsif p_action = 'finalize' and row.status = 'awaiting_receipt'
    and public.workspace_receipt_access(row.receipt_path, true) then
    if row.receipt_expires_at is not null and row.receipt_expires_at <= now() then
      raise exception 'receipt_expired' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'finance-evidence' and name = row.receipt_path) then
      raise exception 'receipt_missing' using errcode = '22023';
    end if;
    row.receipt_expires_at := null;
    row.status := 'recorded';
  elsif p_action = 'verify' and row.status = 'recorded' and public.workspace_finance_scope(row.project_id) then
    if not exists (select 1 from storage.objects where bucket_id = 'finance-evidence' and name = row.receipt_path) then
      raise exception 'receipt_missing' using errcode = '22023';
    end if;
    row.verified_by := auth.uid();
    row.status := 'verified';
  elsif p_action = 'post' and row.status = 'verified' and public.workspace_finance_scope(row.project_id) then
    perform pg_catalog.set_config('app.purchase_post', '1', true);
    entry := public.rpc_post_ledger(row.project_id, 'expense', row.actual, row.purchased_on, 'purchase', row.item, 'purchase:' || row.id::text);
    perform pg_catalog.set_config('app.purchase_post', '', true);
    if row.durable then
      insert into public.equipment_assets (id, organization_id, brand_id, name, created_by)
        values (row.id, row.organization_id, row.brand_id, row.item, auth.uid());
    end if;
    row.ledger_id := entry.id;
    row.status := 'posted';
  else
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.purchase_requests r set
    status = row.status, version = r.version + 1, actual = row.actual, purchased_on = row.purchased_on,
    receipt_path = row.receipt_path, recorded_by = row.recorded_by, classification = row.classification,
    durable = row.durable, verified_by = row.verified_by, ledger_id = row.ledger_id,
    recorded_at = row.recorded_at, receipt_expires_at = row.receipt_expires_at,
    receipt_expired_at = row.receipt_expired_at
  where r.id = row.id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (row.organization_id, auth.uid(), 'purchase.' || p_action, 'purchase_request', row.id, '');
  return jsonb_build_object('status',row.status,'receipt_path',row.receipt_path,'ledger_id',row.ledger_id);
end;
$$;

-- Expiry deletes the unsubmitted evidence and returns the request to 'approved' without deleting
-- the request or its history. Actor is null because the cleanup is a system action.
create function public.rpc_expire_abandoned_receipts()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  row public.purchase_requests;
  expired integer := 0;
begin
  for row in
    select * from public.purchase_requests
    where status = 'awaiting_receipt' and receipt_expires_at is not null and receipt_expires_at <= now()
    for update skip locked
  loop
    if row.receipt_path is not null then
      -- Storage's protect_delete trigger requires this transaction-local opt-in for direct deletes.
      perform set_config('storage.allow_delete_query', 'true', true);
      delete from storage.objects where bucket_id = 'finance-evidence' and name = row.receipt_path;
      perform set_config('storage.allow_delete_query', 'false', true);
    end if;
    update public.purchase_requests p set
      status = 'approved', version = p.version + 1, actual = null, purchased_on = null,
      classification = null, durable = false, receipt_path = null, recorded_by = null,
      recorded_at = null, receipt_expires_at = null, receipt_expired_at = now()
    where p.id = row.id;
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
      values (row.organization_id, null, 'purchase.receipt_expired', 'purchase_request', row.id, 'seven_day_expiry');
    expired := expired + 1;
  end loop;
  return expired;
end;
$$;
revoke all on function public.rpc_expire_abandoned_receipts() from public, anon, authenticated;

create or replace function public.rpc_record_external_rental(
  p_id uuid, p_project_id uuid, p_vendor text, p_start timestamptz, p_end timestamptz, p_total numeric
)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  raise exception 'external_rentals_disabled' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Equipment: duplicate prevention
-- ---------------------------------------------------------------------------------------------

create index equipment_assets_serial_lookup
  on public.equipment_assets (organization_id, lower(trim(serial_number)))
  where serial_number is not null and not archived;
create index equipment_assets_registration_lookup
  on public.equipment_assets (organization_id, lower(trim(registration_number)))
  where registration_number is not null and not archived;

-- A trigger is used instead of a unique index so an environment that already contains duplicate
-- legacy rows still migrates; new duplicate writes are rejected prospectively.
create function public.guard_equipment_asset_duplicates()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.archived then return new; end if;
  if nullif(trim(coalesce(new.serial_number, '')), '') is not null and exists (
    select 1 from public.equipment_assets e
    where e.organization_id = new.organization_id and e.id <> new.id and not e.archived
      and lower(trim(e.serial_number)) = lower(trim(new.serial_number))
  ) then
    raise exception 'duplicate_serial_number' using errcode = '23505';
  end if;
  if nullif(trim(coalesce(new.registration_number, '')), '') is not null and exists (
    select 1 from public.equipment_assets e
    where e.organization_id = new.organization_id and e.id <> new.id and not e.archived
      and lower(trim(e.registration_number)) = lower(trim(new.registration_number))
  ) then
    raise exception 'duplicate_registration_number' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_equipment_asset_duplicates() from public, anon, authenticated;
create trigger guard_equipment_asset_duplicates
  before insert or update of serial_number, registration_number, archived on public.equipment_assets
  for each row execute function public.guard_equipment_asset_duplicates();

-- ---------------------------------------------------------------------------------------------
-- 4. KPI: role-bound team access and audited corrections over frozen results
-- ---------------------------------------------------------------------------------------------

create table public.kpi_snapshot_corrections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id),
  policy_id uuid not null references public.attendance_policies(id),
  month date not null,
  as_of date not null,
  previous_task jsonb not null,
  previous_attendance jsonb not null,
  task jsonb not null,
  attendance jsonb not null,
  reason text not null check (length(trim(reason)) between 1 and 2000),
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);
create index kpi_snapshot_corrections_lookup
  on public.kpi_snapshot_corrections (organization_id, user_id, policy_id, month, as_of, created_at desc, id desc);
alter table public.kpi_snapshot_corrections enable row level security;
revoke all on public.kpi_snapshot_corrections from public, anon, authenticated;

create function public.kpi_effective_scores(
  p_org uuid, p_user uuid, p_policy uuid, p_month date, p_as_of date,
  p_task jsonb, p_attendance jsonb
)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('task', c.task, 'attendance', c.attendance)
     from public.kpi_snapshot_corrections c
     where (c.organization_id, c.user_id, c.policy_id, c.month, c.as_of)
       = (p_org, p_user, p_policy, p_month, p_as_of)
     order by c.created_at desc, c.id desc limit 1),
    jsonb_build_object('task', p_task, 'attendance', p_attendance));
$$;
revoke all on function public.kpi_effective_scores(uuid, uuid, uuid, date, date, jsonb, jsonb)
  from public, anon, authenticated;

create or replace function public.rpc_kpi_workspace(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  score_month date := date_trunc('month', coalesce(p_month, today))::date;
  effective_day date := least(today, (score_month + interval '1 month' - interval '1 day')::date);
  policy public.attendance_policies;
  snapshot public.kpi_monthly_snapshots;
  effective jsonb;
  can_read_team boolean := public.current_role() in ('ceo', 'super_admin');
begin
  if org is null or actor is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_attendance_policy(org, effective_day);
  if score_month > today or policy.id is null or policy.kpi_rules is null or not actor = any(policy.tracked_users) then
    return jsonb_build_object('active', false, 'month', score_month, 'can_read_team', can_read_team);
  end if;
  snapshot := public.workspace_kpi_snapshot(org, actor, policy.id, score_month, effective_day, today,
    policy.kpi_rules, public.kpi_task_input(org, score_month, effective_day), true);
  effective := public.kpi_effective_scores(org, actor, policy.id, score_month, effective_day,
    snapshot.task_score, snapshot.attendance_score);
  return jsonb_build_object('active', true, 'month', score_month, 'task', effective->'task',
    'attendance', effective->'attendance', 'days', snapshot.day_detail, 'can_read_team', can_read_team);
end;
$$;
revoke all on function public.rpc_kpi_workspace(date) from public, anon;
grant execute on function public.rpc_kpi_workspace(date) to authenticated;

create or replace function public.rpc_kpi_team(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  score_month date := date_trunc('month', coalesce(p_month, today))::date;
  effective_day date := least(today, (score_month + interval '1 month' - interval '1 day')::date);
  policy public.attendance_policies;
  tasks jsonb;
  member record;
  snapshot public.kpi_monthly_snapshots;
  effective jsonb;
  result jsonb := '[]'::jsonb;
begin
  perform public.require_privileged_mfa();
  if auth.uid() is null or org is null or not public.is_internal()
     or public.current_role() not in ('ceo', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into policy from public.workspace_attendance_policy(org, effective_day);
  if score_month > today or policy.id is null or policy.kpi_rules is null then
    return jsonb_build_object('active', false, 'month', score_month, 'members', result);
  end if;
  tasks := public.kpi_task_input(org, score_month, effective_day);
  for member in
    select m.user_id, trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) as name
    from public.memberships m join public.profiles p on p.id = m.user_id
    where m.organization_id = org and m.status = 'active' and m.role in ('ceo', 'manager', 'employee')
      and m.user_id = any(policy.tracked_users)
    order by p.first_name, p.last_name, m.user_id
  loop
    snapshot := public.workspace_kpi_snapshot(org, member.user_id, policy.id, score_month, effective_day,
      today, policy.kpi_rules, tasks, false);
    effective := public.kpi_effective_scores(org, member.user_id, policy.id, score_month, effective_day,
      snapshot.task_score, snapshot.attendance_score);
    result := result || jsonb_build_array(jsonb_build_object('user_id', member.user_id, 'name', member.name,
      'task', effective->'task', 'attendance', effective->'attendance'));
  end loop;
  return jsonb_build_object('active', true, 'month', score_month, 'members', result);
end;
$$;
revoke all on function public.rpc_kpi_team(date) from public, anon;
grant execute on function public.rpc_kpi_team(date) to authenticated;

create or replace function public.rpc_kpi_history(p_months integer default 12)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  span integer := least(greatest(coalesce(p_months,12),1),60);
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('month',s.month,'as_of',s.as_of,
      'task',coalesce(c.task, s.task_score),'attendance',coalesce(c.attendance, s.attendance_score)) order by s.month desc)
    from (select distinct on (month) * from public.kpi_monthly_snapshots
      where organization_id = org and user_id = actor
        and month >= (date_trunc('month',today) - make_interval(months => span - 1))::date
      order by month desc, as_of desc) s
    left join lateral (
      select k.task, k.attendance from public.kpi_snapshot_corrections k
      where (k.organization_id, k.user_id, k.policy_id, k.month, k.as_of)
        = (s.organization_id, s.user_id, s.policy_id, s.month, s.as_of)
      order by k.created_at desc, k.id desc limit 1
    ) c on true),'[]'::jsonb);
end;
$$;
revoke all on function public.rpc_kpi_history(integer) from public, anon;
grant execute on function public.rpc_kpi_history(integer) to authenticated;

create function public.rpc_kpi_correct(
  p_user_id uuid, p_month date, p_task jsonb, p_attendance jsonb, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  snapshot public.kpi_monthly_snapshots;
  previous public.kpi_snapshot_corrections;
  correction public.kpi_snapshot_corrections;
  previous_task jsonb;
  previous_attendance jsonb;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or public.current_role() not in ('ceo', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user_id is null or p_month is null or p_month <> date_trunc('month', p_month)::date
     or p_month >= date_trunc('month', today)::date
     or jsonb_typeof(p_task) is distinct from 'object' or jsonb_typeof(p_attendance) is distinct from 'object'
     or jsonb_typeof(p_task->'score') is distinct from 'number'
     or jsonb_typeof(p_attendance->'score') is distinct from 'number'
     or length(trim(coalesce(p_reason, ''))) not between 1 and 2000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m
      where m.organization_id = org and m.user_id = p_user_id and m.status = 'active') then
    raise exception 'snapshot_missing' using errcode = '22023';
  end if;
  select * into snapshot from public.kpi_monthly_snapshots s
  where s.organization_id = org and s.user_id = p_user_id and s.month = p_month
  order by s.as_of desc limit 1
  for update;
  if not found then raise exception 'snapshot_missing' using errcode = '22023'; end if;
  select * into previous from public.kpi_snapshot_corrections c
  where (c.organization_id, c.user_id, c.policy_id, c.month, c.as_of)
    = (snapshot.organization_id, snapshot.user_id, snapshot.policy_id, snapshot.month, snapshot.as_of)
  order by c.created_at desc, c.id desc limit 1;
  if found then
    previous_task := previous.task;
    previous_attendance := previous.attendance;
  else
    previous_task := snapshot.task_score;
    previous_attendance := snapshot.attendance_score;
  end if;
  insert into public.kpi_snapshot_corrections
    (organization_id, user_id, policy_id, month, as_of, previous_task, previous_attendance,
     task, attendance, reason, actor_id)
    values (org, snapshot.user_id, snapshot.policy_id, snapshot.month, snapshot.as_of,
      previous_task, previous_attendance, p_task, p_attendance, trim(p_reason), actor)
    returning * into correction;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (org, actor, 'kpi.correct', 'kpi_snapshot', correction.id, trim(p_reason));
  return jsonb_build_object('id', correction.id, 'user_id', snapshot.user_id, 'month', snapshot.month,
    'as_of', snapshot.as_of, 'task', correction.task, 'attendance', correction.attendance);
end;
$$;
revoke all on function public.rpc_kpi_correct(uuid, date, jsonb, jsonb, text) from public, anon;
grant execute on function public.rpc_kpi_correct(uuid, date, jsonb, jsonb, text) to authenticated;

create function public.rpc_kpi_corrections(p_months integer default 12)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  span integer := least(greatest(coalesce(p_months,12),1),60);
begin
  perform public.require_privileged_mfa();
  if auth.uid() is null or org is null or public.current_role() not in ('ceo', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'user_id', c.user_id,
      'name', trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
      'month', c.month, 'as_of', c.as_of,
      'previous_task', c.previous_task, 'previous_attendance', c.previous_attendance,
      'task', c.task, 'attendance', c.attendance, 'reason', c.reason, 'created_at', c.created_at
    ) order by c.created_at desc, c.id desc)
    from public.kpi_snapshot_corrections c left join public.profiles p on p.id = c.user_id
    where c.organization_id = org
      and c.month >= (date_trunc('month', today) - make_interval(months => span - 1))::date
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.rpc_kpi_corrections(integer) from public, anon;
grant execute on function public.rpc_kpi_corrections(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Schedule the receipt cleanup hourly where pg_cron is available
-- ---------------------------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and not exists (select 1 from cron.job where jobname = 'mementos-purchase-receipt-expiry') then
    perform cron.schedule('mementos-purchase-receipt-expiry', '0 * * * *',
      'select public.rpc_expire_abandoned_receipts();');
  end if;
end;
$$;
