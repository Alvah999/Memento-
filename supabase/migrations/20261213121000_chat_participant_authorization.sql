alter table public.conversations
  alter column project_id drop not null,
  add column kind text not null default 'project',
  add column brand_id uuid references public.brands(id),
  add column title text not null default '',
  add column direct_key text unique,
  add constraint conversation_kind_scope check (
    (kind = 'project' and project_id is not null and brand_id is null and direct_key is null and title = '')
    or (kind = 'direct' and project_id is null and brand_id is not null and direct_key is not null and title = '')
    or (kind = 'group' and project_id is null and brand_id is not null and direct_key is null and length(title) between 1 and 120)
  );

create table public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  manages_group boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index conversation_participants_user_idx on public.conversation_participants(user_id, conversation_id);
alter table public.conversation_participants enable row level security;
revoke all on table public.conversation_participants from public, anon, authenticated;

-- Match Django's internal brand directory without changing the general brand policies.
create function public.chat_brand_people(p_brand_id uuid)
returns table(user_id uuid)
language sql stable security definer set search_path = ''
as $$
  select m.user_id
  from public.brands b
  join public.memberships m on m.organization_id = b.organization_id
  where b.id = p_brand_id and m.status = 'active'
    and (
      m.role in ('super_admin', 'ceo')
      or (m.role = 'manager' and (
        m.user_id = b.primary_manager_id or exists (
          select 1 from public.brand_members bm where bm.brand_id = b.id and bm.user_id = m.user_id
        )
      ))
      or (m.role = 'employee' and exists (
        select 1 from public.projects p
        join public.project_members pm on pm.project_id = p.id
        where p.brand_id = b.id and pm.user_id = m.user_id
      ))
    );
$$;
revoke all on function public.chat_brand_people(uuid) from public, anon, authenticated;

create function public.can_read_chat(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id and (
      (c.kind = 'project' and public.can_view_project(c.project_id))
      or (
        c.kind in ('direct', 'group') and public.is_internal() and public.can_view_brand(c.brand_id)
        and exists (select 1 from public.chat_brand_people(c.brand_id) e where e.user_id = auth.uid())
        and exists (
          select 1 from public.conversation_participants cp
          where cp.conversation_id = c.id and cp.user_id = auth.uid()
        )
      )
    )
  );
$$;
revoke all on function public.can_read_chat(uuid) from public, anon;
grant execute on function public.can_read_chat(uuid) to authenticated;

alter policy conversations_select on public.conversations using (public.can_read_chat(id));
alter policy messages_select on public.messages using (public.can_read_chat(conversation_id));
alter policy read_cursors_all on public.read_cursors
  using (user_id = auth.uid() and public.can_read_chat(conversation_id))
  with check (user_id = auth.uid() and public.can_read_chat(conversation_id));

