-- UP: Multi-brand membership on registration decide + atomic brand set RPC.
--     Keep AAL2 (admin_require_super_mfa) on privilege-grant paths.
-- DOWN: drop 6-arg decide + set_brand_memberships; restore 5-arg decide.

create or replace function public.rpc_registration_decide(
  p_request_id uuid,
  p_action text,
  p_role text default 'employee',
  p_reason text default '',
  p_brand_id uuid default null,
  p_brand_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.registration_requests;
  org uuid := public.current_org_id();
  applicant public.profiles%rowtype;
  brand_ids uuid[] := '{}'::uuid[];
  assigned int := 0;
begin
  perform public.admin_require_super_mfa();
  if p_action not in ('approve', 'reject') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  select * into r from public.registration_requests where id = p_request_id for update;
  if not found or r.organization_id <> org then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if r.status <> 'pending' then
    raise exception 'conflict' using errcode = 'P0001';
  end if;

  select * into applicant from public.profiles where id = r.user_id;

  if p_action = 'approve' then
    if p_role not in ('employee', 'manager', 'ceo', 'client') then
      raise exception 'validation' using errcode = '22023';
    end if;

    if p_brand_ids is not null then
      brand_ids := (
        select coalesce(array_agg(distinct x), '{}'::uuid[])
        from unnest(p_brand_ids) as x
        where x is not null
      );
    elsif p_brand_id is not null then
      brand_ids := array[p_brand_id];
    end if;

    if exists (
      select 1
      from unnest(brand_ids) as bid
      where not exists (
        select 1 from public.brands b
        where b.id = bid and b.organization_id = org
      )
    ) then
      raise exception 'brand_not_found' using errcode = 'P0002';
    end if;

    update public.registration_requests
      set status = 'approved',
          assigned_role = p_role::public.org_role,
          decided_at = timezone('utc', now()),
          decided_by = auth.uid()
      where id = r.id;

    insert into public.memberships (user_id, organization_id, role, status)
    values (r.user_id, org, p_role::public.org_role, 'active')
    on conflict (user_id, organization_id) do update
      set role = excluded.role,
          status = 'active'::public.membership_status;

    if cardinality(brand_ids) > 0 then
      insert into public.brand_members (brand_id, user_id, responsibility)
      select bid, r.user_id, ''
      from unnest(brand_ids) as bid
      on conflict (brand_id, user_id) do nothing;
      get diagnostics assigned = row_count;
    end if;

    perform public.admin_write_audit(
      'registration_approve', 'registration_request', r.id,
      coalesce(applicant.email, '') || ' → ' || p_role || ' brands=' || cardinality(brand_ids)::text
    );
    perform public.dispatch_admin_email_notify(jsonb_build_object(
      'type', 'applicant_decision',
      'status', 'approved',
      'email', applicant.email,
      'name', trim(both from coalesce(applicant.first_name, '') || ' ' || coalesce(applicant.last_name, '')),
      'request_id', r.id,
      'role', p_role,
      'brand_ids', to_jsonb(brand_ids)
    ));
    return jsonb_build_object(
      'id', r.id,
      'status', 'approved',
      'role', p_role,
      'brand_ids', brand_ids,
      'brands_assigned', assigned
    );
  end if;

  update public.registration_requests
    set status = 'rejected',
        reason = coalesce(nullif(trim(p_reason), ''), 'Татгалзсан'),
        decided_at = timezone('utc', now()),
        decided_by = auth.uid()
    where id = r.id;
  perform public.admin_write_audit(
    'registration_reject', 'registration_request', r.id,
    coalesce(applicant.email, '')
  );
  perform public.dispatch_admin_email_notify(jsonb_build_object(
    'type', 'applicant_decision',
    'status', 'rejected',
    'email', applicant.email,
    'name', trim(both from coalesce(applicant.first_name, '') || ' ' || coalesce(applicant.last_name, '')),
    'request_id', r.id,
    'reason', coalesce(nullif(trim(p_reason), ''), 'Татгалзсан')
  ));
  return jsonb_build_object('id', r.id, 'status', 'rejected');
end;
$$;

drop function if exists public.rpc_registration_decide(uuid, text, text, text, uuid);
revoke all on function public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[]) from public, anon;
grant execute on function public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[]) to authenticated;

-- Atomic multi-brand membership upsert for an org member (Managers can hold many).
create or replace function public.rpc_admin_set_brand_memberships(
  p_user_id uuid,
  p_brand_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  org uuid := public.current_org_id();
  brand_ids uuid[] := '{}'::uuid[];
  inserted int := 0;
begin
  perform public.admin_require_super_mfa();
  if p_user_id is null then
    raise exception 'validation' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.user_id = p_user_id
      and m.organization_id = org
      and m.status = 'active'
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  brand_ids := (
    select coalesce(array_agg(distinct x), '{}'::uuid[])
    from unnest(coalesce(p_brand_ids, '{}'::uuid[])) as x
    where x is not null
  );

  if exists (
    select 1
    from unnest(brand_ids) as bid
    where not exists (
      select 1 from public.brands b
      where b.id = bid and b.organization_id = org
    )
  ) then
    raise exception 'brand_not_found' using errcode = 'P0002';
  end if;

  -- Atomic replace within org: drop memberships not in the new set, then upsert.
  delete from public.brand_members bm
  using public.brands b
  where bm.user_id = p_user_id
    and bm.brand_id = b.id
    and b.organization_id = org
    and not (bm.brand_id = any (brand_ids));

  if cardinality(brand_ids) > 0 then
    insert into public.brand_members (brand_id, user_id, responsibility)
    select bid, p_user_id, ''
    from unnest(brand_ids) as bid
    on conflict (brand_id, user_id) do nothing;
    get diagnostics inserted = row_count;
  end if;

  perform public.admin_write_audit(
    'brand_memberships_set', 'profile', p_user_id,
    'brands=' || cardinality(brand_ids)::text || ' inserted=' || inserted::text
  );

  return jsonb_build_object(
    'user_id', p_user_id,
    'brand_ids', brand_ids,
    'inserted', inserted,
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object('brand_id', bm.brand_id, 'name', b.name) order by b.name)
      from public.brand_members bm
      join public.brands b on b.id = bm.brand_id
      where bm.user_id = p_user_id and b.organization_id = org
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.rpc_admin_set_brand_memberships(uuid, uuid[]) from public, anon;
grant execute on function public.rpc_admin_set_brand_memberships(uuid, uuid[]) to authenticated;
