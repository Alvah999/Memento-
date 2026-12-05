-- UP: Managers only see project-scoped non-draft reports (or own).
--     Unscoped work reports are author + ceo/super_admin only (no author-overlap).
-- DOWN: restore mig 57 author-overlap heuristic (not recommended).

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
    -- Unscoped work reports: managers must not infer brand from author links.
    return false;
  end if;
  return false;
end;
$$;

revoke all on function public.can_view_written_report(uuid) from public, anon;
grant execute on function public.can_view_written_report(uuid) to authenticated;
