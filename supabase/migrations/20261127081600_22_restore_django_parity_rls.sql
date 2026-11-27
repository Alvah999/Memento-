-- Restore Django brand_qs / project_detail_qs parity after launch hotfixes.
-- Keep SECURITY DEFINER + row_security=off to avoid brands↔ brand_members recursion.
-- Drop brands_update again (mutation-lock: RPC-only writes).

create or replace function public.can_view_project(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_id
      and p.organization_id = public.current_org_id()
      and (
        public.current_role() in ('super_admin', 'ceo')
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = auth.uid()
        )
        or (
          public.current_role() = 'manager'
          and exists (
            select 1 from public.brands b
            where b.id = p.brand_id
              and (
                b.primary_manager_id = auth.uid()
                or exists (
                  select 1 from public.brand_members bm
                  where bm.brand_id = b.id and bm.user_id = auth.uid()
                )
              )
          )
        )
      )
  );
$$;

create or replace function public.can_manage_brand(b_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.brands b
    where b.id = b_id
      and b.organization_id = public.current_org_id()
      and (
        public.current_role() in ('super_admin', 'ceo')
        or (
          public.current_role() = 'manager'
          and (
            b.primary_manager_id = auth.uid()
            or exists (
              select 1 from public.brand_members bm
              where bm.brand_id = b.id and bm.user_id = auth.uid()
            )
          )
        )
      )
  );
$$;

-- Brand visibility helper (Django brand_qs) — no policy recursion
create or replace function public.can_view_brand(b_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.brands b
    where b.id = b_id
      and b.organization_id = public.current_org_id()
      and (
        public.current_role() in ('super_admin', 'ceo')
        or public.can_manage_brand(b.id)
        or exists (
          select 1 from public.brand_members bm
          where bm.brand_id = b.id and bm.user_id = auth.uid()
        )
        or exists (
          select 1 from public.client_brands cb
          where cb.brand_id = b.id and cb.user_id = auth.uid()
        )
        or exists (
          select 1 from public.projects p
          join public.project_members pm on pm.project_id = p.id
          where p.brand_id = b.id and pm.user_id = auth.uid()
        )
      )
  );
$$;

create or replace function public.user_has_client_brand(b_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1 from public.client_brands cb
    where cb.brand_id = b_id and cb.user_id = auth.uid()
  );
$$;

drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated
  using (public.can_view_brand(id));

-- Mutation lock: no direct PostgREST UPDATE on brands
drop policy if exists brands_update on public.brands;

drop policy if exists brand_members_select on public.brand_members;
create policy brand_members_select on public.brand_members for select to authenticated
  using (
    user_id = auth.uid()
    or public.current_role() in ('super_admin', 'ceo')
    or public.can_manage_brand(brand_id)
  );

-- Harden execute grants (no PUBLIC / anon)
revoke all on function public.can_view_project(uuid) from public, anon;
revoke all on function public.can_manage_brand(uuid) from public, anon;
revoke all on function public.can_view_brand(uuid) from public, anon;
revoke all on function public.user_has_client_brand(uuid) from public, anon;
grant execute on function public.can_view_project(uuid) to authenticated;
grant execute on function public.can_manage_brand(uuid) to authenticated;
grant execute on function public.can_view_brand(uuid) to authenticated;
grant execute on function public.user_has_client_brand(uuid) to authenticated;
