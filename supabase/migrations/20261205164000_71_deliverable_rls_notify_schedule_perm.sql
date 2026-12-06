-- UP: Internal-only deliverable RLS; unscoped report notify exec-only;
--     completion writes use has_permission('project.schedule.update') only.
-- DOWN: not recommended.

create or replace function public.can_view_deliverable_submission(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.deliverable_submissions d
    where d.id = p_id
      and d.organization_id = public.current_org_id()
      and public.is_internal()
      and public.can_view_project(d.project_id)
  );
$$;

revoke all on function public.can_view_deliverable_submission(uuid) from public, anon;
grant execute on function public.can_view_deliverable_submission(uuid) to authenticated;

create or replace function public._notify_report_users(
  p_report public.written_reports,
  p_kind text,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  url text := '/reports?report=' || p_report.id::text;
begin
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  values (p_report.author_id, p_kind, p_message, url, p_kind || ':' || p_report.id::text || ':' || extract(epoch from now())::text);

  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select m.user_id, p_kind, p_message, url, p_kind || ':' || p_report.id::text || ':' || m.user_id::text || ':' || extract(epoch from now())::text
  from public.memberships m
  where m.organization_id = p_report.organization_id
    and m.status = 'active'
    and m.user_id <> p_report.author_id
    and (
      -- Unscoped work reports: exec only (match can_view_written_report after mig 69).
      (p_report.project_id is null and m.role in ('super_admin', 'ceo'))
      or (
        p_report.project_id is not null
        and m.role in ('super_admin', 'ceo', 'manager')
        and (
          m.role in ('super_admin', 'ceo')
          or exists (
            select 1 from public.project_members pm
            where pm.project_id = p_report.project_id and pm.user_id = m.user_id
          )
          or exists (
            select 1 from public.projects p
            join public.brands b on b.id = p.brand_id
            where p.id = p_report.project_id
              and (b.primary_manager_id = m.user_id or p.primary_manager_id = m.user_id)
          )
        )
      )
    );
end;
$$;

revoke all on function public._notify_report_users(public.written_reports, text, text) from public, anon, authenticated;

create or replace function public.rpc_link_project_completion_files(
  p_project_id uuid,
  p_attachment_ids uuid[],
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  ver int;
  sid uuid;
  aid uuid;
begin
  if not public.has_permission('project.schedule.update') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.can_view_project(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(max(version_number), 0) + 1 into ver
  from public.deliverable_submissions
  where kind = 'project_completion' and project_id = p_project_id;

  insert into public.deliverable_submissions (
    organization_id, kind, project_id, version_number, note, created_by_id
  ) values (
    org, 'project_completion', p_project_id, ver, coalesce(trim(p_note), ''), auth.uid()
  ) returning id into sid;

  foreach aid in array coalesce(p_attachment_ids, '{}'::uuid[]) loop
    if not public.can_read_attachment(aid) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    perform public.assert_attachment_linkable(aid, p_project_id);
    update public.attachments
      set project_id = coalesce(project_id, p_project_id),
          brand_id = coalesce(brand_id, (select brand_id from public.projects where id = p_project_id)),
          version = greatest(version, ver)
      where id = aid and organization_id = org and not archived;
    insert into public.deliverable_submission_attachments (submission_id, attachment_id)
    values (sid, aid)
    on conflict do nothing;
  end loop;

  return jsonb_build_object('submission_id', sid, 'version_number', ver);
end;
$$;

revoke all on function public.rpc_link_project_completion_files(uuid, uuid[], text) from public, anon;
grant execute on function public.rpc_link_project_completion_files(uuid, uuid[], text) to authenticated;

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
  if kind = 'project_completion' and not public.has_permission('project.schedule.update') then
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
