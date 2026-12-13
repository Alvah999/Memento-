-- Materials already uses archived to gate metadata and Storage. Track only
-- explicit Trash operations so historical archives are never restored blindly.
alter table public.attachments add column trashed_at timestamptz;
create index attachments_trash_org_time_idx
  on public.attachments (organization_id, trashed_at desc) where trashed_at is not null;
revoke delete on public.attachments from anon, authenticated;

create schema if not exists private;
create function private.can_manage_material_trash(a public.attachments)
returns boolean language sql stable set search_path = '' as $$
  select public.is_internal() and a.organization_id = public.current_org_id()
    and (a.brand_id is null or public.can_view_brand(a.brand_id))
    and (a.project_id is null or public.can_view_project(a.project_id))
    and (public.current_role() in ('super_admin', 'ceo')
      or a.uploaded_by_id = auth.uid()
      or (a.brand_id is not null and public.can_manage_brand(a.brand_id)))
$$;
revoke all on function private.can_manage_material_trash(public.attachments) from public;

-- Serialize dependency creation with the Trash transaction.
create function private.require_live_material_link()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.attachments where id = new.attachment_id and not archived for share;
  if not found then
    raise exception 'material_unavailable' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.require_live_material_link() from public;

create trigger trash_guard_message_material before insert or update of attachment_id on public.message_attachments
  for each row execute function private.require_live_material_link();
create trigger trash_guard_submission_material before insert or update of attachment_id on public.deliverable_submission_attachments
  for each row execute function private.require_live_material_link();
create trigger trash_guard_report_material before insert or update of attachment_id on public.written_report_attachments
  for each row execute function private.require_live_material_link();
create trigger trash_guard_shared_material before insert or update of attachment_id on public.attachment_shares
  for each row execute function private.require_live_material_link();
create trigger trash_guard_feedback_material before insert or update of attachment_id on public.client_feedback
  for each row execute function private.require_live_material_link();

