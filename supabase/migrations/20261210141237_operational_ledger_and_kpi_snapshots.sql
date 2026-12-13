create or replace function public.rpc_post_ledger(
  p_project_id uuid, p_kind public.ledger_kind, p_amount numeric, p_happened_on date,
  p_category text default '', p_note text default '', p_idempotency_key text default null
)
returns public.ledger_entries language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
  entry public.ledger_entries;
begin
  perform public.require_privileged_mfa();
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('payment', 'expense') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000000000000
     or p_amount <> round(p_amount, 2) or p_happened_on is null then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  select * into project from public.projects
    where id = p_project_id and public.can_view_project(id) for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if nullif(p_idempotency_key, '') is not null then
    select * into entry from public.ledger_entries
      where project_id = project.id and idempotency_key = p_idempotency_key;
    if found then
      if (entry.created_by_id, entry.kind, entry.amount, entry.happened_on, entry.category, entry.note)
         is distinct from (auth.uid(), p_kind, p_amount, p_happened_on, coalesce(p_category, ''), coalesce(p_note, '')) then
        raise exception 'edit_conflict' using errcode = '40001';
      end if;
      return entry;
    end if;
  end if;
  if project.archived then
    raise exception 'archived' using errcode = 'P0001';
  end if;
  insert into public.project_finances (project_id) values (project.id) on conflict (project_id) do nothing;
  perform 1 from public.project_finances where project_id = project.id for update;
  if p_kind = 'payment' and p_amount > public.project_receivable(project.id) then
    raise exception 'overpay' using errcode = 'P0001';
  end if;
  insert into public.ledger_entries (project_id, kind, amount, happened_on, category, note, idempotency_key, created_by_id)
    values (project.id, p_kind, p_amount, p_happened_on, coalesce(p_category, ''), coalesce(p_note, ''),
      nullif(p_idempotency_key, ''), auth.uid())
    returning * into entry;
  return entry;
end;
$$;

create function public.rpc_finance_project_balances(p_project_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    with visible_projects as (
      select p.id, p.name, p.archived, p.brand_id, b.name as brand, coalesce(f.contract_amount, 0) as contract
      from public.projects p
      join public.brands b on b.id = p.brand_id
      left join public.project_finances f on f.project_id = p.id
      where (p_project_id is null or p.id = p_project_id) and public.can_view_project(p.id)
    ), sums as (
      select e.project_id, sum(e.amount) filter (where e.kind = 'payment') as received,
        sum(e.amount) filter (where e.kind = 'expense') as expense
      from public.ledger_entries e
      join visible_projects p on p.id = e.project_id
      where e.kind in ('payment', 'expense') and e.reverses_id is null
        and not exists (select 1 from public.ledger_entries reversal
          where reversal.project_id = e.project_id and reversal.reverses_id = e.id)
      group by e.project_id
    ), balances as (
      select p.*, coalesce(s.received, 0) as received, coalesce(s.expense, 0) as expense
      from visible_projects p left join sums s on s.project_id = p.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'project', jsonb_build_object('id', id, 'name', name, 'archived', archived,
        'brand', jsonb_build_object('id', brand_id, 'name', brand)),
      'contract_amount', contract::text, 'received', received::text,
      'receivable', (contract - received)::text,
      'expense', expense::text, 'profit', (contract - expense)::text,
      'payment_status', case when contract <= 0 or received <= 0 then 'unpaid'
        when received >= contract then 'paid' else 'partial' end
    ) order by name, id), '[]'::jsonb)
    from balances
  );
end;
$$;
revoke all on function public.rpc_finance_project_balances(uuid) from public, anon;
grant execute on function public.rpc_finance_project_balances(uuid) to authenticated;

alter table public.kpi_monthly_snapshots add column day_detail jsonb;

-- A closed month has one winning snapshot even when personal and team views read it concurrently.
create function public.workspace_kpi_snapshot(
  p_org uuid, p_user uuid, p_policy uuid, p_month date, p_as_of date, p_today date,
  p_rules jsonb, p_tasks jsonb, p_persist_live boolean
)
returns public.kpi_monthly_snapshots language plpgsql set search_path = ''
as $$
declare
  snapshot public.kpi_monthly_snapshots;
  attendance jsonb;
  closed boolean := p_month < date_trunc('month', p_today)::date;
begin
  if closed then
    select * into snapshot from public.kpi_monthly_snapshots
    where (organization_id, user_id, policy_id, month, as_of) = (p_org, p_user, p_policy, p_month, p_as_of);
    if found then return snapshot; end if;
  end if;
  attendance := public.kpi_attendance_days(p_org, p_user, p_month, p_as_of, p_today);
  snapshot.task_score := public.ventura_task_kpi(p_user::text, p_tasks, p_as_of, p_rules);
  snapshot.attendance_score := public.ventura_attendance_kpi(attendance->'days', (attendance->>'absent')::int, p_rules);
  snapshot.day_detail := attendance->'days';
  if closed then
    insert into public.kpi_monthly_snapshots (organization_id, user_id, policy_id, month, as_of, task_score, attendance_score, day_detail)
      values (p_org, p_user, p_policy, p_month, p_as_of, snapshot.task_score, snapshot.attendance_score, snapshot.day_detail)
      on conflict (organization_id, user_id, policy_id, month, as_of) do nothing;
    select * into snapshot from public.kpi_monthly_snapshots
    where (organization_id, user_id, policy_id, month, as_of) = (p_org, p_user, p_policy, p_month, p_as_of);
  elsif p_persist_live then
    insert into public.kpi_monthly_snapshots (organization_id, user_id, policy_id, month, as_of, task_score, attendance_score, day_detail)
      values (p_org, p_user, p_policy, p_month, p_as_of, snapshot.task_score, snapshot.attendance_score, snapshot.day_detail)
      on conflict (organization_id, user_id, policy_id, month, as_of) do update
        set task_score = excluded.task_score, attendance_score = excluded.attendance_score, day_detail = excluded.day_detail;
  end if;
  return snapshot;
end;
$$;
revoke all on function public.workspace_kpi_snapshot(uuid, uuid, uuid, date, date, date, jsonb, jsonb, boolean)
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
begin
  if org is null or actor is null or not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into policy from public.workspace_attendance_policy(org, effective_day);
  if score_month > today or policy.id is null or policy.kpi_rules is null or not actor = any(policy.tracked_users) then
    return jsonb_build_object('active', false, 'month', score_month, 'can_read_team', public.has_permission('kpi.team.read'));
  end if;
  snapshot := public.workspace_kpi_snapshot(org, actor, policy.id, score_month, effective_day, today,
    policy.kpi_rules, public.kpi_task_input(org, score_month, effective_day), true);
  return jsonb_build_object('active', true, 'month', score_month, 'task', snapshot.task_score,
    'attendance', snapshot.attendance_score, 'days', snapshot.day_detail,
    'can_read_team', public.has_permission('kpi.team.read'));
end;
$$;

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
  result jsonb := '[]'::jsonb;
begin
  perform public.require_privileged_mfa();
  if auth.uid() is null or org is null or not public.is_internal() or not public.has_permission('kpi.team.read') then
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
    result := result || jsonb_build_array(jsonb_build_object('user_id', member.user_id, 'name', member.name,
      'task', snapshot.task_score, 'attendance', snapshot.attendance_score));
  end loop;
  return jsonb_build_object('active', true, 'month', score_month, 'members', result);
end;
$$;
