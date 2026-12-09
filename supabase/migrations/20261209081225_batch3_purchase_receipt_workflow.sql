create table public.workspace_purchasing_policy (
  organization_id uuid primary key references public.organizations(id),
  purchase_limit numeric(18,2) check (purchase_limit > 0),
  allow_external_rentals boolean not null default false,
  classifications jsonb not null default '{}'::jsonb
);

create table public.purchase_requests (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  project_id uuid not null references public.projects(id),
  brand_id uuid not null references public.brands(id),
  requester_id uuid not null references public.profiles(id),
  item text not null,
  estimate numeric(18,2) not null check (estimate > 0),
  reason text not null,
  status text not null default 'submitted' check (status in ('submitted','forwarded','returned','approved','awaiting_receipt','recorded','verified','posted')),
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  actual numeric(18,2) check (actual > 0),
  purchased_on date,
  receipt_path text unique,
  recorded_by uuid references public.profiles(id),
  classification text,
  durable boolean not null default false,
  verified_by uuid references public.profiles(id),
  ledger_id uuid unique references public.ledger_entries(id)
);

create table public.equipment_external_rentals (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  project_id uuid not null references public.projects(id),
  brand_id uuid not null references public.brands(id),
  actor_id uuid not null references public.profiles(id),
  vendor text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  total numeric(18,2) not null check (total > 0),
  check (starts_at < ends_at)
);

alter table public.workspace_purchasing_policy enable row level security;
alter table public.purchase_requests enable row level security;
alter table public.equipment_external_rentals enable row level security;
revoke all on public.workspace_purchasing_policy, public.purchase_requests, public.equipment_external_rentals
  from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finance-evidence', 'finance-evidence', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp']);

create function public.rpc_configure_purchasing(p_limit numeric, p_external boolean, p_classifications jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare org uuid := public.current_org_id();
begin
  if org is null or public.current_role() is distinct from 'super_admin' then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.require_privileged_mfa();
  if p_external is null or jsonb_typeof(p_classifications) is distinct from 'object'
     or (p_limit is not null and (p_limit <= 0 or round(p_limit,2) <> p_limit)) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(p_classifications) c where length(trim(c.key)) not between 1 and 80
      or c.value not in ('"durable"'::jsonb,'"consumable"'::jsonb)) then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.workspace_purchasing_policy values (org, p_limit, p_external, p_classifications)
  on conflict (organization_id) do update set purchase_limit = excluded.purchase_limit,
    allow_external_rentals = excluded.allow_external_rentals, classifications = excluded.classifications;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
  values (org, auth.uid(), 'purchasing.configure', 'organization', org, '');
end;
$$;

-- Match the existing finance role and project scope, including AAL2 for financial evidence.
create function public.workspace_finance_scope(p_project_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(public.is_manager() and public.can_view_project(p_project_id)
    and (select auth.jwt()->>'aal') = 'aal2', false);
$$;
revoke all on function public.workspace_finance_scope(uuid) from public, anon, authenticated;

create function public.workspace_receipt_access(p_path text, p_write boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.purchase_requests r where r.receipt_path = p_path
      and r.organization_id = public.current_org_id()
      and public.workspace_finance_scope(r.project_id)
      and (not p_write or (r.status = 'awaiting_receipt' and r.recorded_by = auth.uid()))
  );
$$;
revoke all on function public.workspace_receipt_access(text, boolean) from public, anon;
grant execute on function public.workspace_receipt_access(text, boolean) to authenticated;

create policy finance_evidence_read on storage.objects for select to authenticated
using (bucket_id = 'finance-evidence' and public.workspace_receipt_access(name, false));
create policy finance_evidence_insert on storage.objects for insert to authenticated
with check (bucket_id = 'finance-evidence' and public.workspace_receipt_access(name, true));

create function public.rpc_purchase_workspace(p_brand_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  policy public.workspace_purchasing_policy;
begin
  if org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_purchasing_policy where organization_id = org;
  return jsonb_build_object(
    'external_enabled', coalesce(policy.allow_external_rentals, false) and public.is_manager(),
    'classifications', case when public.is_manager() then coalesce(policy.classifications, '{}'::jsonb) else '{}'::jsonb end,
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'project_id',r.project_id,'brand_id',r.brand_id,'item',r.item,'estimate',r.estimate,
        'reason',r.reason,'status',r.status,'version',r.version,'created_at',r.created_at,
        'actual',case when public.workspace_finance_scope(r.project_id) then r.actual end,
        'receipt_path',case when public.workspace_finance_scope(r.project_id) then r.receipt_path end,
        'can_upload',r.status = 'awaiting_receipt' and r.recorded_by = auth.uid() and public.workspace_finance_scope(r.project_id),
        'can_forward',r.status = 'submitted' and public.current_role() = 'manager' and public.can_manage_brand(r.brand_id),
        'can_decide',r.status = 'forwarded' and public.current_role() = 'ceo',
        'can_record',r.status = 'approved' and public.current_role() = 'manager' and public.can_manage_brand(r.brand_id),
        'can_verify',r.status = 'recorded' and public.workspace_finance_scope(r.project_id),
        'can_post',r.status = 'verified' and public.workspace_finance_scope(r.project_id)
      ) order by r.created_at desc)
      from public.purchase_requests r where r.organization_id = org and (p_brand_id is null or r.brand_id = p_brand_id)
        and public.can_view_project(r.project_id)
        and (r.requester_id = auth.uid() or public.can_manage_brand(r.brand_id))
    ), '[]'::jsonb),
    'rentals', coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'vendor',r.vendor,'starts_at',r.starts_at,'ends_at',r.ends_at,
        'total',r.total,'project_id',r.project_id) order by r.starts_at desc)
      from public.equipment_external_rentals r where r.organization_id = org
        and (p_brand_id is null or r.brand_id = p_brand_id) and public.workspace_finance_scope(r.project_id)
    ), '[]'::jsonb)
  );
