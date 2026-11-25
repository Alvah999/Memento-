-- UP: SECURITY DEFINER helpers (after memberships exists)
-- DOWN: drop functions

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create or replace function public.current_membership()
returns table (
  membership_id uuid,
  user_id uuid,
  organization_id uuid,
  role text,
  status text
)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, m.organization_id, m.role::text, m.status::text
  from public.memberships m
  where m.user_id = auth.uid() and m.status = 'active'
  order by m.created_at asc
  limit 1;
$$;

create or replace function public.current_org_id()
returns uuid language sql stable security definer set search_path = public as $$
  select organization_id from public.current_membership();
$$;

create or replace function public.current_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.current_membership();
$$;

create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_role() in ('super_admin', 'ceo', 'manager'), false);
$$;

create or replace function public.require_privileged_mfa()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  r text := public.current_role();
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if r in ('super_admin', 'ceo') and aal <> 'aal2' then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, first_name, last_name, email_verified)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'first_name', ''),
    coalesce(new.raw_user_meta_data ->> 'last_name', ''),
    coalesce(new.email_confirmed_at is not null, false)
  )
  on conflict (id) do update set
    email = excluded.email,
    email_verified = excluded.email_verified,
    updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

grant execute on function public.current_membership() to authenticated;
grant execute on function public.current_org_id() to authenticated;
grant execute on function public.current_role() to authenticated;
grant execute on function public.is_manager() to authenticated;
grant execute on function public.require_privileged_mfa() to authenticated;
