import { ApiError, Me, api, ensureCsrf } from "../api";
import { dataBackend, getSupabase, tryGetSupabase } from "./supabase/client";
import {
  normalizeAuthEmail,
  supabaseChangePassword,
  supabaseMe,
  supabaseRegister,
  supabaseRequestPasswordReset,
  supabaseSignIn,
  supabaseSignOut,
  supabaseUpdatePassword,
} from "./supabase/services";

/**
 * Clear leftover Django cookies without calling the Django API.
 * In Supabase mode we must not hit /auth/csrf or /auth/logout — those
 * produce noisy 404/CORS failures on Vercel and can race with JWT auth.
 */
function clearLegacyDjangoCookies(): void {
  if (typeof document === "undefined") return;
  const expire = "Max-Age=0; Path=/; SameSite=Lax";
  for (const name of ["sessionid", "csrftoken"]) {
    document.cookie = `${name}=; ${expire}`;
  }
}

/**
 * Persist recovery gate in localStorage (same lifetime as Supabase JWT).
 * sessionStorage left tabs / reloads ungated while the recovery JWT remained.
 */
const PASSWORD_RECOVERY_KEY = "mementos.auth.password_recovery";

export function markPasswordRecovery(): void {
  try {
    localStorage.setItem(PASSWORD_RECOVERY_KEY, "1");
  } catch {
    // Cannot lock the gate — drop the recovery session rather than admit the shell.
    void supabaseSignOut().catch(() => undefined);
  }
}

export function clearPasswordRecovery(): void {
  try {
    localStorage.removeItem(PASSWORD_RECOVERY_KEY);
  } catch {
    /* private mode */
  }
}

export function isPasswordRecoveryPending(): boolean {
  try {
    return localStorage.getItem(PASSWORD_RECOVERY_KEY) === "1";
  } catch {
    return false;
  }
}

/** Current user session — Django cookie session or Supabase JWT + rpc_me. */
export async function fetchMe(): Promise<Me | null> {
  if (dataBackend() === "supabase") {
    // Recovery deep-links create a real JWT; withhold workspace identity until reset finishes.
    if (isPasswordRecoveryPending()) return null;
    const client = tryGetSupabase();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    if (!data.session) return null;
    try {
      return await supabaseMe();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 400)) {
        await supabaseSignOut().catch(() => undefined);
        clearLegacyDjangoCookies();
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
  const normalizedEmail = normalizeAuthEmail(email);
  if (!normalizedEmail) {
    throw new ApiError(400, "Имэйлээ оруулна уу.");
  }
  if (!password) {
    throw new ApiError(400, "Нууц үгээ оруулна уу.");
  }
  if (dataBackend() === "supabase") {
    clearLegacyDjangoCookies();
    return supabaseSignIn(normalizedEmail, password);
  }
  await ensureCsrf();
  return api<Me>("/auth/login/", { method: "POST", body: { email: normalizedEmail, password } });
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  if (dataBackend() === "supabase") {
    return supabaseRequestPasswordReset(email);
  }
  throw new ApiError(501, "Нууц үг сэргээх энэ горимд боломжгүй.");
}

export async function updatePasswordAfterRecovery(password: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseUpdatePassword(password);
    return;
  }
  throw new ApiError(501, "Нууц үг солих энэ горимд боломжгүй.");
}

export async function signOut(): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSignOut();
    clearLegacyDjangoCookies();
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
  const { data } = client.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      markPasswordRecovery();
    }
    onChange();
  });
  return () => data.subscription.unsubscribe();
}

export function isSupabaseAuth(): boolean {
  return dataBackend() === "supabase";
}

/**
 * Detect a real Supabase recovery deep link (type=recovery + tokens).
 * Bare `?type=recovery` must not lock a normal session or open password change.
 */
export function detectPasswordRecoveryFromUrl(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash.replace(/^#/, "");
  const search = window.location.search.replace(/^\?/, "");
  const fromHash = new URLSearchParams(hash.includes("=") ? hash : "");
  const fromSearch = new URLSearchParams(search);
  const params = hash.includes("type=") ? fromHash : fromSearch;
  const isRecovery = params.get("type") === "recovery";
  const hasToken = Boolean(params.get("access_token") || params.get("refresh_token"));
  if (isRecovery && hasToken) {
    markPasswordRecovery();
    return true;
  }
  return isPasswordRecoveryPending();
}

/** Warm CSRF only when the Django bridge is active. */
export async function prepareAuthTransport(): Promise<void> {
  if (dataBackend() === "django") {
    await ensureCsrf();
  } else {
    detectPasswordRecoveryFromUrl();
    getSupabase();
    clearLegacyDjangoCookies();
  }
}
