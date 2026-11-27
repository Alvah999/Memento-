-- Allow manager brand/project membership mutations; auto-create project conversations.
-- Acceptance workflows require these policies (grants alone are insufficient).

-- Managers (and privileged roles) may create brands in their org
drop policy if exists brands_insert on public.brands;
create policy brands_insert on public.brands for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.is_manager()
  );

-- Brand membership writes
drop policy if exists brand_members_insert on public.brand_members;
create policy brand_members_insert on public.brand_members for insert to authenticated
  with check (
    public.current_role() in ('super_admin', 'ceo')
    or public.can_manage_brand(brand_id)
    or (user_id = auth.uid() and public.is_manager())
  );

drop policy if exists brand_members_delete on public.brand_members;
create policy brand_members_delete on public.brand_members for delete to authenticated
  using (
    public.current_role() in ('super_admin', 'ceo')
    or public.can_manage_brand(brand_id)
  );

-- Project membership writes
drop policy if exists project_members_insert on public.project_members;
create policy project_members_insert on public.project_members for insert to authenticated
  with check (
    public.is_manager()
    and public.can_view_project(project_id)
  );

-- During project create, can_view_project may not yet see the row for the inserter
-- until members exist — allow insert when caller can manage the project's brand.
drop policy if exists project_members_insert on public.project_members;
create policy project_members_insert on public.project_members for insert to authenticated
  with check (
    public.is_manager()
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and p.organization_id = public.current_org_id()
        and (
          public.current_role() in ('super_admin', 'ceo')
          or public.can_manage_brand(p.brand_id)
        )
    )
  );

drop policy if exists project_members_delete on public.project_members;
create policy project_members_delete on public.project_members for delete to authenticated
  using (
    public.is_manager()
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and (
          public.current_role() in ('super_admin', 'ceo')
          or public.can_manage_brand(p.brand_id)
        )
    )
  );

-- Conversations: select already exists; allow create/ensure for visible projects
drop policy if exists conversations_insert on public.conversations;
create policy conversations_insert on public.conversations for insert to authenticated
  with check (public.can_view_project(project_id) and public.is_internal());

-- Auto-create conversation when a project is created
create or replace function public.tg_project_ensure_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
begin
  insert into public.conversations (project_id)
  values (new.id)
  on conflict (project_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_project_ensure_conversation on public.projects;
create trigger trg_project_ensure_conversation
  after insert on public.projects
  for each row execute function public.tg_project_ensure_conversation();

revoke all on function public.tg_project_ensure_conversation() from public, anon;
