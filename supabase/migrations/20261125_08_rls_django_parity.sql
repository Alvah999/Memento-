-- UP: Django access.py / API parity for manager brand scope, task mutations, calendar, HR
-- DOWN: restore 07 policies (not recommended)

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.can_manage_brand(b_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.brands b
    where b.id = b_id
      and b.organization_id = public.current_org_id()
      and (
        public.current_role() in ('super_admin', 'ceo')
        or (
          public.current_role() = 'manager'
          and (
            b.primary_manager_id = auth.uid()
            or exists (
              select 1 from public.brand_members bm
              where bm.brand_id = b.id and bm.user_id = auth.uid()
            )
          )
        )
      )
  );
$$;

create or replace function public.is_task_assignee(t_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.tasks t
    where t.id = t_id
      and (
        t.primary_assignee_id = auth.uid()
        or exists (
          select 1 from public.task_contributors tc
          where tc.task_id = t.id and tc.user_id = auth.uid()
        )
      )
  );
$$;

-- Attachments: match Django _visible_attachment (no org-wide manager short-circuit)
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
        public.current_role() in ('super_admin', 'ceo')
        or a.uploaded_by_id = auth.uid()
        or exists (
          select 1 from public.attachment_shares s
          where s.attachment_id = a.id and s.user_id = auth.uid()
        )
        or (a.project_id is not null and public.can_view_project(a.project_id))
        or (
          public.current_role() = 'manager'
          and a.brand_id is not null
          and public.can_manage_brand(a.brand_id)
        )
      )
  );
$$;

-- Employees may only change description via direct table UPDATE (status via RPCs later)
create or replace function public.tasks_enforce_employee_patch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_role() = 'employee' then
    if new.status is distinct from old.status
       or new.primary_assignee_id is distinct from old.primary_assignee_id
       or new.title is distinct from old.title
       or new.priority is distinct from old.priority
       or new.due_date is distinct from old.due_date
       or new.start_date is distinct from old.start_date
       or new.estimated_hours is distinct from old.estimated_hours
       or new.project_id is distinct from old.project_id
       or new.parent_id is distinct from old.parent_id
       or coalesce(new.archived, false) is distinct from coalesce(old.archived, false)
    then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_enforce_employee_patch on public.tasks;
create trigger tasks_enforce_employee_patch
  before update on public.tasks
  for each row execute function public.tasks_enforce_employee_patch();

revoke all on function public.can_manage_brand(uuid) from public;
revoke all on function public.is_task_assignee(uuid) from public;
revoke all on function public.can_read_attachment(uuid) from public;
grant execute on function public.can_manage_brand(uuid) to authenticated;
grant execute on function public.is_task_assignee(uuid) to authenticated;
grant execute on function public.can_read_attachment(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Brands: managers only their brands
-- ---------------------------------------------------------------------------

drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() in ('super_admin', 'ceo')
      or public.can_manage_brand(id)
      or exists (select 1 from public.brand_members bm where bm.brand_id = brands.id and bm.user_id = auth.uid())
      or exists (select 1 from public.client_brands cb where cb.brand_id = brands.id and cb.user_id = auth.uid())
      or exists (
        select 1 from public.projects p
        join public.project_members pm on pm.project_id = p.id
        where p.brand_id = brands.id and pm.user_id = auth.uid()
      )
    )
  );

drop policy if exists brands_update on public.brands;
create policy brands_update on public.brands for update to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() in ('super_admin', 'ceo')
      or public.can_manage_brand(id)
    )
  )
  with check (
    organization_id = public.current_org_id()
    and (
      public.current_role() in ('super_admin', 'ceo')
      or public.can_manage_brand(id)
    )
  );

-- ---------------------------------------------------------------------------
-- Projects: brand-scoped writes
-- ---------------------------------------------------------------------------

drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_manager()
    and public.can_manage_brand(brand_id)
  );

drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated
  using (public.is_manager() and public.can_view_project(id))
  with check (public.is_manager() and public.can_view_project(id));

-- ---------------------------------------------------------------------------
-- Attachments SELECT
-- ---------------------------------------------------------------------------

drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments for select to authenticated
  using (public.can_read_attachment(id));

-- ---------------------------------------------------------------------------
-- Tasks / checklists: assignee or manager; employee column guard via trigger
-- ---------------------------------------------------------------------------

drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (
    public.can_view_project(project_id)
    and (
      public.is_manager()
      or (public.current_role() = 'employee' and public.is_task_assignee(id))
    )
  )
  with check (
    public.can_view_project(project_id)
    and (
      public.is_manager()
      or (public.current_role() = 'employee' and public.is_task_assignee(id))
    )
  );

drop policy if exists checklist_write on public.checklist_items;
create policy checklist_write on public.checklist_items for all to authenticated
  using (
    exists (
      select 1 from public.tasks t
      where t.id = task_id
        and public.can_view_project(t.project_id)
        and (public.is_manager() or public.is_task_assignee(t.id))
    )
  )
  with check (
    exists (
      select 1 from public.tasks t
      where t.id = task_id
        and public.can_view_project(t.project_id)
        and (public.is_manager() or public.is_task_assignee(t.id))
    )
  );

-- ---------------------------------------------------------------------------
-- Calendar: internal only; project events scoped like Django CalendarView
-- ---------------------------------------------------------------------------

drop policy if exists calendar_select on public.calendar_events;
create policy calendar_select on public.calendar_events for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_internal()
    and (project_id is null or public.can_view_project(project_id))
  );

-- ---------------------------------------------------------------------------
-- Employee profiles: self for employees; managers see org
-- ---------------------------------------------------------------------------

drop policy if exists employee_profiles_select on public.employee_profiles;
create policy employee_profiles_select on public.employee_profiles for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      user_id = auth.uid()
      or public.is_manager()
    )
  );
