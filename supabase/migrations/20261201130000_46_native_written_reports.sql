-- UP: Native written reports (rich text) with draft/submit/revision/approve + versions
-- Files may attach as evidence only; written body is required for submission.
-- Asia/Ulaanbaatar is org default; timestamps are timestamptz.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'written_report_kind') then
    create type public.written_report_kind as enum ('work', 'project_completion');
  end if;
  if not exists (select 1 from pg_type where typname = 'written_report_status') then
    create type public.written_report_status as enum ('draft', 'submitted', 'revision', 'approved');
  end if;
end $$;

create table if not exists public.written_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind public.written_report_kind not null default 'work',
  status public.written_report_status not null default 'draft',
  title text not null default '',
  body_html text not null default '',
  body_doc jsonb not null default '{}'::jsonb,
  project_id uuid null references public.projects(id) on delete set null,
  task_id uuid null references public.tasks(id) on delete set null,
  author_id uuid not null references public.profiles(id) on delete restrict,
  current_version int not null default 1 check (current_version >= 1),
  revision_reason text not null default '',
  submitted_at timestamptz null,
  approved_at timestamptz null,
  approved_by_id uuid null references public.profiles(id) on delete set null,
  published_to_management boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint written_reports_completion_needs_project check (
    kind <> 'project_completion' or project_id is not null
  )
);

create index if not exists written_reports_org_status_idx
  on public.written_reports (organization_id, status, updated_at desc);
create index if not exists written_reports_author_idx
  on public.written_reports (author_id, updated_at desc);
create index if not exists written_reports_project_idx
  on public.written_reports (project_id, kind, status);

create table if not exists public.written_report_versions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.written_reports(id) on delete cascade,
  version_number int not null check (version_number >= 1),
  title text not null default '',
  body_html text not null default '',
  body_doc jsonb not null default '{}'::jsonb,
  status public.written_report_status not null,
  note text not null default '',
  created_by_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  unique (report_id, version_number)
);

create table if not exists public.written_report_attachments (
  report_id uuid not null references public.written_reports(id) on delete cascade,
  attachment_id uuid not null references public.attachments(id) on delete cascade,
  primary key (report_id, attachment_id)
);

create table if not exists public.written_report_decisions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.written_reports(id) on delete cascade,
  action text not null check (action in ('approve', 'request_revision', 'submit', 'resubmit')),
  reason text not null default '',
  actor_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.written_reports enable row level security;
alter table public.written_report_versions enable row level security;
alter table public.written_report_attachments enable row level security;
alter table public.written_report_decisions enable row level security;

revoke all on table public.written_reports from anon, authenticated;
revoke all on table public.written_report_versions from anon, authenticated;
revoke all on table public.written_report_attachments from anon, authenticated;
revoke all on table public.written_report_decisions from anon, authenticated;

grant select, insert, update on table public.written_reports to authenticated;
grant select on table public.written_report_versions to authenticated;
grant select, insert, delete on table public.written_report_attachments to authenticated;
grant select on table public.written_report_decisions to authenticated;

-- Visibility: author always; reviewers by scope; approved management library for managers+
create or replace function public.can_view_written_report(p_report_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  role text := public.current_role();
begin
  select * into r from public.written_reports where id = p_report_id;
  if not found or r.organization_id <> public.current_org_id() then
    return false;
  end if;
  if role = 'super_admin' or role = 'ceo' then
    return true;
  end if;
  if r.author_id = auth.uid() then
    return true;
  end if;
  if role = 'manager' then
    if r.project_id is not null then
      return public.can_view_project(r.project_id);
    end if;
    -- personal/work without project: managers with report.approve may review submitted+
    return public.has_permission('report.approve') and r.status <> 'draft';
  end if;
  -- employees: only own
  return false;
end;
$$;

revoke all on function public.can_view_written_report(uuid) from public, anon;
grant execute on function public.can_view_written_report(uuid) to authenticated;

drop policy if exists written_reports_select on public.written_reports;
create policy written_reports_select on public.written_reports for select to authenticated
  using (public.can_view_written_report(id));

drop policy if exists written_reports_insert on public.written_reports;
create policy written_reports_insert on public.written_reports for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and author_id = auth.uid()
    and public.has_permission('report.write')
    and (project_id is null or public.can_view_project(project_id))
  );

-- Direct updates locked; mutations go through RPCs (except we allow no free update)
drop policy if exists written_reports_update on public.written_reports;
-- no update policy for authenticated — SECURITY DEFINER RPCs only

drop policy if exists written_report_versions_select on public.written_report_versions;
create policy written_report_versions_select on public.written_report_versions for select to authenticated
  using (public.can_view_written_report(report_id));

