// Privileged Auth ops for Super Admin: password recovery link + global session revoke.
// Caller must present a valid JWT at aal2 with active super_admin membership.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const APP_URL = Deno.env.get("APP_URL")?.replace(/\/$/, "");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") || "MEMENTO OS <onboarding@resend.dev>";

type Body = {
  action?: "reset_password" | "revoke_sessions";
  user_id?: string;
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

async function sendMail(to: string, subject: string, html: string, text: string) {
  if (!RESEND_API_KEY || !to) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, html, text }),
  });
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "unauthorized" });

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return json(503, { error: "misconfigured" });

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
  });
  const admin = createClient(url, service);

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "unauthorized" });

  const { error: assuranceError } = await userClient.rpc("require_privileged_mfa");
  if (assuranceError) return json(403, { error: "mfa_required" });
  const { error: freshnessError } = await userClient.rpc("require_recent_workspace_mfa");
  if (freshnessError && freshnessError.code !== "PGRST202") {
    return json(403, { error: "fresh_mfa_required" });
  }

  const { data: membership } = await admin
    .from("memberships")
    .select("role, status, organization_id")
    .eq("user_id", userData.user.id)
    .eq("status", "active")
    .eq("role", "super_admin")
    .maybeSingle();
  if (!membership) return json(403, { error: "forbidden" });

  let body: Body = {};
  try {
    body = (await req.json()) as Body;
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const action = body.action;
  const targetId = String(body.user_id || "").trim();
  if (!action || !targetId) return json(400, { error: "validation" });

  const { data: targetMembership } = await admin
    .from("memberships")
    .select("role, status")
    .eq("user_id", targetId)
    .eq("organization_id", membership.organization_id)
    .maybeSingle();
  if (!targetMembership) return json(404, { error: "not_found" });
  if (targetMembership.role === "super_admin") return json(403, { error: "forbidden" });

  if (action === "revoke_sessions") {
    const { error } = await userClient.rpc("rpc_admin_revoke_workspace_sessions", { p_user_id: targetId });
    if (error) return json(502, { error: "revoke_failed" });
    return json(200, { ok: true, action });
  }

  if (action === "reset_password") {
    const { data: profile } = await admin.from("profiles").select("email").eq("id", targetId).maybeSingle();
    const email = String(profile?.email || "").trim().toLowerCase();
    if (!email) return json(404, { error: "missing_email" });

    let mailed = false;
    if (RESEND_API_KEY) {
      const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
        type: "recovery", email, options: { redirectTo: `${APP_URL || "https://mementosadmin.vercel.app"}/login` },
      });
      const link = linkData?.properties?.action_link;
      if (!linkError && link) {
        const html = `<p><a href="${link}">Reset your MEMENTOS password</a></p>`;
        mailed = await sendMail(email, "[MEMENTO] Password recovery", html, `Reset your MEMENTOS password: ${link}`)
          .catch(() => false);
      }
    } else {
      const mailClient = createClient(url, anon, { auth: { persistSession: false } });
      const { error } = await mailClient.auth.resetPasswordForEmail(email, APP_URL ? { redirectTo: `${APP_URL}/login` } : {});
      mailed = !error;
    }
    await admin.from("audit_logs").insert({
      organization_id: membership.organization_id,
      actor_id: userData.user.id,
      action: mailed ? "password_reset_sent" : "password_reset_failed",
      entity_type: "profile",
      entity_id: targetId,
      message: mailed ? "recovery link emailed" : "recovery link generated; email send failed",
    });
    return mailed ? json(200, { ok: true, action }) : json(502, { error: "reset_delivery_failed" });
  }

  return json(400, { error: "invalid_action" });
});
