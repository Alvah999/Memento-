-- UP: versioned deliverable submissions + message attachments + file manage RPCs

create table if not exists public.deliverable_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('task_review', 'project_completion')),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  approval_id uuid references public.approvals(id) on delete set null,
  version_number int not null default 1 check (version_number > 0),
  note text not null default '',
  created_by_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  constraint deliverable_task_kind_chk check (
    (kind = 'task_review' and task_id is not null)
    or (kind = 'project_completion' and task_id is null)
  )
);

create unique index if not exists deliverable_submissions_task_version_uidx
  on public.deliverable_submissions (task_id, version_number)
  where kind = 'task_review' and task_id is not null;

create unique index if not exists deliverable_submissions_project_version_uidx
  on public.deliverable_submissions (project_id, version_number)
  where kind = 'project_completion';

create table if not exists public.deliverable_submission_attachments (
  submission_id uuid not null references public.deliverable_submissions(id) on delete cascade,
  attachment_id uuid not null references public.attachments(id) on delete cascade,
  primary key (submission_id, attachment_id)
);

create table if not exists public.message_attachments (
  message_id uuid not null references public.messages(id) on delete cascade,
  attachment_id uuid not null references public.attachments(id) on delete cascade,
  primary key (message_id, attachment_id)
);

alter table public.deliverable_submissions enable row level security;
alter table public.deliverable_submission_attachments enable row level security;
alter table public.message_attachments enable row level security;

revoke all on table public.deliverable_submissions from anon, authenticated;
revoke all on table public.deliverable_submission_attachments from anon, authenticated;
revoke all on table public.message_attachments from anon, authenticated;

grant select on table public.deliverable_submissions to authenticated;
grant select on table public.deliverable_submission_attachments to authenticated;
grant select on table public.message_attachments to authenticated;

create or replace function public.can_view_deliverable_submission(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.deliverable_submissions d
    where d.id = p_id
      and d.organization_id = public.current_org_id()
      and public.can_view_project(d.project_id)
  );
$$;

revoke all on function public.can_view_deliverable_submission(uuid) from public, anon;
grant execute on function public.can_view_deliverable_submission(uuid) to authenticated;

drop policy if exists deliverable_submissions_select on public.deliverable_submissions;
create policy deliverable_submissions_select on public.deliverable_submissions for select to authenticated
  using (public.can_view_deliverable_submission(id));

drop policy if exists deliverable_submission_attachments_select on public.deliverable_submission_attachments;
create policy deliverable_submission_attachments_select on public.deliverable_submission_attachments for select to authenticated
  using (public.can_view_deliverable_submission(submission_id));

drop policy if exists message_attachments_select on public.message_attachments;
create policy message_attachments_select on public.message_attachments for select to authenticated
  using (
    exists (
      select 1
      from public.messages m
      join public.conversations c on c.id = m.conversation_id
      join public.projects p on p.id = c.project_id
      where m.id = message_id
        and p.organization_id = public.current_org_id()
        and public.can_view_project(p.id)
    )
  );

-- Attach files to a new versioned task-review submission when submitting for review.
create or replace function public.rpc_task_submit_review(
  p_task_id uuid,
  p_comment text default '',
  p_attachment_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
  a public.approvals;
  mgr uuid;
  org uuid := public.current_org_id();
  ver int;
  sid uuid;
  aid uuid;
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or not public.can_view_project(t.project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.is_task_assignee(t.id) and not public.is_manager() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.status not in ('in_progress', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.checklist_items c
    where c.task_id = t.id and c.required and not c.is_done
  ) then
    raise exception 'checklist' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.tasks s
    where s.parent_id = t.id and coalesce(s.archived, false) = false and s.status <> 'done'
  ) then
    raise exception 'subtasks' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.approvals x where x.task_id = t.id and x.status = 'pending') then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  perform set_config('app.task_rpc', '1', true);
  update public.tasks set status = 'in_review' where id = t.id;
  insert into public.approvals (task_id, requested_by_id, comment, status)
  values (t.id, auth.uid(), coalesce(trim(p_comment), ''), 'pending')
  returning * into a;

  select coalesce(max(version_number), 0) + 1 into ver
  from public.deliverable_submissions
  where kind = 'task_review' and task_id = t.id;

  insert into public.deliverable_submissions (
    organization_id, kind, project_id, task_id, approval_id, version_number, note, created_by_id
  ) values (
    org, 'task_review', t.project_id, t.id, a.id, ver, coalesce(trim(p_comment), ''), auth.uid()
  ) returning id into sid;

  if p_attachment_ids is not null then
    foreach aid in array p_attachment_ids loop
      if not public.can_read_attachment(aid) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      update public.attachments
        set project_id = coalesce(project_id, t.project_id),
            task_id = coalesce(task_id, t.id),
            brand_id = coalesce(brand_id, (select brand_id from public.projects where id = t.project_id)),
            version = greatest(version, ver)
        where id = aid and organization_id = org and not archived;
      insert into public.deliverable_submission_attachments (submission_id, attachment_id)
      values (sid, aid)
      on conflict do nothing;
    end loop;
  end if;

  select primary_manager_id into mgr from public.projects where id = t.project_id;
  if mgr is not null then
    if not exists (
      select 1 from public.notifications n where n.dedup_key = 'review:' || a.id::text
    ) then
      insert into public.notifications (recipient_id, kind, message, url, dedup_key)
      values (
        mgr, 'task_review', 'Шинэ хяналт: ' || left(t.title, 80),
        '/approvals', 'review:' || a.id::text
      );
    end if;
  end if;

  return jsonb_build_object(
    'approval_id', a.id,
    'submission_id', sid,
    'version_number', ver,
    'status', 'in_review'
  );