create function public.rpc_chat_candidates(p_brand_id uuid)
returns table(id uuid, name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_internal() or not public.can_view_brand(p_brand_id)
     or not exists (select 1 from public.chat_brand_people(p_brand_id) e where e.user_id = auth.uid()) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
    select p.id, concat_ws(' ', nullif(p.first_name, ''), nullif(p.last_name, ''))
    from public.chat_brand_people(p_brand_id) e
    join public.profiles p on p.id = e.user_id where p.id <> auth.uid()
    order by p.first_name, p.id;
end;
$$;

create function public.chat_validate_people(p_brand_id uuid, p_participant_ids uuid[])
returns uuid[] language plpgsql stable security definer set search_path = ''
as $$
declare
  people uuid[];
begin
  if p_participant_ids is null or cardinality(p_participant_ids) > 100 or array_position(p_participant_ids, null) is not null then
    raise exception 'validation' using errcode = '22023';
  end if;
  select array_agg(distinct id order by id) into people
  from unnest(array_append(p_participant_ids, auth.uid())) as x(id);
  if exists (
    select unnest(people)
    except select e.user_id from public.chat_brand_people(p_brand_id) e
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return people;
end;
$$;
revoke all on function public.chat_validate_people(uuid, uuid[]) from public, anon, authenticated;

create function public.rpc_create_chat(
  p_kind text, p_brand_id uuid, p_participant_ids uuid[], p_title text default ''
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  people uuid[];
  chat_id uuid;
  existing_brand uuid;
  dm_key text;
  chat_title text := btrim(coalesce(p_title, ''));
begin
  if not public.is_internal() or not public.can_view_brand(p_brand_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  people := public.chat_validate_people(p_brand_id, p_participant_ids);
  if p_kind = 'direct' and cardinality(people) = 2 and chat_title = '' then
    dm_key := public.current_org_id()::text || ':' || array_to_string(people, ':');
    insert into public.conversations (kind, brand_id, direct_key)
    values ('direct', p_brand_id, dm_key)
    on conflict (direct_key) do nothing returning id into chat_id;
    if chat_id is null then
      select c.id, c.brand_id into chat_id, existing_brand from public.conversations c where c.direct_key = dm_key;
      if not public.can_read_chat(chat_id) then
        raise exception 'not_found' using errcode = 'P0002';
      end if;
      perform public.chat_validate_people(existing_brand, people);
      return chat_id;
    end if;
  elsif p_kind = 'group' and cardinality(people) >= 2 and length(chat_title) between 1 and 120 then
    insert into public.conversations (kind, brand_id, title)
    values ('group', p_brand_id, chat_title) returning id into chat_id;
  else
    raise exception 'validation' using errcode = '22023';
  end if;
  insert into public.conversation_participants (conversation_id, user_id, manages_group)
    select chat_id, x.id, p_kind = 'group' and x.id = auth.uid() from unnest(people) as x(id);
  return chat_id;
end;
$$;

create function public.rpc_chat_participants(p_conversation_id uuid)
returns table(id uuid, name text, manages_group boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  brand uuid;
begin
  select c.brand_id into brand from public.conversations c
  where c.id = p_conversation_id and c.kind in ('direct', 'group') and public.can_read_chat(c.id);
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return query
    select p.id, concat_ws(' ', nullif(p.first_name, ''), nullif(p.last_name, '')), cp.manages_group
    from public.conversation_participants cp
    join public.chat_brand_people(brand) e on e.user_id = cp.user_id
    join public.profiles p on p.id = cp.user_id
    where cp.conversation_id = p_conversation_id
    order by cp.joined_at, cp.user_id;
end;
$$;

create function public.rpc_set_chat_participants(p_conversation_id uuid, p_participant_ids uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  brand uuid;
  people uuid[];
begin
  select c.brand_id into brand from public.conversations c
  where c.id = p_conversation_id and c.kind = 'group' and public.can_read_chat(c.id) for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not exists (
    select 1 from public.conversation_participants cp
    where cp.conversation_id = p_conversation_id and cp.user_id = auth.uid() and cp.manages_group
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  people := public.chat_validate_people(brand, p_participant_ids);
  delete from public.read_cursors r
  where r.conversation_id = p_conversation_id and not (r.user_id = any(people));
  delete from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id and not (cp.user_id = any(people));
  insert into public.conversation_participants (conversation_id, user_id)
    select p_conversation_id, x.id from unnest(people) as x(id)
    on conflict (conversation_id, user_id) do nothing;
end;
$$;

revoke all on function public.rpc_chat_candidates(uuid), public.rpc_create_chat(text, uuid, uuid[], text),
  public.rpc_chat_participants(uuid), public.rpc_set_chat_participants(uuid, uuid[]) from public, anon;
grant execute on function public.rpc_chat_candidates(uuid), public.rpc_create_chat(text, uuid, uuid[], text),
  public.rpc_chat_participants(uuid), public.rpc_set_chat_participants(uuid, uuid[]) to authenticated;
