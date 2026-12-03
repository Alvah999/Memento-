-- UP: Unblock Super Admin registration ops; keep MFA on privilege escalation.
--     Fix admin email FormSubmit headers; deep-link /admin/requests; sync email_verified.
-- DOWN: restore admin_require_super MFA-only helper; revert notify headers/URLs.

-- ---------------------------------------------------------------------------
-- 1) Split Super Admin gates: role check vs MFA step-up
-- ---------------------------------------------------------------------------

create or replace function public.admin_require_super()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.current_role(), '') is distinct from 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.admin_require_super_mfa()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_privileged_mfa();
  if coalesce(public.current_role(), '') is distinct from 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.admin_require_super() from public, anon;
grant execute on function public.admin_require_super() to authenticated;

revoke all on function public.admin_require_super_mfa() from public, anon;
grant execute on function public.admin_require_super_mfa() to authenticated;

-- Privilege-escalating / destructive admin RPCs keep MFA step-up.
do $$
declare
  r record;
  def text;
begin
  for r in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'rpc_admin_set_membership',
        'rpc_admin_user_action',
        'rpc_admin_table_delete',
        'rpc_admin_table_upsert',
        'rpc_admin_set_role_permissions',
        'rpc_admin_reset_role_permissions'
      )
  loop
    def := pg_get_functiondef(r.oid);
    if position('perform public.admin_require_super_mfa();' in def) = 0 then
      def := replace(def, 'perform public.admin_require_super();', 'perform public.admin_require_super_mfa();');
      execute def;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Profiles: Super Admin may read pending applicants (Settings nested select)
-- ---------------------------------------------------------------------------

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
for select to authenticated
using (
  id = auth.uid()
  or (public.is_manager() and public.organization_id_shared(id))
  or (
    public.current_role() = 'employee'
    and public.organization_id_shared(id)
    and exists (
      select 1
      from public.memberships m
      where m.user_id = profiles.id
        and m.organization_id = public.current_org_id()
        and m.status = 'active'
        and m.role <> 'client'
    )
  )
  or (
    public.current_role() = 'super_admin'
    and exists (
      select 1
      from public.registration_requests rr
      where rr.user_id = profiles.id
        and rr.organization_id = public.current_org_id()
    )
  )
);

-- ---------------------------------------------------------------------------
-- 3) Sync email_verified from Auth (derived consistency, not business rewrite)
-- ---------------------------------------------------------------------------

update public.profiles p
set email_verified = true,
    updated_at = timezone('utc', now())
where p.email_verified is distinct from true
  and exists (
    select 1 from auth.users u
    where u.id = p.id and u.email_confirmed_at is not null
  );

create or replace function public.sync_profile_email_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is not null
     and (old.email_confirmed_at is null or old.email_confirmed_at is distinct from new.email_confirmed_at)
  then
    update public.profiles
      set email_verified = true,
          updated_at = timezone('utc', now())
    where id = new.id
      and email_verified is distinct from true;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_profile_email_verified on auth.users;
create trigger trg_sync_profile_email_verified
  after update of email_confirmed_at on auth.users
  for each row execute function public.sync_profile_email_verified();

-- ---------------------------------------------------------------------------
-- 4) In-app notify deep-links + FormSubmit browser-like headers
-- ---------------------------------------------------------------------------

