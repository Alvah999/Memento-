-- UP: written reports — RPC-only writes, completion resubmit, clearable project_id

-- Mutations go through SECURITY DEFINER RPCs only (no client INSERT of approved rows).
revoke insert, update, delete on table public.written_reports from authenticated;
grant select on table public.written_reports to authenticated;
drop policy if exists written_reports_insert on public.written_reports;

-- Attachment links also RPC-only (link/unlink helpers).
revoke insert, delete on table public.written_report_attachments from authenticated;
grant select on table public.written_report_attachments to authenticated;
drop policy if exists written_report_attachments_write on public.written_report_attachments;

create or replace function public.rpc_report_save(
  p_title text,
  p_body_html text,
  p_body_doc jsonb default '{}'::jsonb,
  p_kind text default 'work',
  p_project_id uuid default null,
  p_task_id uuid default null,
  p_report_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  r public.written_reports;
  kind public.written_report_kind;
begin
  if not public.has_permission('report.write') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  kind := coalesce(nullif(p_kind, ''), 'work')::public.written_report_kind;
  if kind = 'project_completion' and not (
    public.has_permission('project.schedule.update')
    or public.current_role() in ('manager', 'super_admin', 'ceo')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_project_id is not null and not public.can_view_project(p_project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if kind = 'project_completion' and p_project_id is null and p_report_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_report_id is null then
    insert into public.written_reports (
      organization_id, kind, status, title, body_html, body_doc, project_id, task_id, author_id
    ) values (
      org, kind, 'draft', coalesce(p_title, ''), coalesce(p_body_html, ''), coalesce(p_body_doc, '{}'::jsonb),
      p_project_id, p_task_id, auth.uid()
    ) returning * into r;
    perform public._snapshot_written_report(r, 'created');
    return jsonb_build_object('id', r.id, 'status', r.status, 'current_version', r.current_version, 'updated_at', r.updated_at);
  end if;

  select * into r from public.written_reports where id = p_report_id for update;
  if not found or r.organization_id <> org then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.author_id <> auth.uid() and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.status not in ('draft', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if r.kind = 'project_completion' and p_project_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  -- Always assign project_id/task_id so clearing the dropdown unlinks the project.
  update public.written_reports
    set title = coalesce(p_title, title),
        body_html = coalesce(p_body_html, body_html),
        body_doc = coalesce(p_body_doc, body_doc),
        project_id = p_project_id,
        task_id = p_task_id,
        updated_at = timezone('utc', now())
    where id = r.id
    returning * into r;
  perform public._snapshot_written_report(r, 'autosave');
  return jsonb_build_object('id', r.id, 'status', r.status, 'current_version', r.current_version, 'updated_at', r.updated_at);
end;
$$;

revoke all on function public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid) to authenticated;

create or replace function public.rpc_report_submit(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  plain text;
  p_status text;
begin
  if not public.has_permission('report.write') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into r from public.written_reports where id = p_report_id for update;
  if not found or r.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.author_id <> auth.uid() and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.status not in ('draft', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if trim(coalesce(r.title, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  plain := public._written_report_plain_text(r.body_html);
  if length(plain) < 20 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if r.kind = 'project_completion' and r.project_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;

  update public.written_reports
    set status = 'submitted',
        submitted_at = timezone('utc', now()),
        current_version = current_version + 1,
        updated_at = timezone('utc', now()),
        revision_reason = ''
    where id = r.id
    returning * into r;

  perform public._snapshot_written_report(r, 'submitted');
  insert into public.written_report_decisions (report_id, action, reason, actor_id)
  values (r.id, case when r.current_version > 2 then 'resubmit' else 'submit' end, '', auth.uid());
  perform public._notify_report_users(r, 'report.submitted', 'Тайлан илгээгдлээ: ' || left(r.title, 80));

  -- Completion report advances project only when not already in review.
  if r.kind = 'project_completion' then
    select status into p_status from public.projects where id = r.project_id;
    if p_status in ('in_progress', 'revision') then
      perform public.rpc_project_request_completion(r.project_id);
    elsif p_status is distinct from 'review' and p_status is distinct from 'done' then
      raise exception 'invalid_state' using errcode = 'P0001';
    end if;
  end if;

  return jsonb_build_object('id', r.id, 'status', r.status, 'current_version', r.current_version);
end;
$$;

revoke all on function public.rpc_report_submit(uuid) from public, anon;
grant execute on function public.rpc_report_submit(uuid) to authenticated;

create or replace function public.rpc_report_decide(
  p_report_id uuid,
  p_action text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  action text := lower(trim(coalesce(p_action, '')));
  role text := public.current_role();
begin
  select * into r from public.written_reports where id = p_report_id for update;
  if not found or r.organization_id <> public.current_org_id() or not public.can_view_written_report(r.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.author_id = auth.uid() and role <> 'super_admin' then
    raise exception 'self_approval' using errcode = '42501';
  end if;
  if r.status <> 'submitted' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  if r.kind = 'project_completion' then
    if not public.has_permission('project.approve') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  else
    if not public.has_permission('report.approve') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  if action = 'request_revision' or action = 'request-revision' then
    if trim(coalesce(p_reason, '')) = '' then
      raise exception 'validation' using errcode = '22023';
    end if;
    update public.written_reports
      set status = 'revision',
          revision_reason = left(trim(p_reason), 500),
          current_version = current_version + 1,
          updated_at = timezone('utc', now())
      where id = r.id
      returning * into r;
    perform public._snapshot_written_report(r, 'revision_requested');
    insert into public.written_report_decisions (report_id, action, reason, actor_id)
    values (r.id, 'request_revision', left(trim(p_reason), 500), auth.uid());
    perform public.admin_write_audit('report.request_revision', 'written_report', r.id, left(p_reason, 200));
    -- Keep project lifecycle in sync so manager resubmit can request completion again.
    if r.kind = 'project_completion' and r.project_id is not null
       and exists (
         select 1 from public.projects p
         where p.id = r.project_id and p.status = 'review' and not p.archived
       ) then
      perform public.rpc_project_request_revisions(r.project_id, left(trim(p_reason), 500));
    end if;
    perform public._notify_report_users(r, 'report.revision', 'Тайланд засвар шаардлагатай: ' || left(r.title, 80));
    return jsonb_build_object('id', r.id, 'status', r.status);
  end if;

  if action <> 'approve' then
    raise exception 'validation' using errcode = '22023';
  end if;

  update public.written_reports
    set status = 'approved',
        approved_at = timezone('utc', now()),
        approved_by_id = auth.uid(),
        published_to_management = true,
        current_version = current_version + 1,
        updated_at = timezone('utc', now())
    where id = r.id
    returning * into r;
  perform public._snapshot_written_report(r, 'approved');
  insert into public.written_report_decisions (report_id, action, reason, actor_id)
  values (r.id, 'approve', '', auth.uid());
  perform public.admin_write_audit('report.approve', 'written_report', r.id, r.title);

  if r.kind = 'project_completion' and r.project_id is not null then
    perform set_config('app.project_rpc', '1', true);
    update public.projects
      set status = 'done',
          completed_at = coalesce(completed_at, timezone('utc', now())),
          updated_at = timezone('utc', now())
      where id = r.project_id
        and organization_id = r.organization_id
        and not archived
        and status <> 'done';
  end if;

  perform public._notify_report_users(r, 'report.approved', 'Тайлан батлагдлаа: ' || left(r.title, 80));
  return jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'published_to_management', r.published_to_management,
    'project_id', r.project_id
  );
end;
$$;

revoke all on function public.rpc_report_decide(uuid, text, text) from public, anon;
grant execute on function public.rpc_report_decide(uuid, text, text) to authenticated;
