-- UP: Employee account directory report is Super Admin only (RPC gate).
--     CEO/manager/employee/client must not read org account roster via reports.
--     Workload / project / finance / written reports stay on existing RPCs.
-- DOWN: drop function public.rpc_report_employees_directory();

create or replace function public.rpc_report_employees_directory()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r text := public.current_role();
  org uuid := public.current_org_id();
  payload jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if r is distinct from 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Org account directory is PII — same AAL2 bar as other Super Admin PII reads.
  perform public.require_privileged_mfa();
  if org is null then
    raise exception 'no_organization' using errcode = 'P0001';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'name', nullif(trim(both from concat_ws(' ', p.first_name, p.last_name)), ''),
        'email', coalesce(p.email, ''),
        'role', m.role::text,
        'status', m.status::text
      )
      order by lower(coalesce(p.last_name, '')), lower(coalesce(p.first_name, '')), p.email
    ),
    '[]'::jsonb
  )
  into payload
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  where m.organization_id = org
    and m.status = 'active'
    and m.role <> 'client';

  return payload;
end;
$$;

revoke all on function public.rpc_report_employees_directory() from public, anon;
grant execute on function public.rpc_report_employees_directory() to authenticated;

comment on function public.rpc_report_employees_directory() is
  'Reports analytics: org account directory. Super Admin + AAL2 only.';
