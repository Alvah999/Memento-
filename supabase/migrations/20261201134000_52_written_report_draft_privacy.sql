-- UP: hide other authors' drafts from managers; attachments already RPC-only (mig 50)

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
    return public.has_permission('report.approve');
  end if;
  return false;
end;
$$;

revoke all on function public.can_view_written_report(uuid) from public, anon;
grant execute on function public.can_view_written_report(uuid) to authenticated;

-- Defense in depth: ensure attachment junction remains RPC-only.
revoke insert, update, delete on table public.written_report_attachments from authenticated;
grant select on table public.written_report_attachments to authenticated;
drop policy if exists written_report_attachments_write on public.written_report_attachments;