drop policy if exists written_report_attachments_select on public.written_report_attachments;
create policy written_report_attachments_select on public.written_report_attachments for select to authenticated
  using (public.can_view_written_report(report_id));

drop policy if exists written_report_attachments_write on public.written_report_attachments;
create policy written_report_attachments_write on public.written_report_attachments for all to authenticated
  using (
    public.can_view_written_report(report_id)
    and exists (
      select 1 from public.written_reports r
      where r.id = report_id and r.author_id = auth.uid() and r.status in ('draft', 'revision')
    )
  )
  with check (
    public.can_view_written_report(report_id)
    and exists (
      select 1 from public.written_reports r
      where r.id = report_id and r.author_id = auth.uid() and r.status in ('draft', 'revision')
    )
  );

drop policy if exists written_report_decisions_select on public.written_report_decisions;
create policy written_report_decisions_select on public.written_report_decisions for select to authenticated
  using (public.can_view_written_report(report_id));

create or replace function public._written_report_plain_text(p_html text)
returns text
language sql
immutable
as $$
  select trim(regexp_replace(coalesce(p_html, ''), '<[^>]+>', ' ', 'g'));
$$;

create or replace function public._snapshot_written_report(p_report public.written_reports, p_note text default '')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.written_report_versions (
    report_id, version_number, title, body_html, body_doc, status, note, created_by_id
  ) values (
    p_report.id, p_report.current_version, p_report.title, p_report.body_html, p_report.body_doc,
    p_report.status, coalesce(p_note, ''), auth.uid()
  )
  on conflict (report_id, version_number) do update
    set title = excluded.title,
        body_html = excluded.body_html,
        body_doc = excluded.body_doc,
        status = excluded.status,
        note = excluded.note;
end;
$$;

revoke all on function public._snapshot_written_report(public.written_reports, text) from public, anon, authenticated;

