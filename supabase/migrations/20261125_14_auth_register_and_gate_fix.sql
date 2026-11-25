-- UP: auto pending registration on Auth signup; fix suspended gate before registration_requests
-- DOWN: restore prior handle_new_user / rpc_registration_status from 03 + 13

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  org_id uuid;
begin
  insert into public.profiles (id, email, first_name, last_name, phone, email_verified)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'first_name', ''),
    coalesce(new.raw_user_meta_data ->> 'last_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.email_confirmed_at is not null, false)
  )
  on conflict (id) do update set
    email = excluded.email,
    first_name = coalesce(nullif(excluded.first_name, ''), public.profiles.first_name),
    last_name = coalesce(nullif(excluded.last_name, ''), public.profiles.last_name),
    phone = coalesce(nullif(excluded.phone, ''), public.profiles.phone),
    email_verified = excluded.email_verified,
    updated_at = timezone('utc', now());

  -- Create pending registration even when email confirmation leaves no JWT session.
  if not exists (select 1 from public.memberships m where m.user_id = new.id) then
    select o.id into org_id from public.organizations o order by o.created_at asc limit 1;
    if org_id is not null and not exists (
      select 1 from public.registration_requests rr
      where rr.user_id = new.id and rr.status = 'pending'
    ) then
      insert into public.registration_requests (user_id, organization_id, status)
      values (new.id, org_id, 'pending');
    end if;
  end if;

  return new;
end;
$$;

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

  -- Suspended / inactive memberships take priority over an old approved registration row.
  if exists (
    select 1 from public.memberships
    where user_id = auth.uid() and status = 'suspended'
  ) then
    return jsonb_build_object('status', 'suspended');
  end if;

  select * into r
  from public.registration_requests
  where user_id = auth.uid()
  order by created_at desc
  limit 1;

  if not found then
    return jsonb_build_object('status', 'inactive');
  end if;

  if r.status::text = 'approved' then
    -- Approved request but no active membership (edge case) — treat as inactive.
    return jsonb_build_object('status', 'inactive');
  end if;

  return jsonb_build_object(
    'status', r.status::text,
    'reason', coalesce(r.reason, '')
  );
end;
$$;
