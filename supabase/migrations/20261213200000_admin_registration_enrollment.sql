-- Extend the existing Super Admin board with Auth-derived registration status.
-- Approve-first: email confirmation gates approval; applicant MFA is post-approval.
create or replace function public.rpc_admin_control_board_with_enrollment()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  board jsonb;
  pending jsonb;
begin
  board := public.rpc_admin_control_board();
  select coalesce(jsonb_agg(
    entry.value || jsonb_build_object(
      'enrollment', case
        when u.email_confirmed_at is null then 'email_pending'
        when factor.verified then 'verified'
        else 'awaiting_approval'
      end,
      'approval_ready', u.email_confirmed_at is not null
    ) order by entry.ordinality
  ), '[]'::jsonb)
  into pending
  from jsonb_array_elements(board -> 'pending_registrations') with ordinality as entry(value, ordinality)
  join public.registration_requests r on r.id = (entry.value ->> 'id')::uuid
    and r.organization_id = public.current_org_id() and r.status = 'pending'
  left join auth.users u on u.id = r.user_id
  cross join lateral (
    select exists (
      select 1 from auth.mfa_factors f
      where f.user_id = r.user_id and f.factor_type = 'totp' and f.status = 'verified'
    ) as verified
  ) factor;
  return jsonb_set(board, '{pending_registrations}', pending);
end;
$$;

revoke all on function public.rpc_admin_control_board_with_enrollment() from public, anon;
grant execute on function public.rpc_admin_control_board_with_enrollment() to authenticated;
