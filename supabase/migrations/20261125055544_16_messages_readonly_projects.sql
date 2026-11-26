-- UP: block message inserts on archived or done projects (Django ChatMessageView parity)
-- DOWN: restore messages_insert from 20261125_07_rls_hardening.sql

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.conversations c
      join public.projects p on p.id = c.project_id
      where c.id = conversation_id
        and public.can_view_project(c.project_id)
        and p.archived = false
        and p.status <> 'done'
    )
  );
