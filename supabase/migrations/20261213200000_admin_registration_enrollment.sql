-- Extend the existing Super Admin board with status derived from Auth.
create function public.rpc_admin_control_board_with_enrollment()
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
        when factor.verified then 'verified'
        when u.email_confirmed_at is null then 'email_pending'
        else 'setup_required'
      end,
      'approval_ready', not r.requires_signup_mfa or factor.verified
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
