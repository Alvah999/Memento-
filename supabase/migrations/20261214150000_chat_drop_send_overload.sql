-- PostgREST returns HTTP 300 when rpc_send_chat_message is overloaded.
-- Keep a single 4-arg function (parent_id defaulted by callers / null).
drop function if exists public.rpc_send_chat_message(uuid, text, uuid[]);
