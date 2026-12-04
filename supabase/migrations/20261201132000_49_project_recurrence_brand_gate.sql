-- UP: project recurrence materialize/set require can_manage_brand (brand create isolation)

create or replace function public.rpc_materialize_project_recurrence(
  p_project_id uuid,
  p_horizon_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  r public.recurrence_rules;
  cur date;
  nxt date;
  span int;
  created int := 0;
  n int := 1;
  horizon date;
  new_id uuid;
  max_create int := 100;
  capped_days int := least(greatest(1, coalesce(p_horizon_days, 365)), 730);
begin
  if not public.has_permission('project.recurrence.manage') and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.can_manage_brand(p.brand_id) and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.recurrence_rule_id is null then
    return jsonb_build_object('created', 0);
  end if;
  select * into r from public.recurrence_rules where id = p.recurrence_rule_id;
  if not found or r.frequency = 'none' then
    return jsonb_build_object('created', 0);
  end if;
  span := greatest(0, (p.due_date - p.start_date));
  horizon := current_date + capped_days;
  if r.ends_on is not null and r.ends_on < horizon then
    horizon := r.ends_on;
  end if;
  cur := p.start_date;
  perform set_config('app.project_rpc', '1', true);
  loop
    nxt := public.recurrence_next_date(cur, r.frequency, r.interval_count, r.byweekday, r.starts_on);
    exit when nxt is null or nxt > horizon;
    n := n + 1;
    exit when r.count_limit is not null and n > least(r.count_limit, 366);
    exit when created >= max_create;
    if not exists (
      select 1 from public.projects x
      where x.recurrence_parent_id = p.id and x.recurrence_occurrence_date = nxt
    ) then
      insert into public.projects (
        organization_id, brand_id, name, description, status, priority,
        start_date, due_date, primary_manager_id, created_by_id,
        recurrence_rule_id, recurrence_parent_id, recurrence_occurrence_date
      ) values (
        p.organization_id, p.brand_id, p.name, p.description, 'planned', p.priority,
        nxt, nxt + span, p.primary_manager_id, auth.uid(),
        p.recurrence_rule_id, p.id, nxt
      ) returning id into new_id;
      insert into public.project_members (project_id, user_id, project_role)
      select new_id, pm.user_id, pm.project_role
      from public.project_members pm where pm.project_id = p.id
      on conflict do nothing;
      created := created + 1;
    end if;
    cur := nxt;
  end loop;
  return jsonb_build_object('created', created, 'horizon_days', capped_days);
end;
$$;

revoke all on function public.rpc_materialize_project_recurrence(uuid, int) from public, anon;
grant execute on function public.rpc_materialize_project_recurrence(uuid, int) to authenticated;

create or replace function public.rpc_set_project_recurrence(
  p_project_id uuid,
  p_frequency text,
  p_interval int default 1,
  p_byweekday int[] default null,
  p_ends_on date default null,
  p_count_limit int default null,
  p_timezone text default 'Asia/Ulaanbaatar',
  p_materialize boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects;
  rid uuid;
  mat jsonb := '{}'::jsonb;
begin
  if not (
    public.has_permission('project.recurrence.manage')
    or public.current_role() = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.organization_id <> public.current_org_id() or not public.can_view_project(p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.can_manage_brand(p.brand_id) and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.archived or p.status = 'done' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if coalesce(nullif(p_frequency, ''), 'none') = 'none' then
    perform set_config('app.project_rpc', '1', true);
    update public.projects set recurrence_rule_id = null, updated_at = timezone('utc', now()) where id = p.id;
    return jsonb_build_object('id', p.id, 'recurrence_rule_id', null, 'created', 0);
  end if;
  rid := public.rpc_upsert_recurrence_rule(
    p_frequency, p.start_date, p_interval, p_byweekday, p_ends_on, p_count_limit, p_timezone, p.recurrence_rule_id
  );
  perform set_config('app.project_rpc', '1', true);
  update public.projects
    set recurrence_rule_id = rid, updated_at = timezone('utc', now())
    where id = p.id;
  if p_materialize then
    mat := public.rpc_materialize_project_recurrence(p.id, 730);
  end if;
  return jsonb_build_object(
    'id', p.id,
    'recurrence_rule_id', rid,
    'created', coalesce(mat->>'created', '0')::int
  );
end;
$$;

revoke all on function public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean) from public, anon;
grant execute on function public.rpc_set_project_recurrence(uuid, text, int, int[], date, int, text, boolean) to authenticated;
