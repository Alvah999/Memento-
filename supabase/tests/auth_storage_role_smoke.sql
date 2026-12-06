-- Critical Auth / Storage / role gates for isolated CI (never Seoul).
-- Fails the job on any assertion error.

do $$
declare
  bucket_public boolean;
  mat_count int;
begin
  -- Private materials bucket must exist and not be public
  select public into bucket_public
  from storage.buckets
  where id = 'materials';
  if bucket_public is null then
    raise exception 'storage bucket materials missing';
  end if;
  if bucket_public is true then
    raise exception 'storage bucket materials must be private';
  end if;

  select count(*) into mat_count
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects';
  if mat_count < 1 then
    raise exception 'storage.objects policies missing';
  end if;

  -- org_role enum must include production roles
  if not exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'org_role' and e.enumlabel = 'super_admin'
  ) then
    raise exception 'org_role.super_admin missing';
  end if;
  if not exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'org_role' and e.enumlabel = 'client'
  ) then
    raise exception 'org_role.client missing';
  end if;

  -- MFA helper present for privileged finance / security ops (session AAL2)
  if to_regprocedure('public.require_privileged_mfa()') is null then
    raise exception 'require_privileged_mfa missing';
  end if;
  -- Ordinary approvals reuse session AAL2 (require_privileged_mfa) — not SPA-only.
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'rpc_project_approve',
        'rpc_project_request_revisions',
        'rpc_project_complete',
        'rpc_decide_approval',
        'rpc_report_decide'
      )
      and p.prosrc not like '%require_privileged_mfa%'
  ) then
    raise exception 'ordinary approval RPCs must require session AAL2';
  end if;

  -- Registration gate RPCs exist
  if to_regprocedure('public.rpc_registration_status()') is null then
    raise exception 'rpc_registration_status missing';
  end if;
  if to_regprocedure('public.rpc_registration_decide(uuid, text, text, text, uuid, uuid[])') is null then
    raise exception 'rpc_registration_decide missing';
  end if;
  if to_regprocedure('public.rpc_admin_set_brand_memberships(uuid, uuid[])') is null then
    raise exception 'rpc_admin_set_brand_memberships missing';
  end if;
  if to_regprocedure('public.rpc_registration_decide(uuid, text, text, text, uuid)') is not null then
    raise exception 'legacy 5-arg rpc_registration_decide must be dropped';
  end if;
  if to_regprocedure('public.admin_require_super()') is null then
    raise exception 'admin_require_super missing';
  end if;
  if to_regprocedure('public.admin_require_super_mfa()') is null then
    raise exception 'admin_require_super_mfa missing';
  end if;
  -- Signup/login inbox notify must be org-scoped (no global super_admin fan-out).
  if to_regprocedure('public.notify_super_admins(text, text, text, text)') is not null then
    raise exception 'legacy unscoped notify_super_admins(text...) must be dropped';
  end if;
  if to_regprocedure('public.notify_super_admins(uuid, text, text, text, text)') is null then
    raise exception 'org-scoped notify_super_admins(uuid,...) missing';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'notify_super_admins'
      and p.prosrc like '%m.organization_id = p_organization_id%'
  ) then
    raise exception 'notify_super_admins must filter memberships by organization_id';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_registration_decide'
      and p.prosrc like '%admin_require_super_mfa%'
  ) then
    raise exception 'rpc_registration_decide must require MFA step-up';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_admin_control_board'
      and p.prosrc like '%admin_require_super_mfa%'
  ) then
    raise exception 'rpc_admin_control_board must stay callable without MFA step-up';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_admin_control_board'
      and p.prosrc like '%mfa_elevated%'
      and p.prosrc like '%aal2%'
  ) then
    raise exception 'rpc_admin_control_board must AAL-split org PII behind aal2';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_admin_control_board'
      and p.prosrc like '%where lower(la.email) in%'
      and p.prosrc like '%registration_requests rr%'
  ) then
    raise exception 'rpc_admin_control_board AAL2 login_attempts must stay org-scoped';
  end if;
  if not exists (
    select 1
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'profiles'
      and pol.polname = 'profiles_select_self'
      and pg_get_expr(pol.polqual, pol.polrelid) like '%aal2%'
      and pg_get_expr(pol.polqual, pol.polrelid) like '%registration_requests%'
  ) then
    raise exception 'profiles pending SELECT for Super Admin must require aal2';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'rpc_admin_table_rows',
        'rpc_admin_list_tables',
        'rpc_admin_get_role_permissions'
      )
      and p.prosrc not like '%admin_require_super_mfa%'
  ) then
    raise exception 'admin PII-read RPCs must require MFA step-up';
  end if;

  -- Profiles cascade from auth.users (identity model)
  if not exists (
    select 1
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu
      on tc.constraint_name = kcu.constraint_name
    where tc.table_schema = 'public'
      and tc.table_name = 'profiles'
      and tc.constraint_type = 'FOREIGN KEY'
      and kcu.column_name = 'id'
  ) then
    raise exception 'profiles.id FK to auth.users missing';
  end if;
end $$;
