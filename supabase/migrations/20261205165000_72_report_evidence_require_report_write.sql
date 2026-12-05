-- UP: Evidence link/unlink require has_permission('report.write') like save/submit.
-- DOWN: author/super_admin only (not recommended).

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
  if not public.can_read_attachment(p_attachment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into a from public.attachments where id = p_attachment_id and organization_id = r.organization_id for update;
  if not found or coalesce(a.archived, false) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if r.project_id is not null then
    perform public.assert_attachment_linkable(a.id, r.project_id);
    update public.attachments
    set
      project_id = coalesce(project_id, r.project_id),
      brand_id = coalesce(brand_id, (select brand_id from public.projects where id = r.project_id))
    where id = a.id;
  else
    if a.project_id is not null or a.brand_id is not null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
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
  delete from public.written_report_attachments
  where report_id = r.id and attachment_id = p_attachment_id;
  return jsonb_build_object('report_id', r.id, 'attachment_id', p_attachment_id, 'unlinked', true);
end;
$$;

revoke all on function public.rpc_report_unlink_attachment(uuid, uuid) from public, anon;
grant execute on function public.rpc_report_unlink_attachment(uuid, uuid) to authenticated;
