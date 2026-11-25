-- UP: block rejected/suspended accounts from enqueueing new pending registrations
-- DOWN: restore rpc_submit_registration / handle_new_user from migration 14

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

  -- Never auto-queue when any membership exists (active or suspended) or a
  -- terminal/pending registration request is already on file.
  if exists (select 1 from public.memberships m where m.user_id = new.id) then
    return new;
  end if;
  if exists (
    select 1 from public.registration_requests rr
    where rr.user_id = new.id and rr.status in ('pending', 'rejected', 'approved')
  ) then
    return new;
  end if;

  select o.id into org_id from public.organizations o order by o.created_at asc limit 1;
  if org_id is not null then
    insert into public.registration_requests (user_id, organization_id, status)
    values (new.id, org_id, 'pending');
  end if;

  return new;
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

  if exists (
    select 1 from public.memberships
    where user_id = auth.uid() and status = 'suspended'
  ) then
    raise exception 'suspended' using errcode = '42501';
  end if;

  select * into existing
  from public.registration_requests
  where user_id = auth.uid()
  order by created_at desc
  limit 1;

  if found then
    if existing.status = 'pending' then
      return jsonb_build_object(
        'status', 'pending',
        'message', 'Хүсэлт аль хэдийн илгээгдсэн. Super Admin зөвшөөрсний дараа нэвтэрнэ.'
      );
    end if;
    if existing.status = 'rejected' then
      raise exception 'rejected' using errcode = '42501';
    end if;
    if existing.status = 'approved' then
      raise exception 'already_member' using errcode = '23505';
    end if;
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
