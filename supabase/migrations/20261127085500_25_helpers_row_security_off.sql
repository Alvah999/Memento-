-- Ensure membership helpers work inside INSERT WITH CHECK policies.
-- Without row_security=off, managers could SELECT via rpc_me but fail brands_insert.

create or replace function public.current_membership()
returns table (
  membership_id uuid,
  user_id uuid,
  organization_id uuid,
  role text,
  status text
)
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select m.id, m.user_id, m.organization_id, m.role::text, m.status::text
  from public.memberships m
  where m.user_id = auth.uid() and m.status = 'active'
  order by m.created_at asc
  limit 1;
$$;

create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select organization_id from public.current_membership();
$$;

create or replace function public.current_role()
returns text
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select role from public.current_membership();
$$;

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce(public.current_role() in ('super_admin', 'ceo', 'manager'), false);
$$;
