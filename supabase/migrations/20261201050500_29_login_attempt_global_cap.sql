-- UP: further harden rpc_record_login_attempt against distinct-email flooding
-- DOWN: restore function body from migration 28

create index if not exists login_attempts_created_at_idx
  on public.login_attempts (created_at desc);

create index if not exists login_attempts_email_created_at_idx
  on public.login_attempts (email, created_at desc);

create or replace function public.rpc_record_login_attempt(
  p_email text,
  p_success boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized text := lower(trim(coalesce(p_email, '')));
  recent_email int;
  recent_global int;
  known boolean;
begin
  if normalized = '' or normalized !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'validation' using errcode = '22023';
  end if;

  -- Never trust client-reported success from the public/anon surface.
  if coalesce(p_success, false) then
    if auth.uid() is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if lower(coalesce(auth.jwt() ->> 'email', '')) <> normalized then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Only record attempts for emails that already exist in profiles.
  -- Unknown addresses return the same ok shape (no insert / no enumeration raise).
  select exists (
    select 1 from public.profiles p where lower(p.email) = normalized
  ) into known;

  if not known then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;

  select count(*) into recent_global
  from public.login_attempts
  where created_at >= timezone('utc', now()) - interval '1 hour';

  if recent_global >= 60 then
    return jsonb_build_object('ok', true, 'rate_limited', true);
  end if;

  select count(*) into recent_email
  from public.login_attempts
  where email = normalized
    and created_at >= timezone('utc', now()) - interval '1 hour';

  if recent_email >= 5 then
    return jsonb_build_object('ok', true, 'rate_limited', true);
  end if;

  insert into public.login_attempts (email, success)
  values (normalized, coalesce(p_success, false) and auth.uid() is not null);

  return jsonb_build_object('ok', true, 'rate_limited', false);
end;
$$;

revoke all on function public.rpc_record_login_attempt(text, boolean) from public;
grant execute on function public.rpc_record_login_attempt(text, boolean) to anon, authenticated;