end;
$$;

create function public.rpc_submit_purchase(p_id uuid, p_project_id uuid, p_item text, p_estimate numeric, p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects := public.workspace_operational_project(p_project_id);
  row public.purchase_requests;
begin
  if public.current_role() <> 'employee' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or length(trim(coalesce(p_item,''))) not between 1 and 160
     or length(trim(coalesce(p_reason,''))) not between 1 and 2000 or p_estimate is null
     or p_estimate <= 0 or round(p_estimate,2) <> p_estimate then raise exception 'validation' using errcode = '22023'; end if;
  insert into public.purchase_requests (id, organization_id, project_id, brand_id, requester_id, item, estimate, reason)
    values (p_id, project.organization_id, project.id, project.brand_id, auth.uid(), trim(p_item), p_estimate, trim(p_reason))
    on conflict do nothing;
  if found then
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (project.organization_id, auth.uid(), 'purchase.submit', 'purchase_request', p_id, '');
  else
    select * into row from public.purchase_requests where id = p_id and organization_id = project.organization_id;
    if not found or row.requester_id <> auth.uid() or row.project_id <> project.id or row.item <> trim(p_item)
       or row.estimate <> p_estimate or row.reason <> trim(p_reason) then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
  end if;
  return p_id;
end;
$$;

create function public.guard_purchase_ledger_key()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.idempotency_key like 'purchase:%' and current_setting('app.purchase_post', true) is distinct from '1' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_purchase_ledger_key() from public, anon, authenticated;
create trigger guard_purchase_ledger_key before insert on public.ledger_entries
for each row execute function public.guard_purchase_ledger_key();

create function public.rpc_purchase_transition(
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
  if p_action = 'forward' and row.status = 'submitted' and role_name = 'manager' and public.can_manage_brand(row.brand_id) then
    row.status := 'forwarded';
  elsif p_action in ('approve','return') and row.status = 'forwarded' and role_name = 'ceo' then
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
    row.status := 'awaiting_receipt';
  elsif p_action = 'finalize' and row.status = 'awaiting_receipt'
    and public.workspace_receipt_access(row.receipt_path, true) then
    if not exists (select 1 from storage.objects where bucket_id = 'finance-evidence' and name = row.receipt_path) then
      raise exception 'receipt_missing' using errcode = '22023';
    end if;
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
    durable = row.durable, verified_by = row.verified_by, ledger_id = row.ledger_id
  where r.id = row.id;
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
    values (row.organization_id, auth.uid(), 'purchase.' || p_action, 'purchase_request', row.id, '');
  return jsonb_build_object('status',row.status,'receipt_path',row.receipt_path,'ledger_id',row.ledger_id);
end;
$$;

create function public.rpc_record_external_rental(
  p_id uuid, p_project_id uuid, p_vendor text, p_start timestamptz, p_end timestamptz, p_total numeric
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects := public.workspace_operational_project(p_project_id);
  row public.equipment_external_rentals;
begin
  perform public.require_privileged_mfa();
  if not public.workspace_finance_scope(project.id) or not exists (
    select 1 from public.workspace_purchasing_policy where organization_id = project.organization_id and allow_external_rentals
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or p_start is null or p_end is null or p_end <= p_start or p_total is null or p_total <= 0
     or round(p_total,2) <> p_total or length(trim(coalesce(p_vendor,''))) not between 1 and 160 then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.equipment_external_rentals values (
    p_id, project.organization_id, project.id, project.brand_id, auth.uid(), trim(p_vendor), p_start, p_end, p_total
  ) on conflict do nothing;
  if found then
    insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
      values (project.organization_id, auth.uid(), 'equipment.external_rental', 'equipment_external_rental', p_id, '');
  else
    select * into row from public.equipment_external_rentals where id = p_id and organization_id = project.organization_id;
    if not found or row.actor_id <> auth.uid() or row.project_id <> project.id or row.vendor <> trim(p_vendor)
       or row.starts_at <> p_start or row.ends_at <> p_end or row.total <> p_total then
      raise exception 'edit_conflict' using errcode = '40001';
    end if;
  end if;
  return p_id;
end;
$$;

revoke all on function public.rpc_configure_purchasing(numeric, boolean, jsonb), public.rpc_purchase_workspace(uuid),
  public.rpc_submit_purchase(uuid, uuid, text, numeric, text), public.rpc_purchase_transition(uuid, bigint, text, numeric, date, text),
  public.rpc_record_external_rental(uuid, uuid, text, timestamptz, timestamptz, numeric) from public, anon;
grant execute on function public.rpc_configure_purchasing(numeric, boolean, jsonb), public.rpc_purchase_workspace(uuid),
  public.rpc_submit_purchase(uuid, uuid, text, numeric, text), public.rpc_purchase_transition(uuid, bigint, text, numeric, date, text),
  public.rpc_record_external_rental(uuid, uuid, text, timestamptz, timestamptz, numeric) to authenticated;
