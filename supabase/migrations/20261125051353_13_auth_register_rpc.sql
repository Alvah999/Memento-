-- UP: registration + auth-gate RPCs for Supabase Auth dual-run
-- DOWN: drop function public.rpc_submit_registration(); drop function public.rpc_registration_status();

create or replace function public.rpc_registration_status()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  m record;
  r public.registration_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into m from public.current_membership();
  if m.user_id is not null then
    return jsonb_build_object('status', 'active', 'role', m.role);
  end if;

  select * into r
  from public.registration_requests
  where user_id = auth.uid()
  order by created_at desc
  limit 1;

  if not found then
    -- May still have a suspended/inactive membership with no current_membership row
    if exists (
      select 1 from public.memberships
      where user_id = auth.uid() and status = 'suspended'
    ) then
      return jsonb_build_object('status', 'suspended');
    end if;
    return jsonb_build_object('status', 'inactive');
  end if;

  return jsonb_build_object(
    'status', r.status::text,
    'reason', coalesce(r.reason, '')
  );
end;
$$;

create or replace function public.rpc_submit_registration(p_phone text default '')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  org public.organizations%rowtype;
  existing public.registration_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if exists (select 1 from public.current_membership()) then
    raise exception 'already_member' using errcode = '23505';
  end if;

  select * into existing
  from public.registration_requests
  where user_id = auth.uid() and status = 'pending'
  order by created_at desc
  limit 1;
  if found then
    return jsonb_build_object(
      'status', 'pending',
      'message', 'Хүсэлт аль хэдийн илгээгдсэн. Super Admin зөвшөөрсний дараа нэвтэрнэ.'
    );
  end if;

  select * into org from public.organizations order by created_at asc limit 1;
  if org.id is null then
    raise exception 'no_organization' using errcode = 'P0002';
  end if;

  if coalesce(trim(p_phone), '') <> '' then
    update public.profiles
    set phone = trim(p_phone), updated_at = timezone('utc', now())
    where id = auth.uid();
  end if;

  insert into public.registration_requests (user_id, organization_id, status)
  values (auth.uid(), org.id, 'pending');

  return jsonb_build_object(
    'status', 'pending',
    'message', 'Хүсэлт илгээгдлээ. Super Admin зөвшөөрсний дараа нэвтэрнэ.'
  );
end;
$$;

grant execute on function public.rpc_registration_status() to authenticated;
grant execute on function public.rpc_submit_registration(text) to authenticated;