end;
$$;

-- Replace the legacy 2-arg signature so PostgREST has a single unambiguous RPC.
drop function if exists public.rpc_task_submit_review(uuid, text);
revoke all on function public.rpc_task_submit_review(uuid, text, uuid[]) from public, anon;
grant execute on function public.rpc_task_submit_review(uuid, text, uuid[]) to authenticated;

create or replace function public.rpc_link_project_completion_files(
  p_project_id uuid,
  p_attachment_ids uuid[],
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  ver int;
  sid uuid;
  aid uuid;
begin
  if not public.has_permission('project.schedule.update') and public.current_role() not in ('manager', 'super_admin', 'ceo') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not public.can_view_project(p_project_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(max(version_number), 0) + 1 into ver
  from public.deliverable_submissions
  where kind = 'project_completion' and project_id = p_project_id;

  insert into public.deliverable_submissions (
    organization_id, kind, project_id, version_number, note, created_by_id
  ) values (
    org, 'project_completion', p_project_id, ver, coalesce(trim(p_note), ''), auth.uid()
  ) returning id into sid;

  foreach aid in array coalesce(p_attachment_ids, '{}'::uuid[]) loop
    if not public.can_read_attachment(aid) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    update public.attachments
      set project_id = coalesce(project_id, p_project_id),
          brand_id = coalesce(brand_id, (select brand_id from public.projects where id = p_project_id)),
          version = greatest(version, ver)
      where id = aid and organization_id = org and not archived;
    insert into public.deliverable_submission_attachments (submission_id, attachment_id)
    values (sid, aid)
    on conflict do nothing;
  end loop;

  return jsonb_build_object('submission_id', sid, 'version_number', ver);
end;
$$;

revoke all on function public.rpc_link_project_completion_files(uuid, uuid[], text) from public, anon;
grant execute on function public.rpc_link_project_completion_files(uuid, uuid[], text) to authenticated;

create or replace function public.rpc_list_deliverable_submissions(
  p_project_id uuid default null,
  p_task_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return coalesce((
    select jsonb_agg(row_data order by version_number desc)
    from (
      select jsonb_build_object(
        'id', d.id,
        'kind', d.kind,
        'project_id', d.project_id,
        'task_id', d.task_id,
        'approval_id', d.approval_id,
        'version_number', d.version_number,
        'note', d.note,
        'created_by_id', d.created_by_id,
        'created_at', d.created_at,
        'attachments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'attachment_id', a.id,
            'name', a.name,
            'kind', a.kind,
            'mime', a.mime,
            'size', a.size,
            'version', a.version
          ) order by a.name)
          from public.deliverable_submission_attachments l
          join public.attachments a on a.id = l.attachment_id
          where l.submission_id = d.id
        ), '[]'::jsonb)
      ) as row_data,
      d.version_number
      from public.deliverable_submissions d
      where d.organization_id = public.current_org_id()
        and public.can_view_project(d.project_id)
        and (p_project_id is null or d.project_id = p_project_id)
        and (p_task_id is null or d.task_id = p_task_id)
    ) q
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_list_deliverable_submissions(uuid, uuid) from public, anon;
grant execute on function public.rpc_list_deliverable_submissions(uuid, uuid) to authenticated;

create or replace function public.rpc_send_chat_message(
  p_conversation_id uuid,
  p_body text,
  p_attachment_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  proj uuid;
  mid uuid;
  aid uuid;
  org uuid := public.current_org_id();
begin
  if not public.is_internal() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select c.project_id into proj
  from public.conversations c
  join public.projects p on p.id = c.project_id
  where c.id = p_conversation_id
    and p.organization_id = org
    and public.can_view_project(p.id)
    and not p.archived
    and p.status <> 'done';
  if proj is null then
    raise exception 'read_only' using errcode = '42501';
  end if;
  if trim(coalesce(p_body, '')) = '' and (p_attachment_ids is null or array_length(p_attachment_ids, 1) is null) then
    raise exception 'validation' using errcode = '22023';
  end if;

  insert into public.messages (conversation_id, sender_id, body)
  values (p_conversation_id, auth.uid(), coalesce(trim(p_body), ''))
  returning id into mid;

  if p_attachment_ids is not null then
    foreach aid in array p_attachment_ids loop
      if not public.can_read_attachment(aid) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      update public.attachments
        set project_id = coalesce(project_id, proj),
            brand_id = coalesce(brand_id, (select brand_id from public.projects where id = proj))
        where id = aid and organization_id = org and not archived;
      insert into public.message_attachments (message_id, attachment_id)
      values (mid, aid)
      on conflict do nothing;
    end loop;
  end if;

  return jsonb_build_object('id', mid);
end;
$$;

revoke all on function public.rpc_send_chat_message(uuid, text, uuid[]) from public, anon;
grant execute on function public.rpc_send_chat_message(uuid, text, uuid[]) to authenticated;

create or replace function public.rpc_rename_attachment(p_attachment_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.attachments;
begin
  if trim(coalesce(p_name, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into a from public.attachments where id = p_attachment_id for update;
  if not found or a.organization_id <> public.current_org_id() or a.archived then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.uploaded_by_id <> auth.uid()
     and not public.has_permission('project.approve')
     and public.current_role() not in ('super_admin', 'ceo', 'manager') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if a.project_id is not null and not public.can_view_project(a.project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.attachments set name = left(trim(p_name), 200) where id = a.id
  returning * into a;
  return jsonb_build_object('id', a.id, 'name', a.name);
end;
$$;

revoke all on function public.rpc_rename_attachment(uuid, text) from public, anon;
grant execute on function public.rpc_rename_attachment(uuid, text) to authenticated;
