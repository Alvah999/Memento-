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

grant execute on function public.user_has_client_brand(uuid) to authenticated;

drop policy if exists brands_select on public.brands;
create policy brands_select on public.brands for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() = any (array['super_admin'::text, 'ceo'::text, 'manager'::text, 'employee'::text])
      or public.user_has_client_brand(id)
    )
  );

drop policy if exists brands_update on public.brands;
create policy brands_update on public.brands for update to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.current_role() = any (array['super_admin'::text, 'ceo'::text])
      or public.can_manage_brand(id)
    )
  )
  with check (
    organization_id = public.current_org_id()
    and (
      public.current_role() = any (array['super_admin'::text, 'ceo'::text])
      or public.can_manage_brand(id)
    )
  );
