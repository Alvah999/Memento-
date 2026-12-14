-- Chat upgrade: DM/group send path, reply/edit/delete, reactions, pins, mentions,
-- search, read receipts for peers, notifications for non-project chats.
-- Additive only; preserves project chat behavior.

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
alter table public.messages
  add column if not exists parent_id uuid references public.messages(id) on delete set null,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at, id);
create index if not exists messages_parent_idx on public.messages (parent_id)
  where parent_id is not null;

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (message_id, user_id, emoji)
);
create index if not exists message_reactions_message_idx on public.message_reactions (message_id);
alter table public.message_reactions enable row level security;
revoke all on table public.message_reactions from public, anon;
grant select, insert, delete on table public.message_reactions to authenticated;

create table if not exists public.message_pins (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  pinned_by uuid not null references public.profiles(id) on delete cascade,
  pinned_at timestamptz not null default timezone('utc', now()),
  primary key (conversation_id, message_id)
);
create index if not exists message_pins_conversation_idx on public.message_pins (conversation_id, pinned_at desc);
alter table public.message_pins enable row level security;
revoke all on table public.message_pins from public, anon;
grant select, insert, delete on table public.message_pins to authenticated;

create table if not exists public.message_mentions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (message_id, user_id)
);
alter table public.message_mentions enable row level security;
revoke all on table public.message_mentions from public, anon;
grant select on table public.message_mentions to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: allow DM/group inserts + attachment visibility via can_read_chat
-- ---------------------------------------------------------------------------
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_internal()
    and public.can_read_chat(conversation_id)
    and deleted_at is null
    and exists (
      select 1 from public.conversations c
      left join public.projects p on p.id = c.project_id
      where c.id = conversation_id
        and (
          (c.kind = 'project' and p.id is not null and not p.archived and p.status <> 'done')
          or c.kind in ('direct', 'group')
        )
    )
  );

drop policy if exists messages_update_own on public.messages;
create policy messages_update_own on public.messages for update to authenticated
  using (sender_id = auth.uid() and public.can_read_chat(conversation_id))
  with check (sender_id = auth.uid() and public.can_read_chat(conversation_id));

drop policy if exists message_attachments_select on public.message_attachments;
create policy message_attachments_select on public.message_attachments for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.can_read_chat(m.conversation_id)
    )
  );

drop policy if exists message_reactions_select on public.message_reactions;
create policy message_reactions_select on public.message_reactions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.can_read_chat(m.conversation_id)
    )
  );
drop policy if exists message_reactions_insert on public.message_reactions;
create policy message_reactions_insert on public.message_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.can_read_chat(m.conversation_id) and m.deleted_at is null
    )
  );
drop policy if exists message_reactions_delete on public.message_reactions;
create policy message_reactions_delete on public.message_reactions for delete to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.can_read_chat(m.conversation_id)
    )
  );

drop policy if exists message_pins_select on public.message_pins;
create policy message_pins_select on public.message_pins for select to authenticated
  using (public.can_read_chat(conversation_id));
drop policy if exists message_pins_insert on public.message_pins;
create policy message_pins_insert on public.message_pins for insert to authenticated
  with check (
    pinned_by = auth.uid()
    and public.can_read_chat(conversation_id)
    and exists (
      select 1 from public.messages m
      where m.id = message_id and m.conversation_id = conversation_id and m.deleted_at is null
    )
  );
drop policy if exists message_pins_delete on public.message_pins;
create policy message_pins_delete on public.message_pins for delete to authenticated
  using (public.can_read_chat(conversation_id));

drop policy if exists message_mentions_select on public.message_mentions;
create policy message_mentions_select on public.message_mentions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.can_read_chat(m.conversation_id)
    )
  );

-- Own cursor writes; peer receipts via rpc_chat_read_receipts (not broad SELECT).
drop policy if exists read_cursors_all on public.read_cursors;
drop policy if exists read_cursors_select on public.read_cursors;
drop policy if exists read_cursors_upsert on public.read_cursors;
drop policy if exists read_cursors_update on public.read_cursors;
create policy read_cursors_select on public.read_cursors for select to authenticated
  using (user_id = auth.uid() and public.can_read_chat(conversation_id));
create policy read_cursors_upsert on public.read_cursors for insert to authenticated
  with check (user_id = auth.uid() and public.can_read_chat(conversation_id));
create policy read_cursors_update on public.read_cursors for update to authenticated
  using (user_id = auth.uid() and public.can_read_chat(conversation_id))
  with check (user_id = auth.uid() and public.can_read_chat(conversation_id));

