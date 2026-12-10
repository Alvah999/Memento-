create function public.rpc_submit_project_completion(p_project_id uuid, p_attachment_ids uuid[] default null)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  result jsonb;
begin
  -- Transition first to lock the project before assigning a delivery version.
  -- An attachment failure rolls back the transition, its audit, and the links.
  result := public.rpc_project_request_completion(p_project_id);
  if cardinality(p_attachment_ids) > 0 then
    perform public.rpc_link_project_completion_files(p_project_id, p_attachment_ids, '');
  end if;
  return result;
end;
$$;
revoke all on function public.rpc_submit_project_completion(uuid, uuid[]) from public, anon;
grant execute on function public.rpc_submit_project_completion(uuid, uuid[]) to authenticated;

create function public.guard_task_dependency_move() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- An added parent-to-child edge cannot point back to its parent through
  -- dependencies. The existing move RPC locks the project before updating.
  if new.parent_id is not null and new.parent_id is distinct from old.parent_id and exists (
    with recursive edges(source, destination) as (
      select d.task_id, d.prerequisite_id from public.task_dependencies d
        join public.tasks t on t.id = d.task_id where t.project_id = old.project_id and not t.archived
      union all
      select parent_id, id from public.tasks
        where project_id = old.project_id and parent_id is not null and not archived and id <> old.id
    ), reachable(id) as (
      select old.id
      union
      select e.destination from edges e join reachable r on r.id = e.source
    )
    select 1 from reachable where id = new.parent_id
  ) then
    raise exception 'invalid_dependency' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_task_dependency_move() from public, anon, authenticated;
create trigger guard_task_dependency_move before update of parent_id on public.tasks
  for each row execute function public.guard_task_dependency_move();
