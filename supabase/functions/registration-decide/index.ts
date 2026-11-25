// Deno Edge Function stub — approve/reject registration with privileged MFA check.
// Deploy when Auth + registration_requests cutover begins.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: { message: "Method not allowed" } }), { status: 405 });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return new Response(JSON.stringify({ error: { message: "Unauthorized" } }), { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return new Response(JSON.stringify({ error: { message: "Unauthorized" } }), { status: 401 });
  }

  const aal = (await supabase.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel;
  const body = await req.json();
  const { request_id, action, assigned_role } = body as {
    request_id: string;
    action: "approve" | "reject";
    assigned_role?: string;
  };

  // Service role for privileged writes after caller checks
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: membership } = await admin
    .from("memberships")
    .select("role, status")
    .eq("user_id", userData.user.id)
    .eq("status", "active")
    .maybeSingle();

  if (!membership || membership.role !== "super_admin") {
    return new Response(JSON.stringify({ error: { message: "Forbidden" } }), { status: 403 });
  }
  if (aal !== "aal2") {
    return new Response(JSON.stringify({ error: { message: "mfa_required" } }), { status: 403 });
  }

  // Stub response — full membership provisioning lands in a later cutover PR.
  return new Response(
    JSON.stringify({
      ok: true,
      request_id,
      action,
      assigned_role: assigned_role || null,
      note: "Wire membership insert + ClientBrand in next auth cutover PR",
    }),
    { headers: { "Content-Type": "application/json" } },
  );
});
