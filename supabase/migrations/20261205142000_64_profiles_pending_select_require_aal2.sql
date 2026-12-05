-- UP: AAL1 Super Admin must not REST-select pending applicant profiles (phones).
--     Triage stays on rpc_admin_control_board (SECURITY DEFINER; phone null at aal1).
-- DOWN: restore pending-applicant profiles SELECT for any Super Admin session.

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
for select to authenticated
using (
  id = auth.uid()
  or (public.is_manager() and public.organization_id_shared(id))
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
