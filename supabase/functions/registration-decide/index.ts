// Deno Edge Function — approve/reject a registration request.
// Thin proxy over rpc_registration_decide. The SQL function enforces
// super_admin membership + AAL2, so this function never touches the
// service-role key and cannot grant more than the RPC allows.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Body = {
  request_id?: string;
  action?: "approve" | "reject";
  assigned_role?: string;
  reason?: string;
  brand_id?: string | null;
  brand_ids?: string[] | null;
};

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return json({ error: { message: "Method not allowed" } }, 405);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return json({ error: { message: "Unauthorized" } }, 401);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: { message: "Unauthorized" } }, 401);
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return json({ error: { message: "Invalid JSON body" } }, 400);
  }

  const { request_id, action } = body;
  if (!request_id || (action !== "approve" && action !== "reject")) {
    return json({ error: { message: "request_id and action (approve|reject) are required" } }, 400);
  }

  const { data, error } = await supabase.rpc("rpc_registration_decide", {
    p_request_id: request_id,
    p_action: action,
    p_role: body.assigned_role || "employee",
    p_reason: body.reason || "",
    p_brand_id: body.brand_id ?? null,
    p_brand_ids: body.brand_ids?.length ? body.brand_ids : null,
  });

  if (error) {
    const status = error.code?.startsWith("22") ? 400 : 403;
    return json({ error: { message: error.message, code: error.code } }, status);
  }

  return json({ ok: true, request_id, action, result: data ?? null });
});
