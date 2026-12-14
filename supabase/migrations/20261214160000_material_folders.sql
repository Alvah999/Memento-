-- Additive Materials folders (brand-scoped; optional project link). Finance bucket untouched.

create table if not exists public.material_folders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  name text not null,
  archived boolean not null default false,
  created_by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint material_folders_name_len check (char_length(trim(name)) between 1 and 120)
);

create index if not exists material_folders_brand_idx
  on public.material_folders (brand_id, archived, name);
create index if not exists material_folders_project_idx
  on public.material_folders (project_id)
  where project_id is not null;

alter table public.attachments
  add column if not exists folder_id uuid references public.material_folders(id) on delete set null;

create index if not exists attachments_folder_idx
  on public.attachments (folder_id)
  where folder_id is not null;

alter table public.material_folders enable row level security;
revoke all on table public.material_folders from public, anon;
grant select on table public.material_folders to authenticated;

drop policy if exists material_folders_select on public.material_folders;
create policy material_folders_select on public.material_folders for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.is_internal()
    and public.can_view_brand(brand_id)
    and (project_id is null or public.can_view_project(project_id))
  );

create or replace function public.rpc_list_material_folders(p_brand_id uuid default null)
returns table (
  id uuid,
  name text,
  brand_id uuid,
  project_id uuid,
  archived boolean,
  file_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select f.id, f.name, f.brand_id, f.project_id, f.archived,
           (select count(*) from public.attachments a
            where a.folder_id = f.id and coalesce(a.archived, false) = false)::bigint
    from public.material_folders f
    where f.organization_id = public.current_org_id()
      and not f.archived
      and public.can_view_brand(f.brand_id)
      and (p_brand_id is null or f.brand_id = p_brand_id)
      and (f.project_id is null or public.can_view_project(f.project_id))
    order by f.name, f.id;
end;
$$;

create or replace function public.rpc_create_material_folder(
  p_brand_id uuid,
  p_name text,
  p_project_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  nm text := trim(coalesce(p_name, ''));
  row public.material_folders;
begin
  if not public.is_internal() or not public.can_view_brand(p_brand_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.current_role() not in ('super_admin', 'ceo', 'manager') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(nm) < 1 then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_project_id is not null then
    if not public.can_view_project(p_project_id)
       or not exists (
         select 1 from public.projects p
         where p.id = p_project_id and p.brand_id = p_brand_id and not p.archived
       ) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  insert into public.material_folders (organization_id, brand_id, project_id, name, created_by_id)
  values (org, p_brand_id, p_project_id, nm, auth.uid())
  returning * into row;
  return jsonb_build_object('id', row.id, 'name', row.name);
end;
$$;

create or replace function public.rpc_rename_material_folder(p_folder_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.material_folders;
  nm text := trim(coalesce(p_name, ''));
begin
  select * into row from public.material_folders where id = p_folder_id for update;
  if not found or row.archived or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.can_view_brand(row.brand_id)
     or public.current_role() not in ('super_admin', 'ceo', 'manager') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(nm) < 1 then
    raise exception 'validation' using errcode = '22023';
  end if;
  update public.material_folders
    set name = nm, updated_at = timezone('utc', now())
    where id = row.id
    returning * into row;
  return jsonb_build_object('id', row.id, 'name', row.name);
end;
$$;

create or replace function public.rpc_archive_material_folder(p_folder_id uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.material_folders;
begin
  select * into row from public.material_folders where id = p_folder_id for update;
  if not found or row.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.can_view_brand(row.brand_id)
     or public.current_role() not in ('super_admin', 'ceo', 'manager') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.material_folders
    set archived = coalesce(p_archived, true), updated_at = timezone('utc', now())
    where id = row.id
    returning * into row;
  return jsonb_build_object('id', row.id, 'archived', row.archived);
end;
$$;

create or replace function public.rpc_move_attachment(
  p_attachment_id uuid,
  p_folder_id uuid default null,
  p_project_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  att public.attachments;
  folder public.material_folders;
  next_project uuid;
  next_brand uuid;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into att from public.attachments where id = p_attachment_id for update;
  if not found or att.organization_id <> public.current_org_id() or coalesce(att.archived, false) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.can_read_attachment(att.id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.current_role() not in ('super_admin', 'ceo', 'manager')
     and att.uploaded_by_id is distinct from auth.uid() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  next_project := coalesce(p_project_id, att.project_id);
  next_brand := att.brand_id;

  if p_folder_id is not null then
    select * into folder from public.material_folders where id = p_folder_id;
    if not found or folder.archived or folder.organization_id <> public.current_org_id() then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    if not public.can_view_brand(folder.brand_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    next_brand := folder.brand_id;
    next_project := coalesce(folder.project_id, p_project_id, att.project_id);
  end if;

  if next_project is not null and not public.can_view_project(next_project) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.attachments
    set folder_id = p_folder_id,
        project_id = next_project,
        brand_id = coalesce(next_brand, brand_id)
    where id = att.id;

  return jsonb_build_object('id', att.id, 'folder_id', p_folder_id, 'project_id', next_project);
end;
$$;

revoke all on function public.rpc_list_material_folders(uuid) from public, anon;
grant execute on function public.rpc_list_material_folders(uuid) to authenticated;
revoke all on function public.rpc_create_material_folder(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_create_material_folder(uuid, text, uuid) to authenticated;
revoke all on function public.rpc_rename_material_folder(uuid, text) from public, anon;
grant execute on function public.rpc_rename_material_folder(uuid, text) to authenticated;
revoke all on function public.rpc_archive_material_folder(uuid, boolean) from public, anon;
grant execute on function public.rpc_archive_material_folder(uuid, boolean) to authenticated;
revoke all on function public.rpc_move_attachment(uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_move_attachment(uuid, uuid, uuid) to authenticated;
