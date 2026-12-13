-- Phase 4: attendance correction review.
--
-- A correction currently stops at 'pending' forever. This adds the decision columns,
-- a withdrawal path for the author and a reviewer inbox gated by attendance.review.
-- Reference parity: a decision records the outcome only; it does not rewrite the
-- attendance events or recompute KPI figures.

alter table public.attendance_corrections
  add column decided_by uuid references public.profiles(id),
  add column decided_at timestamptz,
  add column decision_note text not null default '';

alter table public.attendance_corrections
  add constraint attendance_corrections_status_check
  check (status in ('pending','approved','rejected','cancelled'));

create index attendance_corrections_pending_idx
  on public.attendance_corrections (organization_id, status, work_day);

create function public.rpc_attendance_correction_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
begin
  if actor is null or org is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.attendance_corrections set status = 'cancelled'
    where id = p_id and organization_id = org and user_id = actor and status = 'pending';
  if not found then
    if exists (select 1 from public.attendance_corrections
      where id = p_id and organization_id = org and user_id = actor and status = 'cancelled') then
      return;
    end if;
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  insert into public.audit_logs (organization_id,actor_id,action,entity_type,entity_id,message)
    values (org,actor,'attendance.correction.cancel','attendance_correction',p_id,'');
end;
$$;

create function public.rpc_attendance_correction_decide(
  p_id uuid, p_decision text, p_note text default ''
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  note text := trim(coalesce(p_note,''));
  row public.attendance_corrections;
begin
  perform public.require_privileged_mfa();
  if actor is null or org is null or not public.is_internal()
     or not public.has_permission('attendance.review') then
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

create function public.rpc_attendance_correction_inbox(p_month date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  org uuid := public.current_org_id();
  today date := (now() at time zone 'Asia/Ulaanbaatar')::date;
  month date := date_trunc('month',coalesce(p_month,today))::date;
begin
  if actor is null or org is null or not public.is_internal()
     or not public.has_permission('attendance.review') then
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

revoke all on function public.rpc_attendance_correction_cancel(uuid),
  public.rpc_attendance_correction_decide(uuid,text,text),
  public.rpc_attendance_correction_inbox(date) from public, anon;
grant execute on function public.rpc_attendance_correction_cancel(uuid),
  public.rpc_attendance_correction_decide(uuid,text,text),
  public.rpc_attendance_correction_inbox(date) to authenticated;
