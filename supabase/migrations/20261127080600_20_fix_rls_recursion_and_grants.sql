-- Hotfix: break RLS recursion brands ↔ can_manage_brand ↔ brand_members
-- and restore authenticated SELECT grants needed by the SPA.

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

create or replace function public.can_view_project(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_id
      and p.organization_id = public.current_org_id()
      and (
        public.current_role() in ('super_admin', 'ceo', 'manager')
        or exists (
          select 1 from public.project_members pm
          where pm.project_id = p.id and pm.user_id = auth.uid()
        )
        or exists (
          select 1 from public.tasks t
          where t.project_id = p.id and t.primary_assignee_id = auth.uid()
        )
      )
  );
$$;

-- brands_select without nested policy recursion into brand_members policies
drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() in ('super_admin', 'ceo')
      or public.can_manage_brand(id)
      or exists (
        select 1 from public.brand_members bm
        where bm.brand_id = brands.id and bm.user_id = auth.uid()
      )
      or exists (
        select 1 from public.client_brands cb
        where cb.brand_id = brands.id and cb.user_id = auth.uid()
      )
      or exists (
        select 1 from public.projects p
        join public.project_members pm on pm.project_id = p.id
        where p.brand_id = brands.id and pm.user_id = auth.uid()
      )
    )
  );

-- brand_members: allow self + managers via definer helper (row_security off)
drop policy if exists brand_members_select on public.brand_members;
create policy brand_members_select on public.brand_members for select to authenticated
  using (
    user_id = auth.uid()
    or public.current_role() in ('super_admin', 'ceo')
    or public.can_manage_brand(brand_id)
  );

-- Ensure SPA can read core tables (column-limited brands contacts remain revoked)
grant select on public.projects to authenticated;
grant select on public.tasks to authenticated;
grant select on public.messages to authenticated;
grant select on public.conversations to authenticated;
grant select on public.ledger_entries to authenticated;
grant select on public.approvals to authenticated;
grant select on public.attachments to authenticated;
grant select on public.notifications to authenticated;
grant select on public.calendar_events to authenticated;
grant select on public.memberships to authenticated;
grant select on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant select on public.project_members to authenticated;
grant select on public.brand_members to authenticated;
grant select on public.client_brands to authenticated;
grant select on public.project_finances to authenticated;

-- brands: keep PII columns restricted; ensure non-PII select exists
grant select (
  id, organization_id, name, description, status, color,
  primary_manager_id, created_by_id, created_at, updated_at
) on table public.brands to authenticated;
