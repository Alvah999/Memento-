create table public.project_review_feedback (
  project_id uuid primary key references public.projects(id) on delete cascade,
  note text not null check (length(note) between 1 and 500)
);
alter table public.project_review_feedback enable row level security;
revoke all on public.project_review_feedback from public, anon, authenticated;
grant select on public.project_review_feedback to authenticated;
create policy project_review_feedback_staff_read on public.project_review_feedback for select to authenticated
  using ((select public.is_internal()) and public.can_view_project(project_id));

create function public.guard_project_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status in ('review', 'done')
     and exists (
       select 1 from public.tasks
       where project_id = old.id and not archived and status <> 'done'
     ) then
    raise exception 'open_tasks' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_project_review() from public, anon, authenticated;
create trigger guard_project_review before update of status on public.projects
  for each row execute function public.guard_project_review();

create or replace function public.rpc_project_request_revisions(p_project_id uuid, p_reason text default '')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
  reason text := trim(coalesce(p_reason, ''));
  next_status public.project_status;
begin
  perform public.require_privileged_mfa();
  if not public.has_permission('project.approve') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(reason) not between 1 and 500 then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into project from public.projects where id = p_project_id for update;
  if not found or not public.can_view_project(project.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if project.archived or project.status not in ('planned', 'review') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  -- Pending intake stays inactive until the existing approval RPC activates it.
  next_status := case when project.status = 'planned' then 'planned' else 'revision' end;
  perform set_config('app.project_rpc', '1', true);
  update public.projects set status = next_status, updated_at = now()
    where id = project.id;
  perform set_config('app.project_rpc', '', true);
  insert into public.project_review_feedback (project_id, note) values (project.id, reason)
    on conflict (project_id) do update set note = excluded.note;
  perform public.admin_write_audit('project.request_revisions', 'project', project.id, reason);
  if project.primary_manager_id is not null and project.primary_manager_id <> auth.uid() then
    insert into public.notifications (recipient_id, kind, message, url)
      select m.user_id, 'approval', 'Төсөл засварт буцлаа: ' || left(project.name, 80), '/projects/' || project.id
      from public.memberships m
      where m.organization_id = project.organization_id and m.user_id = project.primary_manager_id
        and m.status = 'active' and m.role <> 'client';
  end if;
  return jsonb_build_object('id', project.id, 'status', next_status);
end;
$$;

create table public.task_dependencies (
  task_id uuid not null references public.tasks(id) on delete cascade,
  prerequisite_id uuid not null references public.tasks(id) on delete cascade,
  primary key (task_id, prerequisite_id),
  check (task_id <> prerequisite_id)
);
create index task_dependencies_prerequisite_idx on public.task_dependencies(prerequisite_id);
alter table public.task_dependencies enable row level security;
revoke all on public.task_dependencies from public, anon, authenticated;
grant select on public.task_dependencies to authenticated;
create policy task_dependencies_scoped_read on public.task_dependencies for select to authenticated
  using ((select public.is_internal()) and exists (select 1 from public.tasks t where t.id = task_id and not t.archived));

create function public.rpc_set_task_dependency(p_task_id uuid, p_prerequisite_id uuid, p_remove boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
  target public.tasks;
begin
  if not (public.has_permission('task.assign') or public.has_permission('project.schedule.update')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select p.* into project from public.projects p join public.tasks t on t.project_id = p.id
    where t.id = p_task_id and public.can_view_project(p.id) and public.can_manage_brand(p.brand_id)
    for no key update of p;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into target from public.tasks where id = p_task_id for update;
  if project.archived or project.status not in ('planned', 'in_progress', 'revision')
     or target.archived or target.status not in ('todo', 'revision') then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  if p_remove then
    delete from public.task_dependencies where task_id = p_task_id and prerequisite_id = p_prerequisite_id;
    return;
  end if;
  if p_task_id = p_prerequisite_id or not exists (
    select 1 from public.tasks where id = p_prerequisite_id and project_id = project.id and not archived
  ) or exists (
    with recursive edges(source, destination) as (
      select d.task_id, d.prerequisite_id from public.task_dependencies d
        join public.tasks t on t.id = d.task_id where t.project_id = project.id and not t.archived
      union all
      select parent_id, id from public.tasks where project_id = project.id and parent_id is not null and not archived
    ), upstream(id) as (
      select p_prerequisite_id
      union
      select e.destination from edges e join upstream u on u.id = e.source
    )
    select 1 from upstream where id = p_task_id
  ) then
    raise exception 'invalid_dependency' using errcode = '22023';
  end if;
  insert into public.task_dependencies(task_id, prerequisite_id)
    values (p_task_id, p_prerequisite_id) on conflict do nothing;
end;
$$;
revoke all on function public.rpc_set_task_dependency(uuid, uuid, boolean) from public, anon;
grant execute on function public.rpc_set_task_dependency(uuid, uuid, boolean) to authenticated;

create function public.guard_task_dependencies() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status in ('in_progress', 'in_review', 'done')
     and exists (
       select 1 from public.task_dependencies d join public.tasks t on t.id = d.prerequisite_id
       where d.task_id = old.id and not t.archived and t.status <> 'done'
     ) then
    raise exception 'blocked_dependency' using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status and new.status = 'done' and exists (
    with recursive children(id, status) as (
      select id, status from public.tasks where parent_id = old.id and not archived
      union
      select t.id, t.status from public.tasks t join children c on t.parent_id = c.id where not t.archived
    )
    select 1 from children where status <> 'done'
  ) then
    raise exception 'open_tasks' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_task_dependencies() from public, anon, authenticated;
create trigger guard_task_dependencies before update of status on public.tasks
  for each row execute function public.guard_task_dependencies();

create function public.notify_project_chat() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select m.user_id, 'chat', 'Шинэ мессеж: ' || left(p.name, 80),
         '/chats?chat=' || new.conversation_id, 'chat:' || new.id
  from public.conversations c
  join public.projects p on p.id = c.project_id
  join public.project_members pm on pm.project_id = p.id
  join public.memberships m on m.organization_id = p.organization_id and m.user_id = pm.user_id
  where c.id = new.conversation_id and m.user_id <> new.sender_id
    and m.status = 'active' and m.role in ('super_admin', 'ceo', 'manager', 'employee')
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.notify_project_chat() from public, anon, authenticated;
create trigger notify_project_chat after insert on public.messages
  for each row execute function public.notify_project_chat();

create function public.rpc_mark_chat_read(p_conversation_id uuid, p_message_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  read_through timestamptz;
begin
  select m.created_at into read_through
  from public.messages m join public.conversations c on c.id = m.conversation_id
  where m.id = p_message_id and c.id = p_conversation_id
    and public.is_internal() and public.can_view_project(c.project_id);
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.read_cursors (conversation_id, user_id, last_read_at)
    values (p_conversation_id, auth.uid(), read_through)
  on conflict (conversation_id, user_id) do update
    set last_read_at = greatest(public.read_cursors.last_read_at, excluded.last_read_at);
end;
$$;
revoke all on function public.rpc_mark_chat_read(uuid, uuid) from public, anon;
grant execute on function public.rpc_mark_chat_read(uuid, uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime' and not puballtables)
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
     ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

create function public.rpc_create_recurring_calendar_event(
  p_title text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_project_id uuid, p_description text, p_recurrence jsonb
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  event public.calendar_events;
begin
  select * into event from public.rpc_create_calendar_event(p_title, p_starts_at, p_ends_at, p_project_id, p_description);
  perform public.rpc_set_calendar_recurrence(
    event.id, p_recurrence->>'frequency', coalesce((p_recurrence->>'interval')::int, 1),
    case when jsonb_typeof(p_recurrence->'byweekday') = 'array' then
      array(select value::int from jsonb_array_elements_text(p_recurrence->'byweekday')) end,
    (p_recurrence->>'endsOn')::date, (p_recurrence->>'countLimit')::int,
    coalesce(p_recurrence->>'timezone', 'Asia/Ulaanbaatar'), true
  );
  return jsonb_build_object('id', event.id);
end;
$$;
revoke all on function public.rpc_create_recurring_calendar_event(text, timestamptz, timestamptz, uuid, text, jsonb)
  from public, anon;
grant execute on function public.rpc_create_recurring_calendar_event(text, timestamptz, timestamptz, uuid, text, jsonb)
  to authenticated;
