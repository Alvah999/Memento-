-- rpc_create_brand: managers create brands without INSERT…RETURNING column-grant issues.
-- Contact PII remains unreadable via SELECT; use rpc_brand_contacts for privileged reads.

grant select (
  id, organization_id, name, description, status, color,
  primary_manager_id, created_by_id, created_at, updated_at
) on table public.brands to authenticated;

grant insert on table public.brands to authenticated;

create or replace function public.rpc_create_brand(
  p_name text,
  p_description text default '',
  p_color text default '#7148D8',
  p_client_name text default '',
  p_contact_email text default '',
  p_contact_phone text default '',
  p_primary_manager_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  org uuid := public.current_org_id();
  mgr uuid := coalesce(p_primary_manager_id, auth.uid());
  b public.brands;
begin
  if org is null or not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.brands (
    organization_id, name, description, color,
    client_name, contact_email, contact_phone,
    primary_manager_id, created_by_id, status
  ) values (
    org, trim(p_name), coalesce(p_description, ''), coalesce(nullif(trim(p_color), ''), '#7148D8'),
    coalesce(p_client_name, ''), coalesce(p_contact_email, ''), coalesce(p_contact_phone, ''),
    mgr, auth.uid(), 'active'
  ) returning * into b;
  insert into public.brand_members (brand_id, user_id)
  values (b.id, mgr)
  on conflict do nothing;
  return jsonb_build_object('id', b.id, 'name', b.name);
end;
$$;

revoke all on function public.rpc_create_brand(text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.rpc_create_brand(text, text, text, text, text, text, uuid) to authenticated;
