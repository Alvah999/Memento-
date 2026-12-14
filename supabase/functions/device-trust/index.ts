// First-party device-trust cookie broker.
// Invoked via same-origin /api/device-trust rewrite so Set-Cookie is not third-party.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const COOKIE = "mementos_device_trust";
const MAX_AGE = 7 * 24 * 60 * 60;

const corsHeaders = (origin: string | null) => {
  const allowed = (Deno.env.get("DEVICE_TRUST_ORIGINS") || Deno.env.get("APP_URL") || "")
    .split(",")
    .map((v) => v.trim().replace(/\/$/, ""))
    .filter(Boolean);
  const reqOrigin = (origin || "").replace(/\/$/, "");
  const local =
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(reqOrigin) ||
    /^https:\/\/([a-z0-9-]+\.)*mementos(-app|admin)?\.vercel\.app$/i.test(reqOrigin);
  const allow = allowed.includes(reqOrigin) || local ? reqOrigin : allowed[0] || "";
  return {
    "Access-Control-Allow-Origin": allow || "null",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin",
  };
};

function json(status: number, payload: Record<string, unknown>, origin: string | null, cookie?: string) {
  const headers = new Headers({ ...corsHeaders(origin), "Content-Type": "application/json" });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(payload), { status, headers });
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("Cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    if (part.slice(0, eq) === name) return decodeURIComponent(part.slice(eq + 1));
  }
  return null;
}

function cookieHeader(req: Request, value: string, maxAge: number, clear = false): string {
  const proto = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")).toLowerCase();
  const secure = proto === "https";
  const parts = [
    `${COOKIE}=${clear ? "" : encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    clear ? "Max-Age=0" : `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ];
  // Secure only on HTTPS so local http://127.0.0.1 E2E can store the cookie.
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Action = "register" | "bind" | "status" | "revoke";

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  const url = new URL(req.url);
  let action = (url.searchParams.get("action") || "").toLowerCase() as Action | "";
  if (req.method === "GET") action = action || "status";
  if (req.method === "POST" && !action) {
    try {
      const body = await req.clone().json();
      action = String(body?.action || "").toLowerCase() as Action;
    } catch {
      action = "";
    }
  }
  if (!["register", "bind", "status", "revoke"].includes(action)) {
    return json(400, { error: "validation", message: "action required" }, origin);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "unauthorized" }, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl || !anon) return json(503, { error: "misconfigured" }, origin);

  const userClient = createClient(supabaseUrl, anon, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "unauthorized" }, origin);

  if (action === "status") {
    const secret = readCookie(req, COOKIE);
    const hash = secret ? await sha256Hex(secret) : null;
    const { data, error } = await userClient.rpc("rpc_auth_device_trust_status", {
      p_token_hash: hash,
    });
    if (error) {
      const status = error.message === "mfa_required" ? 403 : 400;
      return json(status, { error: error.message || "status_failed" }, origin);
    }
    return json(200, { ok: true, ...(data as Record<string, unknown>) }, origin);
  }

  if (action === "revoke") {
    const secret = readCookie(req, COOKIE);
    const hash = secret ? await sha256Hex(secret) : null;
    await userClient.rpc("rpc_auth_device_trust_revoke", { p_token_hash: hash });
    return json(200, { ok: true }, origin, cookieHeader(req, "", 0, true));
  }

  if (action === "register") {
    const secret = newSecret();
    const hash = await sha256Hex(secret);
    const { data, error } = await userClient.rpc("rpc_auth_device_trust_register", {
      p_token_hash: hash,
    });
    if (error) {
      const status = /mfa_required|not_authenticated/i.test(error.message || "") ? 403 : 400;
      return json(status, { error: error.message || "register_failed" }, origin);
    }
    const expiresAt = Date.parse(String((data as { expires_at?: string })?.expires_at || ""));
    const maxAge = Number.isFinite(expiresAt)
      ? Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
      : MAX_AGE;
    return json(200, { ok: true, expires_at: (data as { expires_at?: string })?.expires_at }, origin, cookieHeader(req, secret, maxAge));
  }

  if (action === "bind") {
    const secret = readCookie(req, COOKIE);
    // Missing cookie is a normal first-login / new-device case — return 200 so
    // SPA probes and E2E observers do not treat it as an HTTP failure.
    if (!secret) return json(200, { ok: false, reason: "missing_trust_cookie" }, origin);
    const oldHash = await sha256Hex(secret);
    const nextSecret = newSecret();
    const newHash = await sha256Hex(nextSecret);
    const { data, error } = await userClient.rpc("rpc_auth_device_trust_bind", {
      p_token_hash: oldHash,
      p_new_token_hash: newHash,
    });
    if (error) {
      const status = /mfa_required|not_authenticated/i.test(error.message || "") ? 403 : 400;
      return json(status, { error: error.message || "bind_failed" }, origin, cookieHeader(req, "", 0, true));
    }
    const expiresAt = Date.parse(String((data as { expires_at?: string })?.expires_at || ""));
    const maxAge = Number.isFinite(expiresAt)
      ? Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
      : 0;
    if (maxAge <= 0) {
      return json(403, { error: "mfa_required", message: "expired" }, origin, cookieHeader(req, "", 0, true));
    }
    return json(200, { ok: true, expires_at: (data as { expires_at?: string })?.expires_at }, origin, cookieHeader(req, nextSecret, maxAge));
  }

  return json(400, { error: "validation" }, origin);
});
