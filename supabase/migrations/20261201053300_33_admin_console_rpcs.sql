-- UP: Super Admin console RPCs — table explorer, user actions, outbox, hardened decide
-- DOWN: drop new RPCs/outbox; restore prior registration_decide from migration 19

create table if not exists public.admin_email_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed')),
  attempts int not null default 0,
  last_error text not null default '',
  next_attempt_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.admin_email_outbox enable row level security;
revoke all on table public.admin_email_outbox from anon, authenticated;

create index if not exists admin_email_outbox_pending_idx
  on public.admin_email_outbox (status, next_attempt_at);

create or replace function public.admin_require_super()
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

revoke all on function public.admin_require_super() from public;
revoke all on function public.admin_require_super() from anon;
grant execute on function public.admin_require_super() to authenticated;

create or replace function public.admin_write_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, message)
  values (
    public.current_org_id(),
    auth.uid(),
    left(coalesce(p_action, ''), 80),
    left(coalesce(p_entity_type, ''), 80),
    p_entity_id,
    left(coalesce(p_message, ''), 500)
  );
end;
$$;

revoke all on function public.admin_write_audit(text, text, uuid, text) from public, anon, authenticated;

create or replace function public.admin_enqueue_email(p_kind text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  insert into public.admin_email_outbox (kind, payload)
  values (left(coalesce(p_kind, 'notify'), 40), coalesce(p_payload, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.admin_enqueue_email(text, jsonb) from public, anon, authenticated;

-- Prefer Edge notify when URL+secret configured; otherwise keep webhook channel.
-- Always enqueue a retryable outbox row first.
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
  dedupe text;
  outbox_id uuid;
begin
  perform public.admin_enqueue_email(notify_type, coalesce(p_body, '{}'::jsonb));

  select value into channel from public.app_runtime_config where key = 'admin_notify_channel';
  select value into endpoint from public.app_runtime_config where key = 'admin_notify_url';
  select value into secret from public.app_runtime_config where key = 'admin_notify_secret';

  endpoint := nullif(trim(coalesce(endpoint, '')), '');
  secret := nullif(trim(coalesce(secret, '')), '');
  channel := lower(nullif(trim(coalesce(channel, '')), ''));

  if channel is null or channel = 'disabled' or endpoint is null then
    return null;
  end if;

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
      return null;
  end;

  subject := case
    when notify_type = 'login_request' then '[MEMENTO] Login request — ' || coalesce(nullif(notify_email, ''), 'unknown')
    when notify_type = 'applicant_decision' then '[MEMENTO] Registration ' || coalesce(p_body ->> 'status', 'update')
    else '[MEMENTO] Signup request — ' || coalesce(nullif(notify_email, ''), nullif(notify_name, ''), 'unknown')
  end;
  message := format(
    E'MEMENTO OS admin alert\n\nType: %s\nEmail: %s\nName: %s\nRequest ID: %s\nAt: %s\n\nOpen Control: https://mementosadmin.vercel.app/control/requests\n',
    notify_type,
    coalesce(nullif(notify_email, ''), '—'),
    coalesce(nullif(notify_name, ''), '—'),
    coalesce(p_body ->> 'request_id', '—'),
    coalesce(p_body ->> 'created_at', timezone('utc', now())::text)
  );

  if channel = 'edge' then
    if secret is null then
      return null;
    end if;
    select net.http_post(
      url := endpoint,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Memento-Notify-Secret', secret
      ),
      body := coalesce(p_body, '{}'::jsonb)
    ) into request_id;
    return request_id;
  end if;

  if channel in ('webhook', 'formsubmit') then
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
    return request_id;
  end if;

  return null;
end;
$$;

revoke all on function public.dispatch_admin_email_notify(jsonb) from public;
revoke all on function public.dispatch_admin_email_notify(jsonb) from anon, authenticated;

create or replace function public.rpc_registration_decide(
  p_request_id uuid,
  p_action text,
  p_role text default 'employee',
  p_reason text default '',
  p_brand_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.registration_requests;
  org uuid := public.current_org_id();
  applicant public.profiles%rowtype;
begin
  perform public.admin_require_super();
  if p_action not in ('approve', 'reject') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  select * into r from public.registration_requests where id = p_request_id for update;
  if not found or r.organization_id <> org then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.status <> 'pending' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  select * into applicant from public.profiles where id = r.user_id;

  if p_action = 'approve' then
    if p_role not in ('employee', 'manager', 'ceo', 'client') then
      raise exception 'validation' using errcode = '22023';
    end if;
    update public.registration_requests
      set status = 'approved',
          assigned_role = p_role::public.org_role,
          decided_at = timezone('utc', now()),
          decided_by = auth.uid()
      where id = r.id;
    insert into public.memberships (user_id, organization_id, role, status)
    values (r.user_id, org, p_role::public.org_role, 'active')
    on conflict (user_id, organization_id) do update
      set role = excluded.role,
          status = 'active'::public.membership_status;
    if p_brand_id is not null then
      if not exists (
        select 1 from public.brands b where b.id = p_brand_id and b.organization_id = org
      ) then
        raise exception 'brand_not_found' using errcode = 'P0002';
      end if;
      insert into public.brand_members (brand_id, user_id, responsibility)
      values (p_brand_id, r.user_id, '')
      on conflict (brand_id, user_id) do nothing;
    end if;
    perform public.admin_write_audit(
      'registration_approve', 'registration_request', r.id,
      coalesce(applicant.email, '') || ' → ' || p_role
    );
    perform public.dispatch_admin_email_notify(jsonb_build_object(
      'type', 'applicant_decision',
      'status', 'approved',
      'email', applicant.email,
      'name', trim(both from coalesce(applicant.first_name, '') || ' ' || coalesce(applicant.last_name, '')),
      'request_id', r.id,
      'role', p_role
    ));
    return jsonb_build_object('id', r.id, 'status', 'approved', 'role', p_role);
  end if;

  update public.registration_requests
    set status = 'rejected',
        reason = coalesce(nullif(trim(p_reason), ''), 'Татгалзсан'),
        decided_at = timezone('utc', now()),
        decided_by = auth.uid()
    where id = r.id;
  perform public.admin_write_audit(
    'registration_reject', 'registration_request', r.id,
    coalesce(applicant.email, '')
  );
  perform public.dispatch_admin_email_notify(jsonb_build_object(
    'type', 'applicant_decision',
    'status', 'rejected',
    'email', applicant.email,
    'name', trim(both from coalesce(applicant.first_name, '') || ' ' || coalesce(applicant.last_name, '')),
    'request_id', r.id,
    'reason', coalesce(nullif(trim(p_reason), ''), 'Татгалзсан')
  ));
  return jsonb_build_object('id', r.id, 'status', 'rejected');
end;
$$;

-- Replace legacy 4-arg overload so PostgREST keeps a single callable signature.
drop function if exists public.rpc_registration_decide(uuid, text, text, text);
revoke all on function public.rpc_registration_decide(uuid, text, text, text, uuid) from public;
revoke all on function public.rpc_registration_decide(uuid, text, text, text, uuid) from anon;
grant execute on function public.rpc_registration_decide(uuid, text, text, text, uuid) to authenticated;

create or replace function public.rpc_admin_set_membership(
  p_user_id uuid,
  p_role text,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  target public.memberships%rowtype;
begin
  perform public.admin_require_super();
  if p_role not in ('super_admin', 'ceo', 'manager', 'employee', 'client') then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_status not in ('active', 'suspended', 'deactivated') then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() and (p_role <> 'super_admin' or p_status <> 'active') then
    raise exception 'cannot_demote_self' using errcode = 'P0001';
  end if;

  select * into target
  from public.memberships
  where user_id = p_user_id and organization_id = org
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if target.role = 'super_admin' and target.status = 'active'
     and (p_role <> 'super_admin' or p_status <> 'active') then
    if (
      select count(*) from public.memberships
      where organization_id = org and role = 'super_admin' and status = 'active'
    ) <= 1 then
      raise exception 'last_super_admin' using errcode = 'P0001';
    end if;
  end if;

  update public.memberships
  set role = p_role::public.org_role,
      status = p_status::public.membership_status
  where id = target.id;

  perform public.admin_write_audit(
    'membership_update', 'membership', target.id,
    p_user_id::text || ' → ' || p_role || '/' || p_status
  );

  return jsonb_build_object(
    'user_id', p_user_id,
    'role', p_role,
    'status', p_status
  );
end;
$$;

revoke all on function public.rpc_admin_set_membership(uuid, text, text) from public;
revoke all on function public.rpc_admin_set_membership(uuid, text, text) from anon;
grant execute on function public.rpc_admin_set_membership(uuid, text, text) to authenticated;

create or replace function public.rpc_admin_user_action(
  p_user_id uuid,
  p_action text,
  p_brand_id uuid default null,
  p_confirm text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  target public.memberships%rowtype;
begin
  perform public.admin_require_super();
  select * into target
  from public.memberships
  where user_id = p_user_id and organization_id = org
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_action = 'suspend' then
    return public.rpc_admin_set_membership(p_user_id, target.role::text, 'suspended');
  elsif p_action = 'restore' then
    return public.rpc_admin_set_membership(p_user_id, target.role::text, 'active');
  elsif p_action = 'deactivate' then
    if coalesce(p_confirm, '') <> 'DELETE' then
      raise exception 'confirmation_required' using errcode = 'P0001';
    end if;
    return public.rpc_admin_set_membership(p_user_id, target.role::text, 'deactivated');
  elsif p_action = 'assign_brand' then
    if p_brand_id is null then
      raise exception 'validation' using errcode = '22023';
    end if;
    if not exists (select 1 from public.brands b where b.id = p_brand_id and b.organization_id = org) then
      raise exception 'brand_not_found' using errcode = 'P0002';
    end if;
    insert into public.brand_members (brand_id, user_id, responsibility)
    values (p_brand_id, p_user_id, '')
    on conflict (brand_id, user_id) do nothing;
    perform public.admin_write_audit('brand_assign', 'brand', p_brand_id, p_user_id::text);
    return jsonb_build_object('ok', true, 'action', 'assign_brand');
  elsif p_action = 'reset_password' then
    -- Queue applicant/admin mail; actual Auth password reset needs service-role Edge.
    perform public.dispatch_admin_email_notify(jsonb_build_object(
      'type', 'password_reset_request',
      'email', (select email from public.profiles where id = p_user_id),
      'user_id', p_user_id,
      'request_id', gen_random_uuid()
    ));
    perform public.admin_write_audit('password_reset_queued', 'profile', p_user_id, '');
    return jsonb_build_object('ok', true, 'action', 'reset_password', 'queued', true);
  elsif p_action = 'revoke_sessions' then
    update public.memberships
      set status = status
      where id = target.id;
    perform public.admin_write_audit('sessions_revoke_requested', 'profile', p_user_id, '');
    return jsonb_build_object('ok', true, 'action', 'revoke_sessions', 'note', 'audit_recorded');
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.rpc_admin_user_action(uuid, text, uuid, text) from public;
revoke all on function public.rpc_admin_user_action(uuid, text, uuid, text) from anon;
grant execute on function public.rpc_admin_user_action(uuid, text, uuid, text) to authenticated;

create or replace function public.rpc_admin_list_tables()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.admin_require_super();
  return jsonb_build_array(
    'brands', 'projects', 'tasks', 'attachments', 'approvals',
    'notifications', 'calendar_events', 'ledger_entries', 'memberships',
    'registration_requests', 'audit_logs', 'holidays'
  );
end;
$$;

revoke all on function public.rpc_admin_list_tables() from public;
revoke all on function public.rpc_admin_list_tables() from anon;
grant execute on function public.rpc_admin_list_tables() to authenticated;

create or replace function public.rpc_admin_table_rows(
  p_table text,
  p_limit int default 50,
  p_offset int default 0,
  p_q text default ''
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  allowed text[] := array[
    'brands', 'projects', 'tasks', 'attachments', 'approvals',
    'notifications', 'calendar_events', 'ledger_entries', 'memberships',
    'registration_requests', 'audit_logs', 'holidays'
  ];
  tbl text := lower(trim(coalesce(p_table, '')));
  lim int := greatest(1, least(coalesce(p_limit, 50), 100));
  off int := greatest(0, coalesce(p_offset, 0));
  q text := trim(coalesce(p_q, ''));
  org uuid := public.current_org_id();
  total bigint := 0;
  rows jsonb := '[]'::jsonb;
begin
  perform public.admin_require_super();
  if not (tbl = any (allowed)) then
    raise exception 'forbidden_table' using errcode = '42501';
  end if;

  if tbl = 'brands' then
    select count(*) into total from public.brands where organization_id = org
      and (q = '' or name ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select id, name, created_at from public.brands
      where organization_id = org and (q = '' or name ilike '%' || q || '%')
      order by created_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'projects' then
    select count(*) into total from public.projects where organization_id = org
      and (q = '' or name ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select id, name, status, brand_id, created_at from public.projects
      where organization_id = org and (q = '' or name ilike '%' || q || '%')
      order by created_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'tasks' then
    select count(*) into total from public.tasks t
      join public.projects p on p.id = t.project_id
      where p.organization_id = org and (q = '' or t.title ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select t.id, t.title as name, t.status, t.project_id, t.created_at
      from public.tasks t join public.projects p on p.id = t.project_id
      where p.organization_id = org and (q = '' or t.title ilike '%' || q || '%')
      order by t.created_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'attachments' then
    select count(*) into total from public.attachments a
      where a.organization_id = org and (q = '' or a.name ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select a.id, a.name, a.mime, a.size, a.project_id, a.created_at
      from public.attachments a
      where a.organization_id = org and (q = '' or a.name ilike '%' || q || '%')
      order by a.created_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'approvals' then
    select count(*) into total from public.approvals a
      join public.tasks t on t.id = a.task_id
      join public.projects p on p.id = t.project_id
      where p.organization_id = org;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select a.id, a.status, a.task_id, a.requested_at as created_at
      from public.approvals a
      join public.tasks t on t.id = a.task_id
      join public.projects p on p.id = t.project_id
      where p.organization_id = org
      order by a.requested_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'notifications' then
    select count(*) into total from public.notifications n
      join public.memberships m on m.user_id = n.recipient_id and m.organization_id = org
      where (q = '' or n.message ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select n.id, n.kind, n.message, n.recipient_id, n.created_at
      from public.notifications n
      join public.memberships m on m.user_id = n.recipient_id and m.organization_id = org
      where (q = '' or n.message ilike '%' || q || '%')
      order by n.created_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'calendar_events' then
    select count(*) into total from public.calendar_events e where e.organization_id = org
      and (q = '' or e.title ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select id, title as name, starts_at, ends_at, created_at from public.calendar_events
      where organization_id = org and (q = '' or title ilike '%' || q || '%')
      order by starts_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'ledger_entries' then
    select count(*) into total from public.ledger_entries l
      join public.projects p on p.id = l.project_id
      where p.organization_id = org;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select l.id, l.amount, l.kind, l.project_id, l.created_at
      from public.ledger_entries l join public.projects p on p.id = l.project_id
      where p.organization_id = org
      order by l.created_at desc nulls last limit lim offset off
    ) x;
  elsif tbl = 'memberships' then
    select count(*) into total from public.memberships where organization_id = org;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select m.id, m.user_id, m.role, m.status, m.created_at, p.email
      from public.memberships m join public.profiles p on p.id = m.user_id
      where m.organization_id = org
      order by p.email limit lim offset off
    ) x;
  elsif tbl = 'registration_requests' then
    select count(*) into total from public.registration_requests where organization_id = org
      and (q = '' or status ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select rr.id, rr.status, rr.user_id, rr.created_at, p.email
      from public.registration_requests rr join public.profiles p on p.id = rr.user_id
      where rr.organization_id = org and (q = '' or rr.status ilike '%' || q || '%' or p.email ilike '%' || q || '%')
      order by rr.created_at desc limit lim offset off
    ) x;
  elsif tbl = 'audit_logs' then
    select count(*) into total from public.audit_logs where organization_id = org
      and (q = '' or action ilike '%' || q || '%' or message ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select id, action, entity_type, entity_id, message, actor_id, created_at
      from public.audit_logs
      where organization_id = org
        and (q = '' or action ilike '%' || q || '%' or message ilike '%' || q || '%')
      order by created_at desc limit lim offset off
    ) x;
  elsif tbl = 'holidays' then
    select count(*) into total from public.holidays where organization_id = org
      and (q = '' or name ilike '%' || q || '%');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows from (
      select id, date, name from public.holidays
      where organization_id = org and (q = '' or name ilike '%' || q || '%')
      order by date desc limit lim offset off
    ) x;
  end if;

  return jsonb_build_object('table', tbl, 'total', total, 'limit', lim, 'offset', off, 'rows', rows);
end;
$$;

revoke all on function public.rpc_admin_table_rows(text, int, int, text) from public;
revoke all on function public.rpc_admin_table_rows(text, int, int, text) from anon;
grant execute on function public.rpc_admin_table_rows(text, int, int, text) to authenticated;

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

revoke all on function public.rpc_admin_table_delete(text, uuid, text) from public;
revoke all on function public.rpc_admin_table_delete(text, uuid, text) from anon;
grant execute on function public.rpc_admin_table_delete(text, uuid, text) to authenticated;

-- Also harden control board with MFA helper
create or replace function public.rpc_admin_control_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
begin
  perform public.admin_require_super();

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
        'message', a.message,
        'actor_id', a.actor_id,
        'created_at', a.created_at
      ) order by a.created_at desc)
      from (
        select id, action, entity_type, message, actor_id, created_at
        from public.audit_logs
        where organization_id = org
        order by created_at desc
        limit 40
      ) a
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_admin_control_board() from public;
revoke all on function public.rpc_admin_control_board() from anon;
grant execute on function public.rpc_admin_control_board() to authenticated;
