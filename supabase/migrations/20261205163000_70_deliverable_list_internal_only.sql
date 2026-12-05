-- UP: Match Django DeliverableSubmissionListView — internal roles only.
-- DOWN: remove is_internal() gate (not recommended).

create or replace function public.rpc_list_deliverable_submissions(
  p_project_id uuid default null,
  p_task_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_data order by version_number desc)
    from (
      select jsonb_build_object(
        'id', d.id,
        'kind', d.kind,
        'project_id', d.project_id,
        'task_id', d.task_id,
        'approval_id', d.approval_id,
        'version_number', d.version_number,
        'note', d.note,
        'created_by_id', d.created_by_id,
        'created_at', d.created_at,
        'attachments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'attachment_id', a.id,
            'name', a.name,
            'kind', a.kind,
            'mime', a.mime,
            'size', a.size,
            'version', a.version
          ) order by a.name)
          from public.deliverable_submission_attachments l
          join public.attachments a on a.id = l.attachment_id
          where l.submission_id = d.id
            and coalesce(a.archived, false) = false
        ), '[]'::jsonb)
      ) as row_data,
      d.version_number
      from public.deliverable_submissions d
      where d.organization_id = public.current_org_id()
        and public.can_view_project(d.project_id)
        and (p_project_id is null or d.project_id = p_project_id)
        and (p_task_id is null or d.task_id = p_task_id)
    ) q
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_list_deliverable_submissions(uuid, uuid) from public, anon;
grant execute on function public.rpc_list_deliverable_submissions(uuid, uuid) to authenticated;