create or replace function public.notify_super_admins(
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
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select m.user_id, p_kind, p_message, coalesce(nullif(p_url, ''), '/admin/requests'), p_dedup_key
  from public.memberships m
  where m.role = 'super_admin'
    and m.status = 'active'
  on conflict do nothing;
exception
  when unique_violation then
    null;
end;
$$;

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
begin
  if tg_op = 'INSERT' and new.success is false then
    if exists (
      select 1
      from public.profiles p
      join public.registration_requests rr on rr.user_id = p.id
      where lower(p.email) = lower(new.email)
        and rr.status = 'pending'
    ) then
      perform public.notify_super_admins(
        'login_request',
        format('Pending user tried to sign in: %s', new.email),
        '/admin/requests',
        'login_request:' || lower(new.email) || ':' || date_trunc('hour', timezone('utc', now()))::text
      );

      begin
        perform public.dispatch_admin_email_notify(jsonb_build_object(
          'type', 'login_request',
          'email', new.email,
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

create or replace function public.dispatch_admin_email_notify(p_body jsonb)
returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  channel text;
  endpoint text;
  secret text;
  request_id bigint;
  notify_type text := coalesce(p_body ->> 'type', 'signup_request');
  notify_email text := lower(trim(coalesce(p_body ->> 'email', '')));
  notify_name text := left(regexp_replace(coalesce(p_body ->> 'name', ''), '[[:cntrl:]]', '', 'g'), 120);
  subject text;
  message text;
  review_url text;
  dedupe text;
  outbox_id uuid;
  skip_dedupe boolean := coalesce((p_body ->> '_outbox_retry')::boolean, false);
begin
  outbox_id := nullif(p_body ->> '_outbox_id', '')::uuid;
  if outbox_id is null then
    outbox_id := public.admin_enqueue_email(notify_type, coalesce(p_body, '{}'::jsonb));
  end if;

  select value into channel from public.app_runtime_config where key = 'admin_notify_channel';
  select value into endpoint from public.app_runtime_config where key = 'admin_notify_url';
  select value into secret from public.app_runtime_config where key = 'admin_notify_secret';

  endpoint := nullif(trim(coalesce(endpoint, '')), '');
  secret := nullif(trim(coalesce(secret, '')), '');
  channel := lower(nullif(trim(coalesce(channel, '')), ''));

  if channel is null or channel = 'disabled' or endpoint is null then
    perform public.admin_mark_email_outbox(outbox_id, 'pending', 'channel_unconfigured');
    return null;
  end if;

  if not skip_dedupe then
    if notify_type = 'login_request' then
      dedupe := 'login_request:' || notify_email || ':' || to_char(timezone('utc', now()), 'YYYY-MM-DD');
    elsif notify_type = 'applicant_decision' then
      dedupe := 'applicant_decision:' || coalesce(nullif(p_body ->> 'request_id', ''), notify_email) || ':' || coalesce(p_body ->> 'status', '');
    else
      dedupe := 'signup_request:' || coalesce(nullif(p_body ->> 'request_id', ''), notify_email || ':' || to_char(timezone('utc', now()), 'YYYY-MM-DD'));
    end if;

    begin
      insert into public.admin_email_dedupe (dedupe_key) values (dedupe);
    exception
      when unique_violation then
        perform public.admin_mark_email_outbox(outbox_id, 'sent', 'deduped');
        return null;
    end;
  end if;

  review_url := 'https://mementosadmin.vercel.app/admin/requests'
    || case
         when nullif(p_body ->> 'request_id', '') is not null
           then '/' || nullif(p_body ->> 'request_id', '')
         else ''
       end;

  subject := case
    when notify_type = 'login_request' then '[MEMENTO] Login request — ' || coalesce(nullif(notify_email, ''), 'unknown')
    when notify_type = 'applicant_decision' then '[MEMENTO] Registration ' || coalesce(p_body ->> 'status', 'update')
    else '[MEMENTO] Signup request — ' || coalesce(nullif(notify_email, ''), nullif(notify_name, ''), 'unknown')
  end;
  message := format(
    E'MEMENTOS admin alert\n\nType: %s\nEmail: %s\nName: %s\nRequest ID: %s\nAt: %s\n\nReview Request: %s\n',
    notify_type,
    coalesce(nullif(notify_email, ''), '—'),
    coalesce(nullif(notify_name, ''), '—'),
    coalesce(p_body ->> 'request_id', '—'),
    coalesce(p_body ->> 'created_at', timezone('utc', now())::text),
    review_url
  );

  begin
    if channel = 'edge' then
      if secret is null then
        perform public.admin_mark_email_outbox(outbox_id, 'pending', 'edge_secret_missing');
        return null;
      end if;
      select net.http_post(
        url := endpoint,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'X-Memento-Notify-Secret', secret,
          'User-Agent', 'MEMENTOS-AdminNotify/1.0'
        ),
        body := coalesce(p_body, '{}'::jsonb) - '_outbox_id' - '_outbox_retry'
      ) into request_id;
    elsif channel in ('webhook', 'formsubmit') then
      -- FormSubmit rejects bare server posts without browser-like Origin/Referer/UA.
      select net.http_post(
        url := endpoint,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Accept', 'application/json',
          'User-Agent', 'Mozilla/5.0 (compatible; MEMENTOS-AdminNotify/1.0)',
          'Origin', 'https://mementosadmin.vercel.app',
          'Referer', 'https://mementosadmin.vercel.app/admin/requests'
        ),
        body := jsonb_build_object(
          '_subject', subject,
          'name', coalesce(nullif(notify_name, ''), notify_email, 'MEMENTOS'),
          'email', coalesce(nullif(notify_email, ''), 'noreply@mementos.local'),
          'message', message,
          '_template', 'table',
          '_captcha', 'false',
          '_replyto', coalesce(nullif(notify_email, ''), 'noreply@mementos.local')
        )
      ) into request_id;
    else
      perform public.admin_mark_email_outbox(outbox_id, 'pending', 'unknown_channel');
      return null;
    end if;
  exception
    when others then
      perform public.admin_mark_email_outbox(outbox_id, 'failed', SQLERRM);
      return null;
  end;

  if request_id is null then
    perform public.admin_mark_email_outbox(outbox_id, 'failed', 'http_post_null');
    return null;
  end if;

  perform public.admin_mark_email_outbox(outbox_id, 'sent', '');
  return request_id;
end;
$$;

revoke all on function public.dispatch_admin_email_notify(jsonb) from public, anon, authenticated;

-- Fix stale in-app deep links (broken /control path).
update public.notifications
set url = case
  when url = '/control' then '/admin/requests'
  when url like '/control/%' then '/admin/requests' || substr(url, length('/control') + 1)
  else url
end
where url = '/control' or url like '/control/%';

-- Reconcile outbox rows that FormSubmit rejected with HTTP 200 + success:false.
update public.admin_email_outbox o
set status = 'failed',
    last_error = case
      when exists (
        select 1 from net._http_response r
        where r.created >= o.created_at - interval '2 seconds'
          and r.created <= o.created_at + interval '30 seconds'
          and r.content::text ilike '%Activate Form%'
      ) then 'formsubmit_needs_activation'
      else 'formsubmit_rejected'
    end,
    updated_at = timezone('utc', now())
where o.status = 'sent'
  and o.last_error = ''
  and exists (
    select 1
    from net._http_response r
    where r.created >= o.created_at - interval '2 seconds'
      and r.created <= o.created_at + interval '30 seconds'
      and r.content::text ilike '%"success":"false"%'
  );
