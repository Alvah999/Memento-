-- UP: link/unlink supporting evidence files on written reports (never replace body)

create or replace function public.rpc_report_link_attachment(
  p_report_id uuid,
  p_attachment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  a public.attachments;
begin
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
  if not public.can_read_attachment(p_attachment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into a from public.attachments where id = p_attachment_id and organization_id = r.organization_id and not archived;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.written_report_attachments (report_id, attachment_id)
  values (r.id, a.id)
  on conflict do nothing;
  return jsonb_build_object('report_id', r.id, 'attachment_id', a.id, 'name', a.name);
end;
$$;

revoke all on function public.rpc_report_link_attachment(uuid, uuid) from public, anon;
grant execute on function public.rpc_report_link_attachment(uuid, uuid) to authenticated;

create or replace function public.rpc_report_unlink_attachment(
  p_report_id uuid,
  p_attachment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
begin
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
  delete from public.written_report_attachments
  where report_id = r.id and attachment_id = p_attachment_id;
  return jsonb_build_object('report_id', r.id, 'attachment_id', p_attachment_id, 'unlinked', true);
end;
$$;

revoke all on function public.rpc_report_unlink_attachment(uuid, uuid) from public, anon;
grant execute on function public.rpc_report_unlink_attachment(uuid, uuid) to authenticated;

create or replace function public.rpc_report_get(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  versions jsonb;
  attachments jsonb;
  decisions jsonb;
begin
  select * into r from public.written_reports where id = p_report_id;
  if not found or not public.can_view_written_report(r.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(jsonb_agg(row_to_json(v)::jsonb order by v.version_number desc), '[]'::jsonb)
  into versions
  from public.written_report_versions v where v.report_id = r.id;
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'attachment_id', a.attachment_id,
        'name', att.name,
        'kind', att.kind,
        'size', att.size
      )
      order by att.name
    ),
    '[]'::jsonb
  )
  into attachments
  from public.written_report_attachments a
  join public.attachments att on att.id = a.attachment_id
  where a.report_id = r.id;
  select coalesce(jsonb_agg(row_to_json(d)::jsonb order by d.created_at desc), '[]'::jsonb)
  into decisions
  from public.written_report_decisions d where d.report_id = r.id;
  return jsonb_build_object(
    'id', r.id,
    'kind', r.kind,
    'status', r.status,
    'title', r.title,
    'body_html', r.body_html,
    'body_doc', r.body_doc,
    'project_id', r.project_id,
    'task_id', r.task_id,
    'author_id', r.author_id,
    'current_version', r.current_version,
    'revision_reason', r.revision_reason,
    'submitted_at', r.submitted_at,
    'approved_at', r.approved_at,
    'approved_by_id', r.approved_by_id,
    'published_to_management', r.published_to_management,
    'updated_at', r.updated_at,
    'created_at', r.created_at,
    'versions', versions,
    'attachments', attachments,
    'decisions', decisions
  );
end;
$$;

revoke all on function public.rpc_report_get(uuid) from public, anon;
grant execute on function public.rpc_report_get(uuid) to authenticated;
