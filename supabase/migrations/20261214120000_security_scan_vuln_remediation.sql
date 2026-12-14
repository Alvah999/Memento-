-- Remediate SECURITY_SCAN_REPORT.md VULN-001..004 (additive; no history rewrite).
-- VULN-001/002: cron RPCs must not be callable by authenticated JWTs.
-- VULN-003: task_dependencies SELECT requires can_view_project on both ends.
-- VULN-004: project-less calendar mutate/delete limited to organizer or SA/CEO.

-- ---------------------------------------------------------------------------
-- VULN-001 / VULN-002 — cron-only recurrence + overdue notify
-- ---------------------------------------------------------------------------
revoke all on function public.rpc_process_task_recurrences(date) from public, anon, authenticated;
revoke all on function public.rpc_notify_overdue_tasks(date) from public, anon, authenticated;
-- pg_cron / dashboard jobs run as privileged DB roles (not authenticated JWTs).
grant execute on function public.rpc_process_task_recurrences(date) to service_role;
grant execute on function public.rpc_notify_overdue_tasks(date) to service_role;

comment on function public.rpc_process_task_recurrences(date) is
  'Cron/service_role only: reopen recurring tasks. Not callable by authenticated JWTs.';
comment on function public.rpc_notify_overdue_tasks(date) is
  'Cron/service_role only: overdue deadline notifications. Not callable by authenticated JWTs.';

-- ---------------------------------------------------------------------------
-- VULN-003 — project-scoped task dependency reads
-- ---------------------------------------------------------------------------
drop policy if exists task_dependencies_scoped_read on public.task_dependencies;
create policy task_dependencies_scoped_read on public.task_dependencies
  for select to authenticated
  using (
    public.is_internal()
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and not t.archived and public.can_view_project(t.project_id)
    )
    and exists (
      select 1 from public.tasks p
      where p.id = prerequisite_id and not p.archived and public.can_view_project(p.project_id)
    )
  );

-- ---------------------------------------------------------------------------
-- VULN-004 — org-wide (project-less) calendar mutate/delete
-- ---------------------------------------------------------------------------
drop policy if exists calendar_update on public.calendar_events;
create policy calendar_update on public.calendar_events for update to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and (
      (project_id is not null and public.can_view_project(project_id))
      or (
        project_id is null
        and (
          organizer_id = auth.uid()
          or public.current_role() in ('super_admin', 'ceo')
        )
      )
    )
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and (
      (project_id is not null and public.can_view_project(project_id))
      or (
        project_id is null
        and (
          organizer_id = auth.uid()
          or public.current_role() in ('super_admin', 'ceo')
        )
      )
    )
  );

drop policy if exists calendar_delete on public.calendar_events;
create policy calendar_delete on public.calendar_events for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_permission('calendar.update')
    and (
      (project_id is not null and public.can_view_project(project_id))
      or (
        project_id is null
        and (
          organizer_id = auth.uid()
          or public.current_role() in ('super_admin', 'ceo')
        )
      )
    )
  );

create or replace function public.rpc_update_calendar_event(
  p_event_id uuid,
  p_title text default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_project_id uuid default null,
  p_description text default null,
  p_clear_project boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.calendar_events;
  next_project uuid;
  src_brand uuid;
  dst_brand uuid;
  role text := public.current_role();
begin
  if not public.has_permission('calendar.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into row from public.calendar_events where id = p_event_id for update;
  if not found or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if row.project_id is not null and not public.can_view_project(row.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- Project-less rows: only organizer or SA/CEO may mutate.
  if row.project_id is null
     and row.organizer_id is distinct from auth.uid()
     and role not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  next_project := case
    when p_clear_project then null
    when p_project_id is not null then p_project_id
    else row.project_id
  end;

  if next_project is distinct from row.project_id then
    if row.project_id is not null then
      select brand_id into src_brand from public.projects where id = row.project_id;
      if role not in ('super_admin', 'ceo') and not public.can_manage_brand(src_brand) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;
    if next_project is not null then
      if not public.can_view_project(next_project) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      select brand_id into dst_brand from public.projects where id = next_project;
      if role not in ('super_admin', 'ceo') and not public.can_manage_brand(dst_brand) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    elsif role not in ('super_admin', 'ceo') then
      if row.project_id is null or not public.can_manage_brand(src_brand) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;
  elsif next_project is not null and not public.can_view_project(next_project) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if coalesce(p_ends_at, row.ends_at) <= coalesce(p_starts_at, row.starts_at) then
    raise exception 'validation' using errcode = '22023';
  end if;
  perform set_config('app.calendar_rpc', '1', true);
  update public.calendar_events
    set title = coalesce(nullif(trim(p_title), ''), title),
        description = coalesce(p_description, description),
        starts_at = coalesce(p_starts_at, starts_at),
        ends_at = coalesce(p_ends_at, ends_at),
        project_id = next_project,
        updated_at = timezone('utc', now())
    where id = row.id
    returning * into row;
  return jsonb_build_object(
    'id', row.id, 'title', row.title,
    'starts_at', row.starts_at, 'ends_at', row.ends_at,
    'project_id', row.project_id
  );
end;
$$;

create or replace function public.rpc_delete_calendar_event(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.calendar_events;
  role text := public.current_role();
begin
  if not public.has_permission('calendar.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into row from public.calendar_events where id = p_event_id for update;
  if not found or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if row.project_id is not null and not public.can_view_project(row.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if row.project_id is null
     and row.organizer_id is distinct from auth.uid()
     and role not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.calendar_events where id = row.id;
  return jsonb_build_object('id', row.id, 'deleted', true);
end;
$$;

revoke all on function public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)
  from public, anon;
grant execute on function public.rpc_update_calendar_event(uuid, text, timestamptz, timestamptz, uuid, text, boolean)
  to authenticated;
revoke all on function public.rpc_delete_calendar_event(uuid) from public, anon;
grant execute on function public.rpc_delete_calendar_event(uuid) to authenticated;
