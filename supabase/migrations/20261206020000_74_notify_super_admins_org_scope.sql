-- UP: scope notify_super_admins to one organization (cross-tenant inbox fix).
-- DOWN: restore 4-arg global super_admin fan-out from migration 58.

-- Drop unscoped overload first so callers cannot miss the org argument.
drop function if exists public.notify_super_admins(text, text, text, text);

create or replace function public.notify_super_admins(
  p_organization_id uuid,
  p_kind text,
  p_message text,
  p_url text default '/admin/requests',
  p_dedup_key text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_organization_id is null then
    raise exception 'organization_id required';
  end if;

  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select m.user_id, p_kind, p_message, coalesce(nullif(p_url, ''), '/admin/requests'), p_dedup_key
  from public.memberships m
  where m.organization_id = p_organization_id
    and m.role = 'super_admin'
    and m.status = 'active'
  on conflict do nothing;
exception
  when unique_violation then
    null;
end;
$$;

revoke all on function public.notify_super_admins(uuid, text, text, text, text) from public;
revoke all on function public.notify_super_admins(uuid, text, text, text, text) from anon, authenticated;

create or replace function public.trg_registration_request_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requester text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    select coalesce(nullif(trim(both from p.first_name || ' ' || p.last_name), ''), p.email)
      into requester
    from public.profiles p
    where p.id = new.user_id;

    perform public.notify_super_admins(
      new.organization_id,
      'registration_request',
      format('New signup request: %s', coalesce(requester, new.user_id::text)),
      '/admin/requests/' || new.id::text,
      'registration:' || new.id::text
    );

    begin
      perform public.dispatch_admin_email_notify(jsonb_build_object(
        'type', 'signup_request',
        'request_id', new.id,
        'user_id', new.user_id,
        'organization_id', new.organization_id,
        'email', (select email from public.profiles where id = new.user_id),
        'name', requester,
        'created_at', new.created_at
      ));
    exception
      when others then
        null;
    end;
  end if;
  return new;
end;
$$;

create or replace function public.trg_login_attempt_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  pending_org uuid;
begin
  if tg_op = 'INSERT' and new.success is false then
    select rr.organization_id
      into pending_org
    from public.profiles p
    join public.registration_requests rr on rr.user_id = p.id
    where lower(p.email) = lower(new.email)
      and rr.status = 'pending'
    order by rr.created_at desc
    limit 1;

    if pending_org is not null then
      perform public.notify_super_admins(
        pending_org,
        'login_request',
        format('Pending user tried to sign in: %s', new.email),
        '/admin/requests',
        'login_request:' || lower(new.email) || ':' || date_trunc('hour', timezone('utc', now()))::text
      );

      begin
        perform public.dispatch_admin_email_notify(jsonb_build_object(
          'type', 'login_request',
          'email', new.email,
          'organization_id', pending_org,
          'created_at', new.created_at
        ));
      exception
        when others then
          null;
      end;
    end if;
  end if;
  return new;
end;
$$;
