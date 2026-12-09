-- Keep intake row order when several siblings share one transaction timestamp.
create function public.append_new_task_order()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.can_view_project(new.project_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform 1 from public.projects where id = new.project_id for update;
  select coalesce(max(t.sort_order), 0) + 1 into new.sort_order
    from public.tasks t where t.project_id = new.project_id
    and t.parent_id is not distinct from new.parent_id and not t.archived;
  return new;
end;
$$;
revoke all on function public.append_new_task_order() from public, anon, authenticated;
create trigger append_new_task_order before insert on public.tasks
for each row execute function public.append_new_task_order();
