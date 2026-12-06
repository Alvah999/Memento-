/**
 * Auth Admin MFA recovery: delete one factor via supabase.auth.admin.mfa.deleteFactor.
 * Intended for owner-authorized recovery when the user is stuck at AAL1.
 *
 * AuthZ: Authorization Bearer must be a valid JWT for the target user OR an active
 * super_admin. Service role performs the delete. Does not bypass registration decide MFA.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

type Body = {
  user_id?: string;
  factor_id?: string;
  confirm?: string;
};

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "unauthorized" });

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json(503, { error: "misconfigured" });

  let body: Body = {};
  try {
    body = (await req.json()) as Body;
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const userId = String(body.user_id || "").trim();
  const factorId = String(body.factor_id || "").trim();
  if (!userId || !factorId) return json(400, { error: "validation" });
  if (String(body.confirm || "").trim() !== "RESET MFA") {
    return json(400, { error: "confirm_required" });
  }

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
  });
  const admin = createClient(url, service);

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "unauthorized" });

  const callerId = userData.user.id;
  const { data: membership } = await admin
    .from("memberships")
    .select("role, status")
    .eq("user_id", callerId)
    .eq("status", "active")
    .eq("role", "super_admin")
    .maybeSingle();

  // Allow: the account owner recovering their own factor, or an active Super Admin.
  if (callerId !== userId && !membership) return json(403, { error: "forbidden" });

  const { data, error } = await admin.auth.admin.mfa.deleteFactor({
    id: factorId,
    userId,
  });
  if (error) return json(502, { error: "delete_failed", detail: error.message });

  const { data: orgRow } = await admin
    .from("memberships")
    .select("organization_id")
    .eq("user_id", callerId)
    .eq("status", "active")
    .maybeSingle();
  if (orgRow?.organization_id) {
    await admin.from("audit_logs").insert({
      organization_id: orgRow.organization_id,
      actor_id: callerId,
      action: "mfa_factor_admin_deleted",
      entity_type: "auth.mfa_factors",
      entity_id: factorId,
      message: `admin deleteFactor user=${userId}`,
    });
  }

  return json(200, { ok: true, deleted: data || { id: factorId } });
});