create or replace function public._notify_report_users(
  p_report public.written_reports,
  p_kind text,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  url text := '/reports?report=' || p_report.id::text;
begin
  -- Author
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  values (p_report.author_id, p_kind, p_message, url, p_kind || ':' || p_report.id::text || ':' || extract(epoch from now())::text);

  -- Managers / CEO who can review (project-scoped when possible)
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select m.user_id, p_kind, p_message, url, p_kind || ':' || p_report.id::text || ':' || m.user_id::text || ':' || extract(epoch from now())::text
  from public.memberships m
  where m.organization_id = p_report.organization_id
    and m.status = 'active'
    and m.user_id <> p_report.author_id
    and m.role in ('super_admin', 'ceo', 'manager')
    and (
      p_report.project_id is null
      or exists (
        select 1 from public.project_members pm
        where pm.project_id = p_report.project_id and pm.user_id = m.user_id
      )
      or m.role in ('super_admin', 'ceo')
      or exists (
        select 1 from public.projects p
        join public.brands b on b.id = p.brand_id
        where p.id = p_report.project_id
          and (b.primary_manager_id = m.user_id or p.primary_manager_id = m.user_id)
      )
    );
end;
$$;

revoke all on function public._notify_report_users(public.written_reports, text, text) from public, anon, authenticated;

-- Upsert draft / revision autosave
create or replace function public.rpc_report_save(
  p_title text,
  p_body_html text,
  p_body_doc jsonb default '{}'::jsonb,
  p_kind text default 'work',
  p_project_id uuid default null,
  p_task_id uuid default null,
  p_report_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  r public.written_reports;
  kind public.written_report_kind;
begin
  if not public.has_permission('report.write') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  kind := coalesce(nullif(p_kind, ''), 'work')::public.written_report_kind;
  if kind = 'project_completion' and not (
    public.has_permission('project.schedule.update')
    or public.current_role() in ('manager', 'super_admin', 'ceo')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_project_id is not null and not public.can_view_project(p_project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_report_id is null then
    insert into public.written_reports (
      organization_id, kind, status, title, body_html, body_doc, project_id, task_id, author_id
    ) values (
      org, kind, 'draft', coalesce(p_title, ''), coalesce(p_body_html, ''), coalesce(p_body_doc, '{}'::jsonb),
      p_project_id, p_task_id, auth.uid()
    ) returning * into r;
    perform public._snapshot_written_report(r, 'created');
    return jsonb_build_object('id', r.id, 'status', r.status, 'current_version', r.current_version, 'updated_at', r.updated_at);
  end if;

  select * into r from public.written_reports where id = p_report_id for update;
  if not found or r.organization_id <> org then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.author_id <> auth.uid() and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.status not in ('draft', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  update public.written_reports
    set title = coalesce(p_title, title),
        body_html = coalesce(p_body_html, body_html),
        body_doc = coalesce(p_body_doc, body_doc),
        project_id = coalesce(p_project_id, project_id),
        task_id = coalesce(p_task_id, task_id),
        updated_at = timezone('utc', now())
    where id = r.id
    returning * into r;
  perform public._snapshot_written_report(r, 'autosave');
  return jsonb_build_object('id', r.id, 'status', r.status, 'current_version', r.current_version, 'updated_at', r.updated_at);
end;
$$;

revoke all on function public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_report_save(text, text, jsonb, text, uuid, uuid, uuid) to authenticated;

create or replace function public.rpc_report_submit(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  plain text;
begin
  if not public.has_permission('report.write') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into r from public.written_reports where id = p_report_id for update;
  if not found or r.organization_id <> public.current_org_id() then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.author_id <> auth.uid() and public.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.status not in ('draft', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if trim(coalesce(r.title, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  plain := public._written_report_plain_text(r.body_html);
  if length(plain) < 20 then
    raise exception 'validation' using errcode = '22023'; -- written body required; files cannot replace it
  end if;
  if r.kind = 'project_completion' and r.project_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;

  update public.written_reports
    set status = 'submitted',
        submitted_at = timezone('utc', now()),
        current_version = current_version + 1,
        updated_at = timezone('utc', now()),
        revision_reason = ''
    where id = r.id
    returning * into r;

  perform public._snapshot_written_report(r, 'submitted');
  insert into public.written_report_decisions (report_id, action, reason, actor_id)
  values (r.id, case when r.current_version > 2 then 'resubmit' else 'submit' end, '', auth.uid());
  perform public._notify_report_users(r, 'report.submitted', 'Тайлан илгээгдлээ: ' || left(r.title, 80));

  -- Manager project completion report also requests project completion.
  if r.kind = 'project_completion' then
    perform public.rpc_project_request_completion(r.project_id);
  end if;

  return jsonb_build_object('id', r.id, 'status', r.status, 'current_version', r.current_version);
end;
$$;

revoke all on function public.rpc_report_submit(uuid) from public, anon;
grant execute on function public.rpc_report_submit(uuid) to authenticated;

create or replace function public.rpc_report_decide(
  p_report_id uuid,
  p_action text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  action text := lower(trim(coalesce(p_action, '')));
  role text := public.current_role();
begin
  select * into r from public.written_reports where id = p_report_id for update;
  if not found or r.organization_id <> public.current_org_id() or not public.can_view_written_report(r.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.author_id = auth.uid() and role <> 'super_admin' then
    raise exception 'self_approval' using errcode = '42501';
  end if;
  if r.status <> 'submitted' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  if r.kind = 'project_completion' then
    if not public.has_permission('project.approve') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  else
    if not public.has_permission('report.approve') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  if action = 'request_revision' or action = 'request-revision' then
    if trim(coalesce(p_reason, '')) = '' then
      raise exception 'validation' using errcode = '22023';
    end if;
    update public.written_reports
      set status = 'revision',
          revision_reason = left(trim(p_reason), 500),
          current_version = current_version + 1,
          updated_at = timezone('utc', now())
      where id = r.id
      returning * into r;
    perform public._snapshot_written_report(r, 'revision_requested');
    insert into public.written_report_decisions (report_id, action, reason, actor_id)
    values (r.id, 'request_revision', left(trim(p_reason), 500), auth.uid());
    perform public.admin_write_audit('report.request_revision', 'written_report', r.id, left(p_reason, 200));
    perform public._notify_report_users(r, 'report.revision', 'Тайланд засвар шаардлагатай: ' || left(r.title, 80));
    return jsonb_build_object('id', r.id, 'status', r.status);
  end if;

  if action <> 'approve' then
    raise exception 'validation' using errcode = '22023';
  end if;

  update public.written_reports
    set status = 'approved',
        approved_at = timezone('utc', now()),
        approved_by_id = auth.uid(),
        published_to_management = true,
        current_version = current_version + 1,
        updated_at = timezone('utc', now())
    where id = r.id
    returning * into r;
  perform public._snapshot_written_report(r, 'approved');
  insert into public.written_report_decisions (report_id, action, reason, actor_id)
  values (r.id, 'approve', '', auth.uid());
  perform public.admin_write_audit('report.approve', 'written_report', r.id, r.title);

  if r.kind = 'project_completion' and r.project_id is not null then
    -- CEO/Super Admin completion approval marks the project completed (history preserved).
    perform set_config('app.project_rpc', '1', true);
    update public.projects
      set status = 'done',
          completed_at = coalesce(completed_at, timezone('utc', now())),
          updated_at = timezone('utc', now())
      where id = r.project_id
        and organization_id = r.organization_id
        and not archived
        and status <> 'done';
  end if;

  perform public._notify_report_users(r, 'report.approved', 'Тайлан батлагдлаа: ' || left(r.title, 80));
  return jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'published_to_management', r.published_to_management,
    'project_id', r.project_id
  );
end;
$$;

revoke all on function public.rpc_report_decide(uuid, text, text) from public, anon;
grant execute on function public.rpc_report_decide(uuid, text, text) to authenticated;

create or replace function public.rpc_report_list(p_scope text default 'mine')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  scope text := lower(trim(coalesce(p_scope, 'mine')));
  result jsonb;
begin
  if scope = 'management' then
    if not (
      public.has_permission('report.approve')
      or public.has_permission('project.approve')
      or public.current_role() in ('super_admin', 'ceo', 'manager')
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.approved_at desc nulls last, x.updated_at desc), '[]'::jsonb)
    into result
    from (
      select r.id, r.kind, r.status, r.title, r.project_id, r.author_id, r.current_version,
             r.submitted_at, r.approved_at, r.published_to_management, r.updated_at, r.created_at,
             r.revision_reason
      from public.written_reports r
      where r.organization_id = public.current_org_id()
        and r.status = 'approved'
        and r.published_to_management = true
        and public.can_view_written_report(r.id)
    ) x;
    return coalesce(result, '[]'::jsonb);
  end if;

  if scope = 'inbox' then
    if not (
      public.has_permission('report.approve')
      or public.has_permission('project.approve')
      or public.current_role() in ('super_admin', 'ceo', 'manager')
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.submitted_at desc nulls last), '[]'::jsonb)
    into result
    from (
      select r.id, r.kind, r.status, r.title, r.project_id, r.author_id, r.current_version,
             r.submitted_at, r.approved_at, r.published_to_management, r.updated_at, r.created_at,
             r.revision_reason
      from public.written_reports r
      where r.organization_id = public.current_org_id()
        and r.status = 'submitted'
        and r.author_id <> auth.uid()
        and public.can_view_written_report(r.id)
    ) x;
    return coalesce(result, '[]'::jsonb);
  end if;

  -- mine / all visible
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.updated_at desc), '[]'::jsonb)
  into result
  from (
    select r.id, r.kind, r.status, r.title, r.project_id, r.author_id, r.current_version,
           r.submitted_at, r.approved_at, r.published_to_management, r.updated_at, r.created_at,
           r.revision_reason, r.body_html, r.body_doc
    from public.written_reports r
    where r.organization_id = public.current_org_id()
      and public.can_view_written_report(r.id)
      and (scope <> 'mine' or r.author_id = auth.uid())
  ) x;
  return coalesce(result, '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_report_list(text) from public, anon;
grant execute on function public.rpc_report_list(text) to authenticated;

create or replace function public.rpc_report_get(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.written_reports;
  versions jsonb;
  attachments jsonb;
  decisions jsonb;
begin
  select * into r from public.written_reports where id = p_report_id;
  if not found or not public.can_view_written_report(r.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(jsonb_agg(row_to_json(v)::jsonb order by v.version_number desc), '[]'::jsonb)
  into versions
  from public.written_report_versions v where v.report_id = r.id;
  select coalesce(jsonb_agg(jsonb_build_object('attachment_id', a.attachment_id)), '[]'::jsonb)
  into attachments
  from public.written_report_attachments a where a.report_id = r.id;
  select coalesce(jsonb_agg(row_to_json(d)::jsonb order by d.created_at desc), '[]'::jsonb)
  into decisions
  from public.written_report_decisions d where d.report_id = r.id;
  return jsonb_build_object(
    'id', r.id,
    'kind', r.kind,
    'status', r.status,
    'title', r.title,
    'body_html', r.body_html,
    'body_doc', r.body_doc,
    'project_id', r.project_id,
    'task_id', r.task_id,
    'author_id', r.author_id,
    'current_version', r.current_version,
    'revision_reason', r.revision_reason,
    'submitted_at', r.submitted_at,
    'approved_at', r.approved_at,
    'approved_by_id', r.approved_by_id,
    'published_to_management', r.published_to_management,
    'updated_at', r.updated_at,
    'created_at', r.created_at,
    'versions', versions,
    'attachments', attachments,
    'decisions', decisions
  );
end;
$$;

revoke all on function public.rpc_report_get(uuid) from public, anon;
grant execute on function public.rpc_report_get(uuid) to authenticated;
