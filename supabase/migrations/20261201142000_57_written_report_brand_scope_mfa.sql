-- UP: brand-scope unscoped work reports for managers; MFA on rpc_report_decide

create or replace function public.can_view_written_report(p_report_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  role text := public.current_role();
begin
  select * into r from public.written_reports where id = p_report_id;
  if not found or r.organization_id <> public.current_org_id() then
    return false;
  end if;
  if role = 'super_admin' or role = 'ceo' then
    return true;
  end if;
  if r.author_id = auth.uid() then
    return true;
  end if;
  -- Drafts are private to the author (and executives above).
  if r.status = 'draft' then
    return false;
  end if;
  if role = 'manager' then
    if r.project_id is not null then
      return public.can_view_project(r.project_id);
    end if;
    -- Unscoped work reports: only when the author belongs to a brand this manager manages.
    if not public.has_permission('report.approve') then
      return false;
    end if;
    return exists (
      select 1
      from public.project_members pm
      join public.projects p on p.id = pm.project_id
      where pm.user_id = r.author_id
        and p.organization_id = r.organization_id
        and public.can_manage_brand(p.brand_id)
    ) or exists (
      select 1
      from public.brand_members bm
      join public.brands b on b.id = bm.brand_id
      where bm.user_id = r.author_id
        and b.organization_id = r.organization_id
        and public.can_manage_brand(b.id)
    ) or exists (
      select 1
      from public.brands b
      where b.primary_manager_id = r.author_id
        and b.organization_id = r.organization_id
        and public.can_manage_brand(b.id)
    );
  end if;
  return false;
end;
$$;

revoke all on function public.can_view_written_report(uuid) from public, anon;
grant execute on function public.can_view_written_report(uuid) to authenticated;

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
  perform public.require_privileged_mfa();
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

  -- Complete the project first so open-task / review gates block a bad approval.
  if r.kind = 'project_completion' and r.project_id is not null then
    perform public.rpc_project_complete(r.project_id);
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
