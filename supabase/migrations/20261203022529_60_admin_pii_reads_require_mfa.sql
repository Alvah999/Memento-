-- UP: Restore MFA step-up on admin PII/export reads.
--     Keep rpc_admin_control_board readable without MFA for registration triage.
-- DOWN: switch listed RPCs back to admin_require_super().

do $$
declare
  r record;
  def text;
  names text[] := array[
    'rpc_admin_table_rows',
    'rpc_admin_list_tables',
    'rpc_admin_get_role_permissions'
  ];
begin
  for r in
    select p.oid, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (names)
  loop
    def := pg_get_functiondef(r.oid);
    if position('perform public.admin_require_super_mfa();' in def) = 0 then
      def := replace(
        def,
        'perform public.admin_require_super();',
        'perform public.admin_require_super_mfa();'
      );
      execute def;
    end if;
  end loop;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (names)
      and p.prosrc not like '%admin_require_super_mfa%'
  ) then
    raise exception 'admin PII-read MFA gates not fully applied';
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_admin_control_board'
      and p.prosrc like '%admin_require_super_mfa%'
  ) then
    raise exception 'rpc_admin_control_board must remain without MFA step-up';
  end if;
end $$;
