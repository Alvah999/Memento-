-- UP: remaining Data API depth (project mutate, storage write, feedback, roster, brand PII)
-- DOWN: restore 08 policies (not recommended)

-- ---------------------------------------------------------------------------
-- Project mutations: no brand moves; archive = executive only
-- ---------------------------------------------------------------------------

create or replace function public.projects_enforce_mutations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.brand_id is distinct from old.brand_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if new.organization_id is distinct from old.organization_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if new.archived is distinct from old.archived
     and public.current_role() not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists projects_enforce_mutations on public.projects;
create trigger projects_enforce_mutations
  before update on public.projects
  for each row execute function public.projects_enforce_mutations();

drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated
  using (public.is_manager() and public.can_view_project(id))
  with check (public.is_manager() and public.can_view_project(id));
-- brand_id / organization_id / archived mutations are blocked in projects_enforce_mutations
-- (Django has no free-form PATCH; archive is super_admin/ceo only).

-- ---------------------------------------------------------------------------
-- Storage write ACL
-- ---------------------------------------------------------------------------

create or replace function public.can_write_attachment(a_id uuid)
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
        a.uploaded_by_id = auth.uid()
        or (
          public.is_manager()
          and (
            (a.brand_id is not null and public.can_manage_brand(a.brand_id))
            or (a.project_id is not null and public.can_view_project(a.project_id) and public.can_manage_brand(
              (select p.brand_id from public.projects p where p.id = a.project_id)
            ))
            or (a.project_id is not null and public.can_view_project(a.project_id) and public.current_role() in ('super_admin', 'ceo'))
          )
        )
      )
  );
$$;

revoke all on function public.can_write_attachment(uuid) from public;
grant execute on function public.can_write_attachment(uuid) to authenticated;

drop policy if exists materials_insert on storage.objects;
create policy materials_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = public.current_org_id()::text
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_write_attachment(((storage.foldername(name))[2])::uuid)
  );

-- ---------------------------------------------------------------------------
-- Client feedback + shares: attachment ACL (no org-wide manager short-circuit)
-- ---------------------------------------------------------------------------

drop policy if exists client_feedback_select on public.client_feedback;
create policy client_feedback_select on public.client_feedback for select to authenticated
  using (
    (author_id = auth.uid() and public.can_read_attachment(attachment_id))
    or (public.is_manager() and public.can_read_attachment(attachment_id))
  );

drop policy if exists attachment_shares_select on public.attachment_shares;
create policy attachment_shares_select on public.attachment_shares for select to authenticated
  using (
    user_id = auth.uid()
    or public.can_read_attachment(attachment_id)
  );

-- ---------------------------------------------------------------------------
-- Profiles / memberships: employees cannot enumerate clients
-- ---------------------------------------------------------------------------

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or (
      public.is_manager()
      and public.organization_id_shared(id)
    )
    or (
      public.current_role() = 'employee'
      and public.organization_id_shared(id)
      and exists (
        select 1 from public.memberships m
        where m.user_id = profiles.id
          and m.organization_id = public.current_org_id()
          and m.status = 'active'
          and m.role <> 'client'
      )
    )
  );

drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      user_id = auth.uid()
      or public.is_manager()
      or (public.current_role() = 'employee' and role <> 'client')
    )
  );

-- ---------------------------------------------------------------------------
-- Roster tables: brand/project scoped
-- ---------------------------------------------------------------------------

drop policy if exists brand_members_select on public.brand_members;
create policy brand_members_select on public.brand_members for select to authenticated
  using (
    public.current_role() in ('super_admin', 'ceo')
    or public.can_manage_brand(brand_id)
  );

drop policy if exists project_members_select on public.project_members;
create policy project_members_select on public.project_members for select to authenticated
  using (public.is_internal() and public.can_view_project(project_id));

-- ---------------------------------------------------------------------------
-- Brand contact PII: column privileges (Django reveal parity)
-- ---------------------------------------------------------------------------

revoke select on table public.brands from authenticated;
grant select (
  id,
  organization_id,
  name,
  description,
  status,
  color,
  primary_manager_id,
  created_by_id,
  created_at,
  updated_at
) on table public.brands to authenticated;

-- Managers/executives read contacts via SECURITY DEFINER RPC (not raw columns).
create or replace function public.rpc_brand_contacts(p_brand_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  b public.brands%rowtype;
begin
  if not (
    public.current_role() in ('super_admin', 'ceo')
    or public.can_manage_brand(p_brand_id)
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into b from public.brands where id = p_brand_id and organization_id = public.current_org_id();
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', b.id,
    'client_name', b.client_name,
    'contact_email', b.contact_email,
    'contact_phone', b.contact_phone
  );
end;
$$;

revoke all on function public.rpc_brand_contacts(uuid) from public;
grant execute on function public.rpc_brand_contacts(uuid) to authenticated;
