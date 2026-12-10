create function public.rpc_task_latest_revision_reason(p_task_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select a.reason
  from public.approvals a
  join public.tasks t on t.id = a.task_id
  where t.id = p_task_id
    and not t.archived
    and t.status in ('revision', 'in_progress')
    and a.status = 'revision'
    and public.is_internal()
    and public.can_view_project(t.project_id)
    and (public.is_manager() or public.is_task_assignee(t.id))
  order by a.decided_at desc nulls last, a.id desc
  limit 1;
$$;
revoke all on function public.rpc_task_latest_revision_reason(uuid) from public, anon;
grant execute on function public.rpc_task_latest_revision_reason(uuid) to authenticated;
