-- UP: Block cross-project/brand attachment re-home; hide archived from can_read.
-- DOWN: restore prior coalesce re-home + can_read without archived gate (not recommended).

create or replace function public.can_read_attachment(a_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.attachments a
    where a.id = a_id
      and a.organization_id = public.current_org_id()
      and coalesce(a.archived, false) = false
      and (
        public.current_role() in ('super_admin', 'ceo')
        or a.uploaded_by_id = auth.uid()
        or exists (
          select 1 from public.attachment_shares s
          where s.attachment_id = a.id and s.user_id = auth.uid()
        )
        or (a.project_id is not null and public.can_view_project(a.project_id))
        or (
          public.current_role() = 'manager'
          and a.brand_id is not null
          and public.can_manage_brand(a.brand_id)
        )
      )
  );
$$;

create or replace function public.assert_attachment_linkable(p_attachment_id uuid, p_project_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  a public.attachments;
  target_brand uuid;
begin
  select * into a from public.attachments where id = p_attachment_id;
  if not found or a.organization_id <> public.current_org_id() or coalesce(a.archived, false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select brand_id into target_brand from public.projects where id = p_project_id;
  if target_brand is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.project_id is not null and a.project_id <> p_project_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if a.brand_id is not null and a.brand_id <> target_brand then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.assert_attachment_linkable(uuid, uuid) from public, anon;
grant execute on function public.assert_attachment_linkable(uuid, uuid) to authenticated;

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
      perform public.assert_attachment_linkable(aid, t.project_id);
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
    perform public.assert_attachment_linkable(aid, p_project_id);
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
      perform public.assert_attachment_linkable(aid, proj);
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
