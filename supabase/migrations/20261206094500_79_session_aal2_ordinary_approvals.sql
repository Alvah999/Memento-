-- UP: Re-apply session AAL2 checks on ordinary approval / lifecycle RPCs.
--     Mig 78 stripped require_privileged_mfa() so PostgREST accepted aal1 JWTs.
--     require_privileged_mfa() is role-agnostic session AAL2 (login elevates);
--     calling it here reuses the verified session — not a TOTP re-prompt UI.
-- DOWN: remove the inserted perform public.require_privileged_mfa(); lines.

do $$
declare
  sig text;
  def text;
  targets text[] := array[
    'rpc_project_approve(uuid)',
    'rpc_project_request_revisions(uuid, text)',
    'rpc_project_complete(uuid)',
    'rpc_decide_approval(uuid, text, text, text)',
    'rpc_report_decide(uuid, text, text)'
  ];
begin
  foreach sig in array targets loop
    select pg_get_functiondef(('public.' || sig)::regprocedure) into def;
    if def is null then
      raise exception 'missing function public.%', sig;
    end if;
    if position('perform public.require_privileged_mfa();' in def) > 0 then
      continue;
    end if;
    -- First function-body BEGIN only (no 'g' flag).
    def := regexp_replace(
      def,
      E'\\nbegin\\n',
      E'\nbegin\n  perform public.require_privileged_mfa();\n'
    );
    if position('perform public.require_privileged_mfa();' in def) = 0 then
      raise exception 'failed to inject session MFA into public.%', sig;
    end if;
    execute def;
  end loop;
end $$;
