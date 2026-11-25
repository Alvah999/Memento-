import { ApiError, Me, api, ensureCsrf } from "../api";
import { dataBackend, getSupabase, tryGetSupabase } from "./supabase/client";
import {
  supabaseChangePassword,
  supabaseMe,
  supabaseRegister,
  supabaseSignIn,
  supabaseSignOut,
} from "./supabase/services";

/**
 * Drop any leftover Django session cookie. Required in Supabase mode so
 * credentials:include mutations cannot act as a different (or stale) Django principal.
 */
async function clearDjangoSession(): Promise<void> {
  try {
    await ensureCsrf(true);
    await api("/auth/logout/", { method: "POST" });
  } catch {
    // Django unreachable or already logged out — ignore.
  }
}

/** Current user session — Django cookie session or Supabase JWT + rpc_me. */
export async function fetchMe(): Promise<Me | null> {
  if (dataBackend() === "supabase") {
    const client = tryGetSupabase();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    if (!data.session) return null;
    try {
      return await supabaseMe();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 400)) {
        await supabaseSignOut().catch(() => undefined);
        await clearDjangoSession();
      }
      return null;
    }
  }
  try {
    return await api<Me>("/auth/me/");
  } catch {
    return null;
  }
}

export async function signIn(email: string, password: string): Promise<Me> {
  if (dataBackend() === "supabase") {
    await clearDjangoSession();
    return supabaseSignIn(email, password);
  }
  await ensureCsrf();
  return api<Me>("/auth/login/", { method: "POST", body: { email, password } });
}

export async function signOut(): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSignOut();
    await clearDjangoSession();
    return;
  }
  await api("/auth/logout/", { method: "POST" });
}

export async function registerAccount(payload: {
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  password: string;
  password_confirm: string;
}): Promise<{ message: string }> {
  if (dataBackend() === "supabase") {
    return supabaseRegister(payload);
  }
  await ensureCsrf();
  return api<{ message: string }>("/auth/register/", { method: "POST", body: payload });
}

export async function changePassword(payload: Record<string, FormDataEntryValue>): Promise<void> {
  if (dataBackend() === "supabase") {
    const current = String(payload.current_password || "");
    const next = String(payload.password || payload.new_password || "");
    const confirm = String(payload.password_confirm || payload.new_password_confirm || "");
    if (!next || next !== confirm) {
      throw new ApiError(400, "Нууц үг таарахгүй байна.");
    }
    await supabaseChangePassword(current, next);
    return;
  }
  await api("/auth/password/change/", { method: "POST", body: payload });
}

/** Subscribe to Supabase auth changes; no-op in Django mode. Returns unsubscribe. */
export function subscribeAuth(onChange: () => void): () => void {
  if (dataBackend() !== "supabase") return () => undefined;
  const client = tryGetSupabase();
  if (!client) return () => undefined;
  const { data } = client.auth.onAuthStateChange(() => {
    onChange();
  });
  return () => data.subscription.unsubscribe();
}

export function isSupabaseAuth(): boolean {
  return dataBackend() === "supabase";
}

/** Warm CSRF only when the Django bridge is active. */
export async function prepareAuthTransport(): Promise<void> {
  if (dataBackend() === "django") {
    await ensureCsrf();
  } else {
    // Ensure client constructs early so session restore can finish before me().
    getSupabase();
    // Prevent split identity: PostgREST JWT vs leftover Django cookie.
    await clearDjangoSession();
  }
}
