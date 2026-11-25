-- UP: harden RLS / Storage / RPC grants (security + Bugbot review)
-- Aligns project visibility with Django project_detail_qs / brand_qs.
-- DOWN: restore prior policies from 04/05/06 (not recommended in production)

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.can_view_project(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_id
      and p.organization_id = public.current_org_id()
      and (
        public.current_role() in ('super_admin', 'ceo')
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = auth.uid()
        )
        or (
          public.current_role() = 'manager'
          and exists (
            select 1 from public.brands b
            where b.id = p.brand_id
              and (
                b.primary_manager_id = auth.uid()
                or exists (
                  select 1 from public.brand_members bm
                  where bm.brand_id = b.id and bm.user_id = auth.uid()
                )
              )
          )
        )
      )
  );
$$;

create or replace function public.is_internal()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role() in ('super_admin', 'ceo', 'manager', 'employee'), false);
$$;

create or replace function public.can_read_attachment(a_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.attachments a
    where a.id = a_id
      and a.organization_id = public.current_org_id()
      and (
        public.is_manager()
        or a.uploaded_by_id = auth.uid()
        or exists (
          select 1 from public.attachment_shares s
          where s.attachment_id = a.id and s.user_id = auth.uid()
        )
        or (a.project_id is not null and public.can_view_project(a.project_id))
      )
  );
$$;

-- Revoke PUBLIC execute on SECURITY DEFINER helpers/RPCs; authenticated only
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.current_membership()',
    'public.current_org_id()',
    'public.current_role()',
    'public.is_manager()',
    'public.require_privileged_mfa()',
    'public.organization_id_shared(uuid)',
    'public.can_view_project(uuid)',
    'public.is_internal()',
    'public.can_read_attachment(uuid)',
    'public.rpc_me()',
    'public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text)'
  ]
  loop
    execute format('revoke all on function %s from public', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Profiles / memberships / HR — hide staff PII from clients
-- ---------------------------------------------------------------------------

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or (public.is_internal() and public.organization_id_shared(id))
  );

drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (user_id = auth.uid() or public.is_internal())
  );

drop policy if exists employee_profiles_select on public.employee_profiles;
create policy employee_profiles_select on public.employee_profiles for select to authenticated
  using (organization_id = public.current_org_id() and public.is_internal());

drop policy if exists teams_select on public.teams;
create policy teams_select on public.teams for select to authenticated
  using (organization_id = public.current_org_id() and public.is_internal());

drop policy if exists team_members_select on public.team_members;
create policy team_members_select on public.team_members for select to authenticated
  using (
    public.is_internal()
    and exists (
      select 1 from public.teams t
      where t.id = team_id and t.organization_id = public.current_org_id()
    )
  );

drop policy if exists brand_members_select on public.brand_members;
create policy brand_members_select on public.brand_members for select to authenticated
  using (
    public.is_internal()
    and exists (
      select 1 from public.brands b
      where b.id = brand_id and b.organization_id = public.current_org_id()
    )
  );

drop policy if exists project_members_select on public.project_members;
create policy project_members_select on public.project_members for select to authenticated
  using (
    public.is_internal()
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.organization_id = public.current_org_id()
    )
  );

-- ---------------------------------------------------------------------------
-- Departments: split select vs mutate (managers only for DELETE)
-- ---------------------------------------------------------------------------

drop policy if exists departments_all on public.departments;
drop policy if exists departments_select on public.departments;
drop policy if exists departments_write on public.departments;
drop policy if exists departments_update on public.departments;
drop policy if exists departments_delete on public.departments;

create policy departments_select on public.departments for select to authenticated
  using (organization_id = public.current_org_id() and public.is_internal());
create policy departments_insert on public.departments for insert to authenticated
  with check (organization_id = public.current_org_id() and public.is_manager());
create policy departments_update on public.departments for update to authenticated
  using (organization_id = public.current_org_id() and public.is_manager())
  with check (organization_id = public.current_org_id() and public.is_manager());
create policy departments_delete on public.departments for delete to authenticated
  using (organization_id = public.current_org_id() and public.is_manager());

-- ---------------------------------------------------------------------------
-- Projects / tasks / chat — membership-scoped (not org-wide)
-- ---------------------------------------------------------------------------

drop policy if exists projects_select on public.projects;
create policy projects_select on public.projects for select to authenticated
  using (public.can_view_project(id));

drop policy if exists tasks_select on public.tasks;
drop policy if exists tasks_mutate on public.tasks;
drop policy if exists tasks_write on public.tasks;
drop policy if exists tasks_insert on public.tasks;
drop policy if exists tasks_update on public.tasks;
drop policy if exists tasks_delete on public.tasks;

