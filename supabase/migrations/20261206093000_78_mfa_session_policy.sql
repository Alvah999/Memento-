-- UP: Session-level MFA policy.
--     - require_privileged_mfa(): any authenticated caller must present AAL2
--       (enrollment + verify happen at login/activation, not per routine action).
--     - Strip MFA from ordinary approvals / project lifecycle / report decide.
--     - Keep MFA on admin privilege grants, PII reads, ledger, recovery paths.
-- DOWN: restore CEO/SA-only require_privileged_mfa; re-add perform calls to
--       project approve/revisions/complete, decide_approval, report_decide.

create or replace function public.require_privileged_mfa()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  -- Session AAL2 only — no role carve-outs. Login/activation enrolls all roles.
  if aal <> 'aal2' then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.require_privileged_mfa() from public, anon;
grant execute on function public.require_privileged_mfa() to authenticated;

comment on function public.require_privileged_mfa() is
  'Require JWT aal2 for privileged helpers. Ordinary approvals must not call this.';

-- Remove per-action MFA from ordinary approval / lifecycle RPCs.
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
    if position('perform public.require_privileged_mfa();' in def) = 0 then
      continue;
    end if;
    def := replace(def, E'  perform public.require_privileged_mfa();\n', '');
    execute def;
  end loop;
end $$;
