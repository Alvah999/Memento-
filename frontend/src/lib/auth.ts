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
 * Recovery gate: in-memory (sync, fail-closed for this tab) + localStorage
 * (survives reload). sessionStorage left other tabs ungated while the JWT lived.
 * Memory is set before any async work so onAuthStateChange → fetchMe cannot race.
 */
const PASSWORD_RECOVERY_KEY = "mementos.auth.password_recovery";

let recoveryGateMemory = false;
try {
  recoveryGateMemory = localStorage.getItem(PASSWORD_RECOVERY_KEY) === "1";
} catch {
  /* private mode / blocked storage — cold load has no persisted gate */
}

export function markPasswordRecovery(): void {
  // Synchronous first: withhold shell/API identity in this turn before onChange.
  recoveryGateMemory = true;
  try {
    localStorage.setItem(PASSWORD_RECOVERY_KEY, "1");
  } catch {
    // Cannot persist — drop the recovery JWT; keep memory gate until sign-out finishes.
    void supabaseSignOut()
      .catch(() => undefined)
      .finally(() => {
        recoveryGateMemory = false;
        try {
          localStorage.removeItem(PASSWORD_RECOVERY_KEY);
        } catch {
          /* ignore */
        }
      });
  }
}

export function clearPasswordRecovery(): void {
  recoveryGateMemory = false;
  try {
    localStorage.removeItem(PASSWORD_RECOVERY_KEY);
  } catch {
    /* private mode */
  }
}

export function isPasswordRecoveryPending(): boolean {
  if (recoveryGateMemory) return true;
  try {
    return localStorage.getItem(PASSWORD_RECOVERY_KEY) === "1";
  } catch {
    // Storage unreadable: memory covers live PASSWORD_RECOVERY; cold load → false.
    return false;
  }
}

/**
 * Arm the recovery gate from a real reset deep link before INITIAL_SESSION/fetchMe.
 * Requires both `type=recovery` and an `access_token` so a bare fragment cannot lock
 * an already-authenticated tab.
 */
export function armPasswordRecoveryFromUrl(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const hash = window.location.hash.replace(/^#/, "");
    const query = window.location.search.replace(/^\?/, "");
    const params = new URLSearchParams(hash || query);
    if (params.get("type") !== "recovery") return false;
    if (!params.get("access_token")) return false;
    markPasswordRecovery();
    return true;
  } catch {
    return false;
  }
}

/** Current user session — Django cookie session or Supabase JWT + rpc_me. */
export async function fetchMe(): Promise<Me | null> {
  if (dataBackend() === "supabase") {
    // Recovery deep-links create a real JWT; withhold workspace identity until reset finishes.
    armPasswordRecoveryFromUrl();
    if (isPasswordRecoveryPending()) return null;
    const client = tryGetSupabase();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    if (!data.session) return null;
    // Re-check after await — PASSWORD_RECOVERY may have armed the gate mid-flight.
    if (isPasswordRecoveryPending()) return null;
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
  // Gate before the first INITIAL_SESSION → fetchMe race.
  armPasswordRecoveryFromUrl();
  const client = tryGetSupabase();
  if (!client) return () => undefined;
  const { data } = client.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      // Sets memory gate synchronously before fetchMe via onChange.
      markPasswordRecovery();
    }
    if (event === "INITIAL_SESSION") {
      // Let PASSWORD_RECOVERY (same turn) arm the gate before refresh.
      queueMicrotask(() => onChange());
      return;
    }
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
    getSupabase();
    clearLegacyDjangoCookies();
  }
}