create policy tasks_select on public.tasks for select to authenticated
  using (public.can_view_project(project_id));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.can_view_project(project_id) and public.is_manager());
create policy tasks_update on public.tasks for update to authenticated
  using (public.can_view_project(project_id))
  with check (public.can_view_project(project_id));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.can_view_project(project_id) and public.is_manager());

drop policy if exists task_contributors_all on public.task_contributors;
drop policy if exists task_contributors_select on public.task_contributors;
drop policy if exists task_contributors_write on public.task_contributors;
create policy task_contributors_select on public.task_contributors for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)));
create policy task_contributors_write on public.task_contributors for all to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id) and public.is_manager()))
  with check (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id) and public.is_manager()));

drop policy if exists checklist_all on public.checklist_items;
drop policy if exists checklist_select on public.checklist_items;
drop policy if exists checklist_write on public.checklist_items;
create policy checklist_select on public.checklist_items for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)));
create policy checklist_write on public.checklist_items for all to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)))
  with check (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)));

drop policy if exists comments_all on public.comments;
drop policy if exists comments_select on public.comments;
drop policy if exists comments_insert on public.comments;
create policy comments_select on public.comments for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)));
create policy comments_insert on public.comments for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id))
  );

drop policy if exists approvals_select on public.approvals;
create policy approvals_select on public.approvals for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id)));

drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations for select to authenticated
  using (public.can_view_project(project_id));

drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and public.can_view_project(c.project_id)
  ));
create policy messages_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and public.can_view_project(c.project_id)
    )
  );

drop policy if exists finances_select on public.project_finances;
create policy finances_select on public.project_finances for select to authenticated
  using (public.is_manager() and public.can_view_project(project_id));

drop policy if exists ledger_select on public.ledger_entries;
create policy ledger_select on public.ledger_entries for select to authenticated
  using (public.is_manager() and public.can_view_project(project_id));

-- ---------------------------------------------------------------------------
-- Client feedback: share + org scoped
-- ---------------------------------------------------------------------------

drop policy if exists client_feedback_select on public.client_feedback;
drop policy if exists client_feedback_insert on public.client_feedback;
create policy client_feedback_select on public.client_feedback for select to authenticated
  using (
    (author_id = auth.uid() and public.can_read_attachment(attachment_id))
    or (public.is_manager() and exists (
      select 1 from public.attachments a
      where a.id = attachment_id and a.organization_id = public.current_org_id()
    ))
  );
create policy client_feedback_insert on public.client_feedback for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.attachment_shares s
      join public.attachments a on a.id = s.attachment_id
      where s.attachment_id = client_feedback.attachment_id
        and s.user_id = auth.uid()
        and a.organization_id = public.current_org_id()
    )
  );

-- ---------------------------------------------------------------------------
-- Storage: attachment ACL (path = {org_id}/{attachment_id}/{filename})
-- ---------------------------------------------------------------------------

drop policy if exists materials_read on storage.objects;
create policy materials_read on storage.objects for select to authenticated
  using (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_read_attachment(((storage.foldername(name))[2])::uuid)
  );

-- ---------------------------------------------------------------------------
-- Finance RPC: brand-scoped like Django FinanceMutationView
-- ---------------------------------------------------------------------------

create or replace function public.rpc_post_ledger(
  p_project_id uuid,
  p_kind public.ledger_kind,
  p_amount numeric,
  p_happened_on date,
  p_category text default '',
  p_note text default '',
  p_idempotency_key text default null
)
returns public.ledger_entries
language plpgsql security definer set search_path = public as $$
declare
  row public.ledger_entries;
begin
  perform public.require_privileged_mfa();
  if not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  -- Managers may only post ledger on projects they can view (brand membership).
  if not public.can_view_project(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_idempotency_key is not null and p_idempotency_key <> '' then
    select * into row from public.ledger_entries
    where project_id = p_project_id and idempotency_key = p_idempotency_key;
    if found then
      return row;
    end if;
  end if;
  insert into public.ledger_entries (
    project_id, kind, amount, happened_on, category, note, idempotency_key, created_by_id
  ) values (
    p_project_id, p_kind, round(p_amount, 2), p_happened_on, coalesce(p_category, ''),
    coalesce(p_note, ''), nullif(p_idempotency_key, ''), auth.uid()
  )
  returning * into row;
  return row;
end;
$$;

revoke all on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) from public;
grant execute on function public.rpc_post_ledger(uuid, public.ledger_kind, numeric, date, text, text, text) to authenticated;
