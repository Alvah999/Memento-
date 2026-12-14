begin;
do $$
declare
  org uuid := gen_random_uuid();
  brand uuid := gen_random_uuid();
  other_brand uuid := gen_random_uuid();
  manager uuid := gen_random_uuid();
  colleague uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  admin uuid := gen_random_uuid();
  dm uuid;
  chat_group uuid;
  private_message uuid := gen_random_uuid();
begin
  insert into public.organizations (id, name, slug) values (org, 'Chat smoke', 'chat-smoke-' || org);
  insert into auth.users (id, email, email_confirmed_at)
    select id, id || '@example.test', now() from unnest(array[manager, colleague, outsider, admin]) as t(id);
  insert into public.profiles (id, email, first_name, last_name, is_active)
    select id, id || '@example.test', 'Chat', 'Smoke', true
    from unnest(array[manager, colleague, outsider, admin]) as t(id)
    on conflict (id) do update set is_active = true;
  insert into public.memberships (user_id, organization_id, role, status) values
    (manager, org, 'manager', 'active'), (colleague, org, 'manager', 'active'),
    (outsider, org, 'manager', 'active'), (admin, org, 'super_admin', 'active');
  insert into public.brands (id, organization_id, name, primary_manager_id) values
    (brand, org, 'Shared brand', manager), (other_brand, org, 'Other brand', outsider);
  insert into public.brand_members (brand_id, user_id) values (brand, colleague);

  if has_function_privilege('anon', 'public.rpc_create_chat(text,uuid,uuid[],text)', 'execute')
     or has_table_privilege('authenticated', 'public.conversation_participants', 'select') then
    raise exception 'private chat grants are too broad';
  end if;
  -- aal2 satisfies workspace_session_allowed without inserting auth.mfa_factors rows.
  perform set_config('request.jwt.claims', json_build_object('sub', manager, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if not exists (select 1 from public.rpc_chat_candidates(brand) where id = colleague)
     or exists (select 1 from public.rpc_chat_candidates(brand) where id = outsider) then
    raise exception 'candidate directory crossed brand scope';
  end if;
  dm := public.rpc_create_chat('direct', brand, array[colleague]);
  chat_group := public.rpc_create_chat('group', brand, array[colleague], 'Design');
  begin
    perform public.rpc_create_chat('direct', brand, array[outsider]);
    raise exception 'cross-brand DM was accepted';
  exception when no_data_found then
    null;
  end;
  reset role;
  insert into public.messages (id, conversation_id, sender_id, body)
    values (private_message, dm, manager, 'synthetic private message');

  perform set_config('request.jwt.claims', json_build_object('sub', colleague, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if public.rpc_create_chat('direct', brand, array[manager]) is distinct from dm
     or not exists (select 1 from public.messages where id = private_message)
     or (select count(*) from public.rpc_chat_participants(chat_group)) <> 2 then
    raise exception 'participant access or DM deduplication failed';
  end if;
  begin
    perform public.rpc_set_chat_participants(chat_group, array[]::uuid[]);
    raise exception 'non-manager modified the group';
  exception when insufficient_privilege then
    null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if exists (select 1 from public.conversations where id in (dm, chat_group))
     or exists (select 1 from public.messages where id = private_message) then
    raise exception 'nonparticipant admin could read private chat';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', manager, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.rpc_set_chat_participants(chat_group, array[]::uuid[]);
  perform set_config('request.jwt.claims', json_build_object('sub', colleague, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if exists (select 1 from public.conversations where id = chat_group) then
    raise exception 'former participant retained group access';
  end if;
  reset role;
  delete from public.brand_members where brand_id = brand and user_id = colleague;
  set local role authenticated;
  if exists (select 1 from public.conversations where id = dm)
     or exists (select 1 from public.messages where id = private_message) then
    raise exception 'former brand member retained DM access';
  end if;
  reset role;
end;
$$;
rollback;
