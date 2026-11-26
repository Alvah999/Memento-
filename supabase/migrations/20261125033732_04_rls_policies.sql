-- UP: enable RLS + baseline policies (org isolation)
-- DOWN: drop policies; disable RLS
-- anon has no table privileges

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

create or replace function public.organization_id_shared(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships a
    join public.memberships b on a.organization_id = b.organization_id
    where a.user_id = auth.uid() and a.status = 'active'
      and b.user_id = target and b.status = 'active'
  );
$$;
grant execute on function public.organization_id_shared(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','organizations','memberships','registration_requests','departments',
    'employee_profiles','teams','team_members','brands','brand_members','client_brands',
    'projects','project_members','tasks','task_contributors','checklist_items','comments',
    'approvals','attachments','attachment_shares','conversations','messages','read_cursors',
    'calendar_events','notifications','project_finances','ledger_entries','client_feedback',
    'audit_logs','holidays','backup_records','login_attempts'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create policy profiles_select_self on public.profiles for select to authenticated
  using (id = auth.uid() or public.organization_id_shared(id));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy organizations_select on public.organizations for select to authenticated
  using (id = public.current_org_id());
create policy organizations_update on public.organizations for update to authenticated
  using (id = public.current_org_id() and public.current_role() in ('super_admin', 'ceo'));

create policy memberships_select on public.memberships for select to authenticated
  using (organization_id = public.current_org_id());

create policy registration_select on public.registration_requests for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (user_id = auth.uid() or public.current_role() = 'super_admin')
  );

create policy departments_all on public.departments for all to authenticated
  using (organization_id = public.current_org_id())
  with check (organization_id = public.current_org_id() and public.is_manager());

create policy employee_profiles_select on public.employee_profiles for select to authenticated
  using (organization_id = public.current_org_id());

create policy teams_select on public.teams for select to authenticated
  using (organization_id = public.current_org_id());
create policy team_members_select on public.team_members for select to authenticated
  using (exists (
    select 1 from public.teams t where t.id = team_id and t.organization_id = public.current_org_id()
  ));

create policy brands_select on public.brands for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() in ('super_admin', 'ceo', 'manager')
      or primary_manager_id = auth.uid()
      or exists (select 1 from public.brand_members bm where bm.brand_id = brands.id and bm.user_id = auth.uid())
      or exists (select 1 from public.client_brands cb where cb.brand_id = brands.id and cb.user_id = auth.uid())
      or exists (
        select 1 from public.projects p
        join public.project_members pm on pm.project_id = p.id
        where p.brand_id = brands.id and pm.user_id = auth.uid()
      )
    )
  );
create policy brands_insert on public.brands for insert to authenticated
  with check (organization_id = public.current_org_id() and public.current_role() in ('super_admin', 'ceo'));
create policy brands_update on public.brands for update to authenticated
  using (organization_id = public.current_org_id() and public.current_role() in ('super_admin', 'ceo', 'manager'));

create policy brand_members_select on public.brand_members for select to authenticated
  using (exists (select 1 from public.brands b where b.id = brand_id and b.organization_id = public.current_org_id()));
create policy client_brands_select on public.client_brands for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.brands b where b.id = brand_id and b.organization_id = public.current_org_id() and public.is_manager())
  );

create policy projects_select on public.projects for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() in ('super_admin', 'ceo', 'manager')
      or exists (select 1 from public.project_members pm where pm.project_id = projects.id and pm.user_id = auth.uid())
    )
  );
create policy projects_insert on public.projects for insert to authenticated
  with check (organization_id = public.current_org_id() and public.is_manager());
create policy projects_update on public.projects for update to authenticated
  using (organization_id = public.current_org_id() and public.is_manager());

create policy project_members_select on public.project_members for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id()));

create policy tasks_select on public.tasks for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id()));
create policy tasks_mutate on public.tasks for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id()))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id()));

create policy task_contributors_all on public.task_contributors for all to authenticated
  using (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ))
  with check (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ));

create policy checklist_all on public.checklist_items for all to authenticated
  using (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ))
  with check (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ));

create policy comments_all on public.comments for all to authenticated
  using (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ))
  with check (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ));

create policy approvals_select on public.approvals for select to authenticated
  using (exists (
    select 1 from public.tasks t join public.projects p on p.id = t.project_id
    where t.id = task_id and p.organization_id = public.current_org_id()
  ));

create policy attachments_select on public.attachments for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.is_manager()
      or uploaded_by_id = auth.uid()
      or exists (select 1 from public.attachment_shares s where s.attachment_id = id and s.user_id = auth.uid())
      or exists (select 1 from public.project_members pm where pm.project_id = attachments.project_id and pm.user_id = auth.uid())
    )
  );

create policy attachment_shares_select on public.attachment_shares for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.attachments a
      where a.id = attachment_id and a.organization_id = public.current_org_id() and public.is_manager()
    )
  );

create policy conversations_select on public.conversations for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id()));
create policy messages_select on public.messages for select to authenticated
  using (exists (
    select 1 from public.conversations c
    join public.projects p on p.id = c.project_id
    where c.id = conversation_id and p.organization_id = public.current_org_id()
  ));
create policy messages_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      join public.projects p on p.id = c.project_id
      where c.id = conversation_id and p.organization_id = public.current_org_id()
    )
  );

create policy read_cursors_all on public.read_cursors for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy calendar_select on public.calendar_events for select to authenticated
  using (organization_id = public.current_org_id());
create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = auth.uid());

create policy finances_select on public.project_finances for select to authenticated
  using (
    public.is_manager()
    and exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id())
  );
create policy ledger_select on public.ledger_entries for select to authenticated
  using (
    public.is_manager()
    and exists (select 1 from public.projects p where p.id = project_id and p.organization_id = public.current_org_id())
  );

create policy client_feedback_select on public.client_feedback for select to authenticated
  using (author_id = auth.uid() or public.is_manager());
create policy client_feedback_insert on public.client_feedback for insert to authenticated
  with check (author_id = auth.uid());

create policy audit_select on public.audit_logs for select to authenticated
  using (organization_id = public.current_org_id() and public.current_role() = 'super_admin');
create policy holidays_select on public.holidays for select to authenticated
  using (organization_id = public.current_org_id());
create policy backups_select on public.backup_records for select to authenticated
  using (organization_id = public.current_org_id() and public.current_role() = 'super_admin');

create policy login_attempts_deny on public.login_attempts for all to authenticated
  using (false) with check (false);
