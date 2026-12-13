-- Batch 06.7: persist within-column project Kanban order (local synthetic only).
begin;
do $do$
declare
  org uuid := '00000000-0000-4000-8000-0000000000f8';
  brand uuid := '00000000-0000-4000-8000-0000000000b8';
  mgr uuid := '00000000-0000-4000-8000-000000000131';
  p1 uuid := '00000000-0000-4000-8000-000000000a81';
  p2 uuid := '00000000-0000-4000-8000-000000000a82';
  ordered uuid[];
begin
  insert into public.organizations (id, name, slug)
    values (org, 'Batch67 Board Org', 'batch67-board-org')
    on conflict (id) do nothing;
  insert into public.brands (id, organization_id, name)
    values (brand, org, 'Batch67 Brand')
    on conflict (id) do nothing;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (mgr, 'b67-mgr@example.test', now(), '{"first_name":"Mona","last_name":"Manager"}')
    on conflict (id) do nothing;
  insert into public.profiles (id, email, first_name, last_name, is_active) values
    (mgr, 'b67-mgr@example.test', 'Mona', 'Manager', true)
    on conflict (id) do update set is_active = true;
  insert into public.memberships (user_id, organization_id, role, status) values
    (mgr, org, 'manager', 'active')
    on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;
  perform public.ensure_role_permissions(org);
  insert into public.brand_members (brand_id, user_id) values (brand, mgr)
    on conflict (brand_id, user_id) do nothing;

  perform set_config('app.project_rpc', '1', true);
  insert into public.projects (id, organization_id, brand_id, name, status, board_order, primary_manager_id, created_by_id)
  values
    (p1, org, brand, 'Board A', 'planned', 0, mgr, mgr),
    (p2, org, brand, 'Board B', 'planned', 1, mgr, mgr)
  on conflict (id) do update set board_order = excluded.board_order, status = 'planned', archived = false;
  perform set_config('app.project_rpc', '', true);

  perform set_config('request.jwt.claims',
    json_build_object('sub', mgr, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.rpc_reorder_projects(array[p2, p1]);
  execute 'reset role';

  ordered := array(select id from public.projects where id in (p1, p2) order by board_order, id);
  if ordered is distinct from array[p2, p1] then
    raise exception 'reorder failed: %', ordered;
  end if;
end;
$do$;
rollback;
select 'batch67_board_order_smoke' as result, true as ok;