create or replace function public.rpc_chat_read_receipts(p_conversation_id uuid)
returns table(user_id uuid, name text, last_read_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.can_read_chat(p_conversation_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
    select rc.user_id,
           coalesce(nullif(trim(concat_ws(' ', pr.first_name, pr.last_name)), ''), '—'),
           rc.last_read_at
    from public.read_cursors rc
    join public.profiles pr on pr.id = rc.user_id
    where rc.conversation_id = p_conversation_id
      and rc.user_id <> auth.uid()
    order by rc.last_read_at desc;
end;
$$;
revoke all on function public.rpc_chat_read_receipts(uuid) from public, anon;
grant execute on function public.rpc_chat_read_receipts(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.chat_can_write(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversations c
    left join public.projects p on p.id = c.project_id
    where c.id = p_conversation_id
      and public.is_internal()
      and public.can_read_chat(c.id)
      and (
        (c.kind = 'project' and p.id is not null and not p.archived and p.status <> 'done')
        or c.kind in ('direct', 'group')
      )
  );
$$;
revoke all on function public.chat_can_write(uuid) from public, anon;
grant execute on function public.chat_can_write(uuid) to authenticated;

create or replace function public.chat_parse_mentions(p_body text, p_conversation_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  names text[];
  ids uuid[] := '{}';
begin
  select array_agg(distinct lower(m[1])) into names
  from regexp_matches(coalesce(p_body, ''), '@([A-Za-zА-Яа-яЁёӨөҮү0-9_.-]{2,40})', 'g') as m;
  if names is null then
    return '{}';
  end if;
  select coalesce(array_agg(distinct p.id), '{}') into ids
  from public.profiles p
  where public.can_read_chat(p_conversation_id)
    and (
      lower(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '')) = any (names)
      or lower(nullif(p.first_name, '')) = any (names)
      or lower(split_part(coalesce(p.email, ''), '@', 1)) = any (names)
    )
    and (
      exists (
        select 1 from public.conversations c
        where c.id = p_conversation_id and c.kind = 'project'
          and exists (
            select 1 from public.project_members pm
            where pm.project_id = c.project_id and pm.user_id = p.id
          )
      )
      or exists (
        select 1 from public.conversation_participants cp
        where cp.conversation_id = p_conversation_id and cp.user_id = p.id
      )
    );
  return ids;
end;
$$;
revoke all on function public.chat_parse_mentions(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Send / mark-read / notify (DM + group + project)
-- ---------------------------------------------------------------------------
drop function if exists public.rpc_send_chat_message(uuid, text, uuid[]);
create or replace function public.rpc_send_chat_message(
  p_conversation_id uuid,
  p_body text,
  p_attachment_ids uuid[] default null,
  p_parent_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  conv public.conversations;
  mid uuid;
  aid uuid;
  org uuid := public.current_org_id();
  parent public.messages;
  mention_ids uuid[];
  uid uuid;
begin
  if not public.chat_can_write(p_conversation_id) then
    raise exception 'read_only' using errcode = '42501';
  end if;
  select * into conv from public.conversations where id = p_conversation_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if trim(coalesce(p_body, '')) = '' and (p_attachment_ids is null or array_length(p_attachment_ids, 1) is null) then
    raise exception 'validation' using errcode = '22023';
  end if;
  if p_parent_id is not null then
    select * into parent from public.messages
    where id = p_parent_id and conversation_id = p_conversation_id and deleted_at is null;
    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.messages (conversation_id, sender_id, body, parent_id)
  values (p_conversation_id, auth.uid(), coalesce(trim(p_body), ''), p_parent_id)
  returning id into mid;

  if p_attachment_ids is not null then
    foreach aid in array p_attachment_ids loop
      if not public.can_read_attachment(aid) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      if conv.kind = 'project' then
        perform public.assert_attachment_linkable(aid, conv.project_id);
        update public.attachments
          set project_id = coalesce(project_id, conv.project_id),
              brand_id = coalesce(brand_id, (select brand_id from public.projects where id = conv.project_id))
          where id = aid and organization_id = org and not archived;
      else
        if exists (
          select 1 from public.attachments a
          where a.id = aid
            and a.brand_id is not null
            and a.brand_id is distinct from conv.brand_id
        ) or exists (
          select 1 from public.attachments a
          join public.projects p on p.id = a.project_id
          where a.id = aid and p.brand_id is distinct from conv.brand_id
        ) then
          raise exception 'forbidden' using errcode = '42501';
        end if;
        update public.attachments
          set brand_id = coalesce(brand_id, conv.brand_id)
          where id = aid and organization_id = org and not archived;
      end if;
      insert into public.message_attachments (message_id, attachment_id)
      values (mid, aid)
      on conflict do nothing;
    end loop;
  end if;

  mention_ids := public.chat_parse_mentions(p_body, p_conversation_id);
  foreach uid in array mention_ids loop
    insert into public.message_mentions (message_id, user_id) values (mid, uid)
    on conflict do nothing;
  end loop;

  return jsonb_build_object('id', mid);
end;
$$;
revoke all on function public.rpc_send_chat_message(uuid, text, uuid[], uuid) from public, anon;
grant execute on function public.rpc_send_chat_message(uuid, text, uuid[], uuid) to authenticated;

create or replace function public.rpc_mark_chat_read(p_conversation_id uuid, p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  read_through timestamptz;
begin
  if not public.is_internal() or not public.can_read_chat(p_conversation_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select m.created_at into read_through
  from public.messages m
  where m.id = p_message_id and m.conversation_id = p_conversation_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.read_cursors (conversation_id, user_id, last_read_at)
    values (p_conversation_id, auth.uid(), read_through)
  on conflict (conversation_id, user_id) do update
    set last_read_at = greatest(public.read_cursors.last_read_at, excluded.last_read_at);
end;
$$;

create or replace function public.notify_project_chat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  conv public.conversations;
  label text;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  select * into conv from public.conversations where id = new.conversation_id;
  if not found then
    return new;
  end if;
  if conv.kind = 'project' then
    select p.name into label from public.projects p where p.id = conv.project_id;
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    select m.user_id, 'chat', 'Шинэ мессеж: ' || left(coalesce(label, 'Чат'), 80),
           '/chats?chat=' || new.conversation_id, 'chat:' || new.id
    from public.project_members pm
    join public.memberships m on m.user_id = pm.user_id
    join public.projects p on p.id = pm.project_id
    where pm.project_id = conv.project_id
      and m.organization_id = p.organization_id
      and m.user_id <> new.sender_id
      and m.status = 'active'
      and m.role in ('super_admin', 'ceo', 'manager', 'employee')
    on conflict do nothing;
  else
    label := case when conv.kind = 'direct' then 'Шууд мессеж' else coalesce(nullif(conv.title, ''), 'Групп') end;
    insert into public.notifications (recipient_id, kind, message, url, dedup_key)
    select cp.user_id, 'chat', 'Шинэ мессеж: ' || left(label, 80),
           '/chats?chat=' || new.conversation_id, 'chat:' || new.id
    from public.conversation_participants cp
    join public.brands b on b.id = conv.brand_id
    join public.memberships m on m.user_id = cp.user_id and m.organization_id = b.organization_id
    where cp.conversation_id = conv.id
      and cp.user_id <> new.sender_id
      and m.status = 'active'
      and m.role in ('super_admin', 'ceo', 'manager', 'employee')
    on conflict do nothing;
  end if;

  -- Mention notifications
  insert into public.notifications (recipient_id, kind, message, url, dedup_key)
  select mm.user_id, 'chat', 'Таныг чат дээр дурдлаа',
         '/chats?chat=' || new.conversation_id, 'chat-mention:' || new.id || ':' || mm.user_id
  from public.message_mentions mm
  where mm.message_id = new.id and mm.user_id <> new.sender_id
  on conflict do nothing;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Edit / soft-delete / react / pin / search
-- ---------------------------------------------------------------------------
create or replace function public.rpc_edit_chat_message(p_message_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.messages;
  mention_ids uuid[];
  uid uuid;
begin
  select * into row from public.messages where id = p_message_id for update;
  if not found or row.deleted_at is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if row.sender_id <> auth.uid() or not public.chat_can_write(row.conversation_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if trim(coalesce(p_body, '')) = '' then
    raise exception 'validation' using errcode = '22023';
  end if;
  update public.messages
    set body = trim(p_body), edited_at = timezone('utc', now())
    where id = row.id
    returning * into row;
  delete from public.message_mentions where message_id = row.id;
  mention_ids := public.chat_parse_mentions(row.body, row.conversation_id);
  foreach uid in array mention_ids loop
    insert into public.message_mentions (message_id, user_id) values (row.id, uid)
    on conflict do nothing;
  end loop;
  return jsonb_build_object('id', row.id, 'body', row.body, 'edited_at', row.edited_at);
end;
$$;

create or replace function public.rpc_delete_chat_message(p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.messages;
begin
  select * into row from public.messages where id = p_message_id for update;
  if not found or row.deleted_at is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if row.sender_id <> auth.uid() or not public.can_read_chat(row.conversation_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.messages
    set deleted_at = timezone('utc', now()), body = ''
    where id = row.id;
  delete from public.message_pins where message_id = row.id;
  delete from public.message_reactions where message_id = row.id;
  return jsonb_build_object('id', row.id, 'deleted', true);
end;
$$;

create or replace function public.rpc_toggle_chat_reaction(p_message_id uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.messages;
  emoji_text text := trim(p_emoji);
  removed boolean := false;
begin
  if emoji_text is null or emoji_text = '' or char_length(emoji_text) > 16 then
    raise exception 'validation' using errcode = '22023';
  end if;
  select * into row from public.messages where id = p_message_id;
  if not found or row.deleted_at is not null or not public.can_read_chat(row.conversation_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.message_reactions r
    where r.message_id = row.id and r.user_id = auth.uid() and r.emoji = emoji_text
  ) then
    delete from public.message_reactions r
    where r.message_id = row.id and r.user_id = auth.uid() and r.emoji = emoji_text;
    removed := true;
  else
    insert into public.message_reactions (message_id, user_id, emoji)
    values (row.id, auth.uid(), emoji_text);
  end if;
  return jsonb_build_object('message_id', row.id, 'emoji', emoji_text, 'removed', removed);
end;
$$;

create or replace function public.rpc_toggle_chat_pin(p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.messages;
  pinned boolean;
begin
  select * into row from public.messages where id = p_message_id;
  if not found or row.deleted_at is not null or not public.can_read_chat(row.conversation_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.message_pins
    where conversation_id = row.conversation_id and message_id = row.id
  ) then
    delete from public.message_pins
    where conversation_id = row.conversation_id and message_id = row.id;
    pinned := false;
  else
    insert into public.message_pins (conversation_id, message_id, pinned_by)
    values (row.conversation_id, row.id, auth.uid())
    on conflict do nothing;
    pinned := true;
  end if;
  return jsonb_build_object('message_id', row.id, 'pinned', pinned);
end;
$$;

create or replace function public.rpc_search_chat_messages(
  p_conversation_id uuid,
  p_query text,
  p_limit int default 40
)
returns table (
  id uuid,
  body text,
  created_at timestamptz,
  sender_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  q text := trim(coalesce(p_query, ''));
  lim int := least(greatest(coalesce(p_limit, 40), 1), 100);
begin
  if not public.can_read_chat(p_conversation_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if char_length(q) < 2 then
    return;
  end if;
  return query
    select m.id,
           m.body,
           m.created_at,
           coalesce(nullif(trim(concat_ws(' ', pr.first_name, pr.last_name)), ''), '—')
    from public.messages m
    join public.profiles pr on pr.id = m.sender_id
    where m.conversation_id = p_conversation_id
      and m.deleted_at is null
      and m.body ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%' escape '\'
    order by m.created_at desc
    limit lim;
end;
$$;

revoke all on function public.rpc_edit_chat_message(uuid, text) from public, anon;
grant execute on function public.rpc_edit_chat_message(uuid, text) to authenticated;
revoke all on function public.rpc_delete_chat_message(uuid) from public, anon;
grant execute on function public.rpc_delete_chat_message(uuid) to authenticated;
revoke all on function public.rpc_toggle_chat_reaction(uuid, text) from public, anon;
grant execute on function public.rpc_toggle_chat_reaction(uuid, text) to authenticated;
revoke all on function public.rpc_toggle_chat_pin(uuid) from public, anon;
grant execute on function public.rpc_toggle_chat_pin(uuid) to authenticated;
revoke all on function public.rpc_search_chat_messages(uuid, text, int) from public, anon;
grant execute on function public.rpc_search_chat_messages(uuid, text, int) to authenticated;

-- Realtime for reactions / pins / read receipts
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
    ) then
      alter publication supabase_realtime add table public.message_reactions;
    end if;
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_pins'
    ) then
      alter publication supabase_realtime add table public.message_pins;
    end if;
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'read_cursors'
    ) then
      alter publication supabase_realtime add table public.read_cursors;
    end if;
  end if;
end;
$$;
