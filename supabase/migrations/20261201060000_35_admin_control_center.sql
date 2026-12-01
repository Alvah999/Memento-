-- UP: /admin control center — table upsert, attachment delete, /admin review URLs, notify meta
-- DOWN: drop rpc_admin_table_upsert; restore prior delete/dispatch/control_board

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
          'X-Memento-Notify-Secret', secret
        ),
        body := coalesce(p_body, '{}'::jsonb) - '_outbox_id' - '_outbox_retry'
      ) into request_id;
    elsif channel in ('webhook', 'formsubmit') then
      select net.http_post(
        url := endpoint,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Accept', 'application/json'
        ),
        body := jsonb_build_object(
          '_subject', subject,
          'message', message,
          '_template', 'table',
          '_captcha', 'false'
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

create or replace function public.rpc_admin_table_delete(
  p_table text,
  p_id uuid,
  p_confirm text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
    delete from public.notifications n
    using public.memberships m
    where n.id = p_id
      and n.recipient_id = m.user_id
      and m.organization_id = org;
  elsif tbl = 'attachments' then
    delete from public.attachments where id = p_id and organization_id = org;
  else
    raise exception 'forbidden_table' using errcode = '42501';
  end if;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform public.admin_write_audit('table_delete', tbl, p_id, '');
  return jsonb_build_object('ok', true, 'table', tbl, 'id', p_id);
end;
$$;

revoke all on function public.rpc_admin_table_delete(text, uuid, text) from public, anon;
grant execute on function public.rpc_admin_table_delete(text, uuid, text) to authenticated;

create or replace function public.rpc_admin_table_upsert(
  p_table text,
  p_row jsonb,
  p_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  tbl text := lower(trim(coalesce(p_table, '')));
  new_id uuid;
  holiday_date date;
  holiday_name text;
  brand_name text;
begin
  perform public.admin_require_super();
  if tbl = 'holidays' then
    holiday_name := left(trim(coalesce(p_row ->> 'name', '')), 120);
    begin
      holiday_date := (p_row ->> 'date')::date;
    exception
      when others then
        raise exception 'validation' using errcode = '22023';
    end;
    if holiday_name = '' or holiday_date is null then
      raise exception 'validation' using errcode = '22023';
    end if;
    if p_id is null then
      insert into public.holidays (organization_id, date, name)
      values (org, holiday_date, holiday_name)
      returning id into new_id;
      perform public.admin_write_audit('table_insert', tbl, new_id, holiday_name);
    else
      update public.holidays
        set date = holiday_date, name = holiday_name
      where id = p_id and organization_id = org
      returning id into new_id;
      if new_id is null then
        raise exception 'not_found' using errcode = 'P0002';
      end if;
      perform public.admin_write_audit('table_update', tbl, new_id, holiday_name);
    end if;
    return jsonb_build_object('ok', true, 'table', tbl, 'id', new_id);
  elsif tbl = 'brands' then
    brand_name := left(trim(coalesce(p_row ->> 'name', '')), 120);
    if brand_name = '' then
      raise exception 'validation' using errcode = '22023';
    end if;
    if p_id is null then
      insert into public.brands (organization_id, name)
      values (org, brand_name)
      returning id into new_id;
      perform public.admin_write_audit('table_insert', tbl, new_id, brand_name);
    else
      update public.brands
        set name = brand_name
      where id = p_id and organization_id = org
      returning id into new_id;
      if new_id is null then
        raise exception 'not_found' using errcode = 'P0002';
      end if;
      perform public.admin_write_audit('table_update', tbl, new_id, brand_name);
    end if;
    return jsonb_build_object('ok', true, 'table', tbl, 'id', new_id);
  else
    raise exception 'forbidden_table' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.rpc_admin_table_upsert(text, jsonb, uuid) from public, anon;
grant execute on function public.rpc_admin_table_upsert(text, jsonb, uuid) to authenticated;

create or replace function public.rpc_admin_control_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  notify_channel text;
begin
  perform public.admin_require_super();
  select value into notify_channel from public.app_runtime_config where key = 'admin_notify_channel';

  return jsonb_build_object(
    'organization', (
      select jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'email', o.email,
        'phone', o.phone,
        'timezone', o.timezone,
        'currency', o.currency
      )
      from public.organizations o
      where o.id = org
    ),
    'notify', jsonb_build_object(
      'channel', coalesce(notify_channel, 'disabled'),
      'admin_path', '/admin'
    ),
    'stats', jsonb_build_object(
      'pending_requests', (select count(*) from public.registration_requests where organization_id = org and status = 'pending'),
      'members', (select count(*) from public.memberships where organization_id = org),
      'active_members', (select count(*) from public.memberships where organization_id = org and status = 'active'),
      'brands', (select count(*) from public.brands where organization_id = org),
      'projects', (select count(*) from public.projects where organization_id = org),
      'files', (
        select count(*) from public.attachments a
        where a.organization_id = org
      ),
      'audit_events', (select count(*) from public.audit_logs where organization_id = org)
    ),
    'pending_registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rr.id,
        'status', rr.status,
        'created_at', rr.created_at,
        'user_id', rr.user_id,
        'email', p.email,
        'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'phone', p.phone,
        'avatar', left(upper(coalesce(nullif(p.first_name, ''), p.email)), 1)
      ) order by rr.created_at desc)
      from public.registration_requests rr
      join public.profiles p on p.id = rr.user_id
      where rr.organization_id = org and rr.status = 'pending'
    ), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'membership_id', m.id,
        'user_id', m.user_id,
        'email', p.email,
        'name', trim(both from coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'role', m.role,
        'status', m.status,
        'created_at', m.created_at,
        'avatar', left(upper(coalesce(nullif(p.first_name, ''), p.email)), 1)
      ) order by p.email)
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.organization_id = org
    ), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name)
      from public.brands b where b.organization_id = org
    ), '[]'::jsonb),
    'recent_login_attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', la.id,
        'email', la.email,
        'success', la.success,
        'created_at', la.created_at
      ) order by la.created_at desc)
      from (
        select id, email, success, created_at
        from public.login_attempts
        order by created_at desc
        limit 40
      ) la
    ), '[]'::jsonb),
    'recent_audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'action', a.action,
        'entity_type', a.entity_type,
        'entity_id', a.entity_id,
        'message', a.message,
        'created_at', a.created_at
      ) order by a.created_at desc)
      from (
        select id, action, entity_type, entity_id, message, created_at
        from public.audit_logs
        where organization_id = org
        order by created_at desc
        limit 40
      ) a
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_admin_control_board() from public, anon;
grant execute on function public.rpc_admin_control_board() to authenticated;
