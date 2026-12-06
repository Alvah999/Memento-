-- UP: AAL1 Super Admin / CEO must not PostgREST-select org directory PII.
--     Managers retain organization_id_shared SELECT; exec roles need aal2.
--     Pending-applicant SELECT remains Super Admin aal2 only.
-- DOWN: restore is_manager() branch without aal gate (not recommended).

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
for select to authenticated
using (
  id = auth.uid()
  or (
    public.current_role() = 'manager'
    and public.organization_id_shared(id)
  )
  or (
    public.current_role() in ('super_admin', 'ceo')
    and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and public.organization_id_shared(id)
  )
  or (
    public.current_role() = 'employee'
    and public.organization_id_shared(id)
    and exists (
      select 1
      from public.memberships m
      where m.user_id = profiles.id
        and m.organization_id = public.current_org_id()
        and m.status = 'active'
        and m.role <> 'client'
    )
  )
  or (
    public.current_role() = 'super_admin'
    and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and exists (
      select 1
      from public.registration_requests rr
      where rr.user_id = profiles.id
        and rr.organization_id = public.current_org_id()
        and rr.status = 'pending'
    )
  )
);
