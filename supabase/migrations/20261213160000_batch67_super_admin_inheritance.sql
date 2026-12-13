-- Batch 06.7: Super Admin inherits CEO + Manager + Employee capabilities.
-- Server-enforced only (helpers + RPCs). Preserves MFA, audit, stage gates,
-- and no-self-approval. Additive / local.

-- ---------------------------------------------------------------------------
-- Role equivalence helpers (single source of truth for literal role gates)
-- ---------------------------------------------------------------------------
create or replace function public.is_ceo_equivalent()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce(public.current_role() in ('super_admin', 'ceo'), false);
$$;

create or replace function public.is_manager_equivalent()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce(public.current_role() in ('super_admin', 'ceo', 'manager'), false);
$$;

revoke all on function public.is_ceo_equivalent() from public;
revoke all on function public.is_manager_equivalent() from public;
grant execute on function public.is_ceo_equivalent() to authenticated;
grant execute on function public.is_manager_equivalent() to authenticated;

-- Keep is_manager() aligned with manager-equivalent (already included SA).
create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select public.is_manager_equivalent();
$$;

-- Defensive defaults: SA short-circuits in has_permission, but defaults must match.
create or replace function public.rbac_default_allowed(p_role org_role, p_permission text)
returns boolean
language sql
immutable
as $$
  select case p_role
    when 'super_admin' then true
    when 'ceo' then p_permission in (
      'project.approve', 'calendar.update', 'report.write', 'report.approve', 'task.assign'
    )
    when 'manager' then p_permission in (
      'project.create', 'project.schedule.update', 'calendar.update',
      'project.recurrence.manage', 'report.write', 'report.approve', 'task.assign'
    )
    when 'employee' then p_permission in ('report.write')
    else false
  end;
$$;

-- ---------------------------------------------------------------------------
-- Purchase: SA decides like CEO; records like Manager (brand-scoped)
-- ---------------------------------------------------------------------------
create or replace function public.rpc_purchase_workspace(p_brand_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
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
        'can_decide',r.status in ('submitted', 'forwarded') and public.is_ceo_equivalent(),
        'can_record',r.status = 'approved' and actor_role in ('manager', 'super_admin') and public.can_manage_brand(r.brand_id),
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
returns jsonb
language plpgsql
security definer
set search_path = ''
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
  -- CEO decision (Super Admin inherits).
  if p_action in ('approve','return') and row.status in ('submitted', 'forwarded') and public.is_ceo_equivalent() then
    if p_action = 'approve' and policy.purchase_limit is not null and row.estimate > policy.purchase_limit then
      raise exception 'purchase_limit' using errcode = '22023';
    end if;
    row.status := case when p_action = 'approve' then 'approved' else 'returned' end;
  elsif p_action = 'record' and row.status = 'approved' and role_name in ('manager', 'super_admin') and public.can_manage_brand(row.brand_id)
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

-- ---------------------------------------------------------------------------
-- Attendance: SA inherits manager stage + CEO final / correction / location
-- ---------------------------------------------------------------------------
create or replace function public.rpc_attendance_workspace(p_month date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  role text := public.current_role();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
  policy public.attendance_policies;
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_attendance_policy(org,today);
  return jsonb_build_object(
    'today',today,'month',month,'active',coalesce(actor = any(policy.tracked_users),false),
    'requires_location',policy.geofence is not null,'work_start',policy.work_start,'work_end',policy.work_end,
    'last_action',(select action from public.attendance_events where organization_id = org and user_id = actor and work_day = today order by at desc,id desc limit 1),
    'open_session',coalesce(
      (select max(e.at) from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action in ('clock_in','wfh','business_trip','overtime_start'))
      > coalesce((select max(e.at) from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action in ('clock_out','shift_auto_end')), '-infinity'::timestamptz), false),
    'on_break',coalesce((select e.action = 'break_start' from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action in ('clock_in','wfh','business_trip','clock_out','shift_auto_end','break_start','break_end')
        order by e.at desc, e.id desc limit 1), false),
    'overtime_declared',exists (select 1 from public.attendance_events e
        where e.organization_id = org and e.user_id = actor and e.work_day = today
          and e.action = 'overtime_start'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'work_day',e.work_day,'at',e.at,'action',e.action,
      'breaks',p.break_windows,'location_status',e.location_status,'review_status',e.review_status) order by e.at,e.id)
      from public.attendance_events e join public.attendance_policies p on p.id = e.policy_id
      where e.organization_id = org and e.user_id = actor and e.work_day >= month and e.work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'today_events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'work_day',e.work_day,'at',e.at,'action',e.action,
      'location_status',e.location_status,'review_status',e.review_status)
      order by e.at,e.id) from public.attendance_events e
      where e.organization_id = org and e.user_id = actor and e.work_day = today),'[]'::jsonb),
    'corrections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'work_day',work_day,'reason',reason,'status',status,
      'decision_note',decision_note) order by created_at desc)
      from public.attendance_corrections where organization_id = org and user_id = actor
      and work_day >= month and work_day < (month + interval '1 month')::date),'[]'::jsonb),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'start_day',start_day,'end_day',end_day,
      'note',note,'status',status,'created_at',created_at,'decision_note',decision_note,
      'manager_note',manager_note) order by created_at desc)
      from public.attendance_requests where organization_id = org and user_id = actor
      and end_day >= month and start_day < (month + interval '1 month')::date),'[]'::jsonb),
    'can_review_request',role in ('manager','ceo','super_admin'),
    'request_stage',case when role = 'manager' then 'manager_review'
                         when role in ('ceo','super_admin') then 'ceo_final' end,
    'can_review_correction',public.is_ceo_equivalent(),
    'can_review_location',public.is_ceo_equivalent(),
    'can_publish_policy',role = 'super_admin',
    'policy',case when policy.id is null then null else jsonb_build_object(
      'id',policy.id,'effective_on',policy.effective_on,'work_start',policy.work_start,'work_end',policy.work_end,
      'break_windows',policy.break_windows,'weekends',policy.weekends,'holidays',policy.holidays,
      'tracked_users',policy.tracked_users,'geofence',policy.geofence,
      'retention_days',policy.retention_days,'kpi_rules',policy.kpi_rules) end
  );
