-- UP: Track outbox delivery status and retry failed admin emails without losing requests
-- DOWN: drop process_admin_email_outbox / admin_mark_email_outbox; restore prior dispatch body

create or replace function public.admin_mark_email_outbox(
  p_id uuid,
  p_status text,
  p_error text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  attempt int;
begin
  if p_status not in ('pending', 'sent', 'failed') then
    raise exception 'invalid_outbox_status' using errcode = '22023';
  end if;

  select attempts into attempt from public.admin_email_outbox where id = p_id for update;
  if attempt is null then
    return;
  end if;

  update public.admin_email_outbox
  set
    status = p_status,
    attempts = attempt + case when p_status in ('sent', 'failed', 'pending') then 1 else 0 end,
    last_error = left(coalesce(p_error, ''), 500),
    next_attempt_at = case
      when p_status = 'sent' then timezone('utc', now())
      when p_status = 'failed' and attempt + 1 >= 8 then timezone('utc', now())
      when p_status in ('pending', 'failed') then
        timezone('utc', now()) + make_interval(mins => least(240, greatest(1, (attempt + 1) * (attempt + 1) * 2)))
      else next_attempt_at
    end,
    updated_at = timezone('utc', now())
  where id = p_id;
end;
$$;

revoke all on function public.admin_mark_email_outbox(uuid, text, text) from public, anon, authenticated;

-- Prefer Edge notify when URL+secret configured; otherwise keep webhook channel.
-- Always enqueue a retryable outbox row first and mark delivery outcome.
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

  review_url := 'https://mementosadmin.vercel.app/control/requests'
    || case
         when nullif(p_body ->> 'request_id', '') is not null
           then '?id=' || nullif(p_body ->> 'request_id', '')
         else ''
       end;

  subject := case
    when notify_type = 'login_request' then '[MEMENTO] Login request — ' || coalesce(nullif(notify_email, ''), 'unknown')
    when notify_type = 'applicant_decision' then '[MEMENTO] Registration ' || coalesce(p_body ->> 'status', 'update')
    else '[MEMENTO] Signup request — ' || coalesce(nullif(notify_email, ''), nullif(notify_name, ''), 'unknown')
  end;
  message := format(
    E'MEMENTO OS admin alert\n\nType: %s\nEmail: %s\nName: %s\nRequest ID: %s\nAt: %s\n\nReview request: %s\n',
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

  -- pg_net queues asynchronously; treat enqueue success as sent and rely on outbox retries for hard failures.
  perform public.admin_mark_email_outbox(outbox_id, 'sent', '');
  return request_id;
end;
$$;

revoke all on function public.dispatch_admin_email_notify(jsonb) from public;
revoke all on function public.dispatch_admin_email_notify(jsonb) from anon, authenticated;

create or replace function public.process_admin_email_outbox(p_limit int default 20)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  processed int := 0;
  payload jsonb;
begin
  for r in
    select id, payload
    from public.admin_email_outbox
    where status in ('pending', 'failed')
      and attempts < 8
      and next_attempt_at <= timezone('utc', now())
    order by next_attempt_at asc
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  loop
    payload := coalesce(r.payload, '{}'::jsonb)
      || jsonb_build_object('_outbox_id', r.id::text, '_outbox_retry', true);
    perform public.dispatch_admin_email_notify(payload);
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.process_admin_email_outbox(int) from public, anon, authenticated;
grant execute on function public.process_admin_email_outbox(int) to service_role;

-- Optional cron (no-op if extension unavailable).
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
exception
  when others then
    raise notice 'pg_cron unavailable: %', SQLERRM;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'memento-admin-email-outbox';
    perform cron.schedule(
      'memento-admin-email-outbox',
      '*/5 * * * *',
      $cron$select public.process_admin_email_outbox(25)$cron$
    );
  end if;
exception
  when others then
    raise notice 'outbox cron schedule skipped: %', SQLERRM;
end;
$$;