create or replace function public.rpc_delete_attachment(p_attachment_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  att public.attachments;
begin
  perform public.require_privileged_mfa();
  select * into att from public.attachments
    where id = p_attachment_id and organization_id = public.current_org_id() for update;
  if not found or not coalesce(private.can_manage_material_trash(att), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if att.archived then return; end if;
  if att.task_id is not null
    or exists(select 1 from public.attachment_shares where attachment_id = att.id)
    or exists(select 1 from public.client_feedback where attachment_id = att.id)
    or exists(select 1 from public.message_attachments where attachment_id = att.id)
    or exists(select 1 from public.deliverable_submission_attachments where attachment_id = att.id)
    or exists(select 1 from public.written_report_attachments where attachment_id = att.id)
  then
    raise exception 'material_in_use' using errcode = '23514';
  end if;
  update public.attachments set archived = true, trashed_at = now() where id = att.id;
  insert into public.audit_logs(organization_id, actor_id, action, entity_type, entity_id, message)
    values (att.organization_id, auth.uid(), 'material_trashed', 'attachment', att.id, att.name);
end;
$$;

create function public.rpc_list_material_trash(p_brand_id uuid default null)
returns table(id uuid, name text, trashed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform public.require_privileged_mfa();
  return query select a.id, a.name, a.trashed_at
    from public.attachments a
    where a.organization_id = public.current_org_id() and a.archived and a.trashed_at is not null
      and (p_brand_id is null or a.brand_id = p_brand_id)
      and private.can_manage_material_trash(a)
    order by a.trashed_at desc, a.id;
end;
$$;

create function public.rpc_restore_material(p_attachment_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  att public.attachments;
begin
  perform public.require_privileged_mfa();
  select * into att from public.attachments
    where id = p_attachment_id and organization_id = public.current_org_id() for update;
  if not found or not coalesce(private.can_manage_material_trash(att), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not att.archived then return; end if;
  if att.trashed_at is null then raise exception 'material_unavailable' using errcode = '23514'; end if;
  if att.storage_path is not null and not exists (
    select 1 from storage.objects where bucket_id = 'materials' and name = att.storage_path
  ) then raise exception 'material_unavailable' using errcode = '23514'; end if;
  update public.attachments set archived = false, trashed_at = null where id = att.id;
  insert into public.audit_logs(organization_id, actor_id, action, entity_type, entity_id, message)
    values (att.organization_id, auth.uid(), 'material_restored', 'attachment', att.id, att.name);
end;
$$;

revoke all on function public.rpc_list_material_trash(uuid), public.rpc_restore_material(uuid) from public, anon;
grant execute on function public.rpc_list_material_trash(uuid), public.rpc_restore_material(uuid) to authenticated;

-- Failed uploads are not recoverable material. An already stored object uses Trash.
create function public.rpc_abandon_material_upload(p_attachment_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  att public.attachments;
begin
  if not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into att from public.attachments where id = p_attachment_id
    and organization_id = public.current_org_id() and uploaded_by_id = auth.uid() for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if att.archived or att.storage_path is null or exists (
    select 1 from storage.objects where bucket_id = 'materials' and name = att.storage_path
  ) then return; end if;
  update public.attachments set archived = true where id = att.id;
end;
$$;
revoke all on function public.rpc_abandon_material_upload(uuid) from public, anon;
grant execute on function public.rpc_abandon_material_upload(uuid) to authenticated;

-- Keep the existing admin table allowlist for unrelated records.
create or replace function public.rpc_admin_table_delete(p_table text, p_id uuid, p_confirm text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  org uuid := public.current_org_id();
  tbl text := lower(trim(coalesce(p_table, '')));
begin
  perform public.admin_require_super();
  if coalesce(p_confirm, '') <> 'DELETE' then
    raise exception 'confirmation_required' using errcode = 'P0001';
  end if;
  if tbl = 'holidays' then
    delete from public.holidays where id = p_id and organization_id = org;
  elsif tbl = 'notifications' then
    delete from public.notifications n using public.memberships m
    where n.id = p_id and n.recipient_id = m.user_id and m.organization_id = org;
  else
    raise exception 'forbidden_table' using errcode = '42501';
  end if;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform public.admin_write_audit('table_delete', tbl, p_id, '');
  return jsonb_build_object('ok', true, 'table', tbl, 'id', p_id);
end;
$$;

create or replace function public.rpc_search(p_q text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  q text := lower(left(trim(coalesce(p_q, '')), 120));
begin
  if not public.is_internal() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(q) < 2 then return '{"brands":[],"projects":[],"tasks":[]}'::jsonb; end if;
  return jsonb_build_object(
    'brands', coalesce((select jsonb_agg(x) from (
      select id, name from public.brands where strpos(lower(name), q) > 0 order by name, id limit 20
    ) x), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(x) from (
      select id, name from public.projects where strpos(lower(name), q) > 0 order by name, id limit 20
    ) x), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(x) from (
      select id, title as name from public.tasks where not archived and strpos(lower(title), q) > 0
      order by title, id limit 20
    ) x), '[]'::jsonb)
  );
end;
$$;

alter policy audit_select on public.audit_logs using (
  organization_id = public.current_org_id() and public.current_role() = 'super_admin'
    and (select auth.jwt() ->> 'aal') = 'aal2'
);
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

create function public.rpc_update_workspace_organization(p_name text, p_email text, p_phone text, p_address text)
returns public.organizations language plpgsql security definer set search_path = '' as $$
declare
  changed public.organizations;
begin
  perform public.require_privileged_mfa();
  if coalesce(public.current_role()::text, '') not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null or length(trim(p_name)) > 200
    or length(coalesce(p_email, '')) > 254 or length(coalesce(p_phone, '')) > 80
    or length(coalesce(p_address, '')) > 1000 then
    raise exception 'validation' using errcode = '22023';
  end if;
  update public.organizations set name = trim(p_name), email = trim(coalesce(p_email, '')),
    phone = trim(coalesce(p_phone, '')), address = trim(coalesce(p_address, ''))
    where id = public.current_org_id() returning * into changed;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform public.admin_write_audit('organization_updated', 'organization', changed.id, '');
  return changed;
end;
$$;

create function public.rpc_admin_save_workspace_member(p_user_id uuid, p_role text, p_status text, p_brand_ids uuid[] default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super_mfa();
  if exists (select 1 from public.memberships where organization_id = public.current_org_id()
    and user_id = p_user_id and role = 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.rpc_admin_set_membership(p_user_id, p_role, p_status);
  if p_brand_ids is not null then
    perform public.rpc_admin_set_brand_memberships(p_user_id, p_brand_ids);
  end if;
end;
$$;

create function public.rpc_admin_revoke_workspace_sessions(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require_super_mfa();
  if not exists (select 1 from public.memberships
    where user_id = p_user_id and organization_id = public.current_org_id() and role <> 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from auth.sessions where user_id = p_user_id;
  perform public.admin_write_audit('sessions_revoked', 'profile', p_user_id, '');
end;
$$;
revoke all on function public.rpc_update_workspace_organization(text, text, text, text),
  public.rpc_admin_save_workspace_member(uuid, text, text, uuid[]),
  public.rpc_admin_revoke_workspace_sessions(uuid) from public, anon;
grant execute on function public.rpc_update_workspace_organization(text, text, text, text),
  public.rpc_admin_save_workspace_member(uuid, text, text, uuid[]),
  public.rpc_admin_revoke_workspace_sessions(uuid) to authenticated;

create or replace function public.rpc_create_brand(
  p_name text, p_description text default '', p_color text default '#7148D8',
  p_client_name text default '', p_contact_email text default '', p_contact_phone text default '',
  p_primary_manager_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  org uuid := public.current_org_id();
  mgr uuid := coalesce(p_primary_manager_id, auth.uid());
  brand public.brands;
begin
  perform public.require_privileged_mfa();
  if org is null or coalesce(public.current_role()::text, '') not in ('super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null or length(trim(p_name)) > 80
    or not exists (select 1 from public.memberships where organization_id = org and user_id = mgr
      and status = 'active' and role in ('super_admin', 'ceo', 'manager')) then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.brands (organization_id, name, description, color, client_name, contact_email, contact_phone,
    primary_manager_id, created_by_id, status)
  values (org, trim(p_name), coalesce(p_description, ''), coalesce(nullif(trim(p_color), ''), '#7148D8'),
    coalesce(p_client_name, ''), coalesce(p_contact_email, ''), coalesce(p_contact_phone, ''), mgr, auth.uid(), 'active')
  returning * into brand;
  insert into public.brand_members (brand_id, user_id) values (brand.id, mgr) on conflict do nothing;
  perform public.admin_write_audit('brand_created', 'brand', brand.id, brand.name);
  return jsonb_build_object('id', brand.id, 'name', brand.name);
end;
$$;
-- All workspace brand creation uses the audited RPC.
revoke insert on public.brands from authenticated, anon;

-- The role matrix initializes legacy organizations' rows before returning them.
alter function public.rpc_admin_get_role_permissions() volatile;
