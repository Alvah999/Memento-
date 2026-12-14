-- Restore 3-arg rpc_send_chat_message overload for parity grants + legacy callers.
create or replace function public.rpc_send_chat_message(
  p_conversation_id uuid,
  p_body text,
  p_attachment_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.rpc_send_chat_message(p_conversation_id, p_body, p_attachment_ids, null::uuid);
end;
$$;

revoke all on function public.rpc_send_chat_message(uuid, text, uuid[]) from public, anon;
grant execute on function public.rpc_send_chat_message(uuid, text, uuid[]) to authenticated;
