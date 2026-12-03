-- UP: Restore MFA step-up on rpc_registration_decide (privilege grant path).
--     Keep admin_require_super() role-only for read board / list RPCs.
-- DOWN: replace admin_require_super_mfa() call with admin_require_super() in decide.

do $$
declare
  r record;
  def text;
begin
  for r in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_registration_decide'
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

  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rpc_registration_decide'
      and p.prosrc like '%admin_require_super_mfa%'
  ) then
    raise exception 'rpc_registration_decide MFA gate not applied';
  end if;
end $$;
