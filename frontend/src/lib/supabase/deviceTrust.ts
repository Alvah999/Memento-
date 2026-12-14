/**
 * First-party device-trust broker.
 * Calls same-origin /api/device-trust so HttpOnly cookies work when third-party
 * cookies are blocked (official Vercel hosts + local Vite proxy).
 */
import { getSupabase } from "./client";

export type DeviceTrustStatus = {
  valid: boolean;
  reason?: string;
  expires_at?: string;
  session_bound?: boolean;
};

function trustUrl(action: string): string {
  return `/api/device-trust?action=${encodeURIComponent(action)}`;
}

async function accessToken(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession();
  return data.session?.access_token || null;
}

async function callTrust(
  action: "register" | "bind" | "status" | "revoke",
  method: "GET" | "POST" = "POST",
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const token = await accessToken();
  if (!token) return { ok: false, status: 401, body: { error: "unauthorized" } };
  const response = await fetch(trustUrl(action), {
    method,
    credentials: "include",
    headers: {
      Authorization: `Bearer ${token}`,
      Apikey: String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || ""),
      "Content-Type": "application/json",
    },
    body: method === "POST" ? JSON.stringify({ action }) : undefined,
  });
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { ok: response.ok, status: response.status, body };
}

/** After successful MFA verify: mint 7-day HttpOnly trust cookie + server row. */
export async function deviceTrustRegister(): Promise<boolean> {
  const result = await callTrust("register");
  return result.ok && result.body.ok === true;
}

/** Password login on a remembered device: bind current session without TOTP UI. */
export async function deviceTrustBind(): Promise<boolean> {
  const result = await callTrust("bind");
  return result.ok && result.body.ok === true;
}

export async function deviceTrustStatus(): Promise<DeviceTrustStatus> {
  const result = await callTrust("status", "GET");
  if (!result.ok) return { valid: false, reason: String(result.body.error || "error") };
  return {
    valid: Boolean(result.body.valid),
    reason: result.body.reason ? String(result.body.reason) : undefined,
    expires_at: result.body.expires_at ? String(result.body.expires_at) : undefined,
    session_bound: Boolean(result.body.session_bound),
  };
}

export async function deviceTrustRevoke(): Promise<void> {
  await callTrust("revoke");
}

/** True when server session assurance already passes (bound trust or fresh-enough aal2). */
export async function sessionAssuranceOk(): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("rpc_session_assurance_status" as never);
  if (error) return false;
  return Boolean((data as { ok?: boolean } | null)?.ok);
}
