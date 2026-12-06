/**
 * Shared PostgREST RPC helper with session MFA assurance retry.
 * Prefer this over raw getSupabase().rpc for any authenticated mutation/read RPC.
 */
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import { withSessionMfa } from "./mfaAssurance";

export async function callRpc<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  return withSessionMfa(async () => {
    const { data, error } = await getSupabase().rpc(name as never, args as never);
    if (error) mapSupabaseError(error);
    return data as T;
  });
}
