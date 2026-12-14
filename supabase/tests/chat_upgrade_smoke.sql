-- Chat upgrade smoke: DM send, reply/edit/react/pin/search, mark-read via can_read_chat.
begin;
do $$
declare
  brand uuid;
  sa uuid;
  peer uuid;
  chat uuid;
  mid uuid;
  mid2 uuid;
  search_count int;
begin
  select b.id, sa_u.user_id, peer_u.user_id
    into brand, sa, peer
  from public.brands b
  join lateral (
    select e.user_id from public.chat_brand_people(b.id) e
    join public.memberships m on m.user_id = e.user_id and m.status = 'active' and m.role = 'super_admin'
    limit 1
  ) sa_u on true
  join lateral (
    select e.user_id from public.chat_brand_people(b.id) e
    where e.user_id <> sa_u.user_id
    limit 1
  ) peer_u on true
  limit 1;

  if brand is null or sa is null or peer is null then
    raise exception 'need brand with sa+peer in chat_brand_people';
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', sa, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  chat := public.rpc_create_chat('direct', brand, array[peer], '');
  mid := (public.rpc_send_chat_message(chat, 'hello upgrade peer', null, null)->>'id')::uuid;
  mid2 := (public.rpc_send_chat_message(chat, 'reply body', null, mid)->>'id')::uuid;
  perform public.rpc_edit_chat_message(mid2, 'reply body edited');
  perform public.rpc_toggle_chat_reaction(mid, '👍');
  perform public.rpc_toggle_chat_pin(mid);
  perform public.rpc_mark_chat_read(chat, mid2);

  select count(*) into search_count
  from public.rpc_search_chat_messages(chat, 'edited', 10);
  if search_count < 1 then raise exception 'search missed edited message'; end if;

  if not exists (select 1 from public.message_reactions where message_id = mid and emoji = '👍') then
    raise exception 'reaction missing';
  end if;
  if not exists (select 1 from public.message_pins where message_id = mid) then
    raise exception 'pin missing';
  end if;

  execute 'reset role';
end;
$$;
rollback;
select 'chat_upgrade_smoke' as result, true as ok;