end;
$$;

create or replace function public.rpc_attendance_request_inbox(p_month date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  role text := public.current_role();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
  stage text := case when role = 'manager' then 'pending'
                     when role = 'ceo' then 'manager_approved'
                     when role = 'super_admin' then 'both' end;
begin
  if actor is null or org is null or not public.is_internal() or stage is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',r.id,'user_id',r.user_id,
    'name',trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
    'kind',r.kind,'start_day',r.start_day,'end_day',r.end_day,'note',r.note,
    'status',r.status,'created_at',r.created_at,'decision_note',r.decision_note,
    'manager_note',r.manager_note,
    'stage',case
      when r.status = 'pending' then 'manager_review'
      else 'ceo_final'
    end)
    order by r.created_at desc)
    from public.attendance_requests r join public.profiles pr on pr.id = r.user_id
    where r.organization_id = org and r.user_id <> actor
      and (
        (stage = 'both' and r.status in ('pending', 'manager_approved'))
        or (stage <> 'both' and r.status = stage)
      )
      and (p_month is null or (r.end_day >= month and r.start_day < (month + interval '1 month')::date))),
    '[]'::jsonb);
end;
$$;

create or replace function public.rpc_attendance_request_decide(p_id uuid, p_decision text, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  role text := public.current_role();
  note_text text := trim(coalesce(p_note,''));
  req public.attendance_requests;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') or length(note_text) > 2000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into req from public.attendance_requests
    where id = p_id and organization_id = org for update;
  if not found then raise exception 'invalid_state' using errcode = '22023'; end if;
  -- Self-approval is prohibited at every stage; the request stays pending.
  if req.user_id = actor then raise exception 'invalid_state' using errcode = '22023'; end if;

  if req.kind = 'overtime' then
    -- Overtime is Manager-approved and manager-final (SA inherits Manager).
    if role not in ('manager', 'super_admin') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if req.status <> 'pending' then raise exception 'invalid_state' using errcode = '22023'; end if;
    update public.attendance_requests
      set status = p_decision, decided_by = actor, decided_at = now(),
          decision_note = note_text, manager_decided_by = actor,
          manager_decided_at = now(), manager_note = note_text
      where id = p_id;
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request.decide','attendance_request',p_id,p_decision);
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (req.user_id,'attendance_request',
        case p_decision when 'approved' then 'Overtime approved' else 'Overtime rejected' end,
        '/attendance','attendance-request:' || p_id::text);
    return;
  end if;

  if req.status = 'pending' then
    -- Stage 1: Manager review (SA inherits; CEO still cannot skip).
    if role not in ('manager', 'super_admin') then raise exception 'invalid_state' using errcode = '22023'; end if;
    if p_decision = 'rejected' then
      update public.attendance_requests
        set status = 'rejected', manager_decided_by = actor, manager_decided_at = now(),
            manager_note = note_text, decided_by = actor, decided_at = now(),
            decision_note = note_text
        where id = p_id;
    else
      update public.attendance_requests
        set status = 'manager_approved', manager_decided_by = actor,
            manager_decided_at = now(), manager_note = note_text
        where id = p_id;
    end if;
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request.review','attendance_request',p_id,p_decision);
  elsif req.status = 'manager_approved' then
    -- Stage 2: CEO final approval (SA inherits).
    if not public.is_ceo_equivalent() then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.attendance_requests
      set status = p_decision, decided_by = actor, decided_at = now(), decision_note = note_text
      where id = p_id;
    insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
      values (org,actor,'attendance.request.decide','attendance_request',p_id,p_decision);
  else
    raise exception 'invalid_state' using errcode = '22023';
  end if;

  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (req.user_id,'attendance_request',
      case
        when req.status = 'pending' and p_decision = 'approved' then 'Attendance request reviewed by manager'
        when p_decision = 'approved' then 'Attendance request approved'
        else 'Attendance request rejected' end,
      '/attendance',
      case when req.status = 'pending' and p_decision = 'approved'
        then 'attendance-request:' || p_id::text || ':review'
        else 'attendance-request:' || p_id::text end);
end;
$$;

create or replace function public.rpc_attendance_correction_decide(p_id uuid, p_decision text, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  note text := trim(coalesce(p_note,''));
  row public.attendance_corrections;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal()
     or not public.is_ceo_equivalent() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') or length(note) > 2000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into row from public.attendance_corrections
    where id = p_id and organization_id = org for update;
  if not found or row.status <> 'pending' or row.user_id = actor then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  update public.attendance_corrections
    set status = p_decision, decided_by = actor, decided_at = now(), decision_note = note
    where id = p_id;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
    values (org,actor,'attendance.correction.decide','attendance_correction',p_id,p_decision);
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    values (row.user_id,'attendance_correction',
      case p_decision when 'approved' then 'Attendance correction approved' else 'Attendance correction rejected' end,
      '/attendance','attendance-correction:' || p_id::text);
end;
$$;

create or replace function public.rpc_attendance_location_resolve(p_id uuid, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  note text := trim(coalesce(p_note,''));
  event public.attendance_events;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal()
     or not public.is_ceo_equivalent() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(note) > 2000 then raise exception 'validation' using errcode = '22023'; end if;
  select * into event from public.attendance_events
    where id = p_id and organization_id = org for update;
  if not found then raise exception 'invalid_state' using errcode = '22023'; end if;
  if event.review_status = 'resolved' and event.reviewed_by = actor and event.review_note = note then
    return;
  end if;
  -- Actor cannot resolve a flag on their own event; it stays pending.
  if event.review_status <> 'pending' or event.user_id = actor then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  update public.attendance_events
    set review_status = 'resolved', reviewed_by = actor, reviewed_at = now(), review_note = note
    where id = p_id;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
    values (org,actor,'attendance.location.review','attendance_event',p_id,'resolved');
end;
$$;

create or replace function public.rpc_attendance_correction_inbox(p_month date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
begin
  if actor is null or org is null or not public.is_internal()
     or not public.is_ceo_equivalent() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',c.id,'user_id',c.user_id,
    'name',trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
    'work_day',c.work_day,'reason',c.reason,'status',c.status,
    'created_at',c.created_at,'decision_note',c.decision_note) order by c.created_at desc)
    from public.attendance_corrections c join public.profiles pr on pr.id = c.user_id
    where c.organization_id = org and c.status = 'pending'
      and (p_month is null or (c.work_day >= month and c.work_day < (month + interval '1 month')::date))),
    '[]'::jsonb);
end;
$$;

create or replace function public.rpc_attendance_location_inbox(p_month date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
begin
  if actor is null or org is null or not public.is_internal()
     or not public.is_ceo_equivalent() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',e.id,'user_id',e.user_id,
    'name',trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
    'work_day',e.work_day,'at',e.at,'action',e.action,
    'location_failure',e.location_failure,'review_note',e.review_note)
    order by e.at desc)
    from public.attendance_events e join public.profiles pr on pr.id = e.user_id
    where e.organization_id = org and e.review_status = 'pending'
      and (p_month is null or (e.work_day >= month and e.work_day < (month + interval '1 month')::date))),
    '[]'::jsonb);
end;
$$;
