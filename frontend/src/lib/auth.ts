import { ApiError, Me, api, ensureCsrf } from "../api";
import { dataBackend, getSupabase, tryGetSupabase } from "./supabase/client";
import { supabaseMfaPrepareGate, supabaseWorkspaceMfaStatus } from "./supabase/mfa";
import { mapSupabaseError } from "./supabase/errors";
import { withSessionMfa } from "./supabase/mfaAssurance";
import {
  normalizeAuthEmail,
  supabaseChangePassword,
  supabaseMe,
  supabaseRegister,
  supabaseRegistrationPending,
  supabaseSignupMfaGate,
  supabaseRequestPasswordReset,
  supabaseSignIn,
  supabaseSignOut,
  supabaseUpdatePassword,
} from "./supabase/services";

/**
 * Best-effort clear of non-HttpOnly leftovers. Django SESSION_COOKIE_HTTPONLY
 * means `sessionid` cannot be expired from document.cookie — server logout is required.
 */
function clearLegacyDjangoCookies(): void {
  if (typeof document === "undefined") return;
  const expire = "Max-Age=0; Path=/; SameSite=Lax";
  for (const name of ["sessionid", "csrftoken"]) {
    document.cookie = `${name}=; ${expire}`;
  }
}

const LEGACY_CLEAR_MARKER = "mementos.auth.legacy_django_cleared";

/** Only a visible legacy cookie proves this tab still has a Django bridge to clear. */
function hasLegacyDjangoCookies(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)(?:csrftoken|sessionid)=/.test(document.cookie);
}

/**
 * Expire the first-party Django session via POST /auth/logout/ (same-origin
 * /api rewrite). Swallows bridge failures so Supabase JWT auth is never blocked.
 *
 * Supabase mode mounts this repeatedly (App transport prep, sign-in, sign-out,
 * fetchMe failure). Probe only when a legacy Django cookie is still visible and
 * only once per tab, so a pure Supabase session never emits CSRF/logout noise.
 * Django mode never calls this — its own CSRF/logout path stays untouched.
 */
async function clearLegacyDjangoSession(): Promise<void> {
  if (!hasLegacyDjangoCookies()) return;
  try {
    if (sessionStorage.getItem(LEGACY_CLEAR_MARKER) === "1") return;
    sessionStorage.setItem(LEGACY_CLEAR_MARKER, "1");
  } catch {
    /* blocked storage: fall through and attempt the one clear */
  }
  clearLegacyDjangoCookies();
  try {
    await ensureCsrf();
    await api("/auth/logout/", { method: "POST" });
  } catch {
    /* Django bridge absent, already logged out, or CSRF unavailable */
  }
}

/**
 * Recovery gate: in-memory (sync) + localStorage flag + session fingerprint.
 * Armed only by GoTrue PASSWORD_RECOVERY — never by raw URL fragments.
 * RLS still sees a normal JWT; this keeps the SPA shell/BrandProvider closed
 * until updateUser({ password }) succeeds.
 */
const PASSWORD_RECOVERY_KEY = "mementos.auth.password_recovery";
const PASSWORD_RECOVERY_FP_KEY = "mementos.auth.password_recovery_fp";

type RecoverySessionLike = {
  access_token: string;
  user: { id: string };
};

function recoveryFingerprint(session: RecoverySessionLike): string {
  return `${session.user.id}:${session.access_token.slice(0, 24)}`;
}

let recoveryGateMemory = false;
let recoverySessionFingerprint: string | null = null;
try {
  recoveryGateMemory = localStorage.getItem(PASSWORD_RECOVERY_KEY) === "1";
  recoverySessionFingerprint = localStorage.getItem(PASSWORD_RECOVERY_FP_KEY);
} catch {
  /* private mode / blocked storage — cold load has no persisted gate */
}

export function markPasswordRecovery(session?: RecoverySessionLike | null): void {
  // Synchronous first: withhold shell/API identity in this turn before onChange.
  recoveryGateMemory = true;
  if (session?.access_token && session.user?.id) {
    recoverySessionFingerprint = recoveryFingerprint(session);
  }
  try {
    localStorage.setItem(PASSWORD_RECOVERY_KEY, "1");
    if (recoverySessionFingerprint) {
      localStorage.setItem(PASSWORD_RECOVERY_FP_KEY, recoverySessionFingerprint);
    }
  } catch {
    // Cannot persist — drop the recovery JWT; keep memory gate while a session remains.
    void (async () => {
      await supabaseSignOut().catch(() => undefined);
      const client = tryGetSupabase();
      const { data } = client ? await client.auth.getSession() : { data: { session: null } };
      if (!data.session) {
        recoveryGateMemory = false;
        recoverySessionFingerprint = null;
      }
    })();
  }
}

export function clearPasswordRecovery(): void {
  recoveryGateMemory = false;
  recoverySessionFingerprint = null;
  try {
    localStorage.removeItem(PASSWORD_RECOVERY_KEY);
    localStorage.removeItem(PASSWORD_RECOVERY_FP_KEY);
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

function sessionMatchesRecovery(session: RecoverySessionLike): boolean {
  const fp = recoverySessionFingerprint;
  if (fp && recoveryFingerprint(session) === fp) return true;
  try {
    const stored = localStorage.getItem(PASSWORD_RECOVERY_FP_KEY);
    if (stored && recoveryFingerprint(session) === stored) {
      recoveryGateMemory = true;
      recoverySessionFingerprint = stored;
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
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
    // Re-check after await — PASSWORD_RECOVERY may have armed the gate mid-flight.
    if (isPasswordRecoveryPending()) return null;
    if (sessionMatchesRecovery(data.session)) return null;
    try {
      const workspace = await supabaseWorkspaceMfaStatus();
      if (workspace && !workspace.verified) return null;
      const me = await supabaseMe();
      // Client identities are rejected at sign-in. Never hydrate the shell for
      // them: BrandProvider would fire RLS-denied project reads before the
      // rejection lands. signInWithPassword's own cleanup handles the session.
      if (me.permissions.client) return null;
      return me;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 400)) {
        if (error.code === "mfa_required") return null;
        if (await supabaseRegistrationPending().catch(() => false)) return null;
        await supabaseSignOut().catch(() => undefined);
        await clearLegacyDjangoSession();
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

export async function prepareSignupMfa() {
  return dataBackend() === "supabase" ? supabaseSignupMfaGate() : null;
}

export async function resumeLoginMfa(confirmationCallback: boolean) {
  if (dataBackend() !== "supabase" || isPasswordRecoveryPending()) return null;
  const client = getSupabase();
  const { data } = await client.auth.getSession();
  if (!data.session || isPasswordRecoveryPending()) return null;
  const workspace = await supabaseWorkspaceMfaStatus();
  if (!workspace) {
    const gate = confirmationCallback ? await prepareSignupMfa() : null;
    return gate ? { gate, signup: true } : null;
  }
  if (confirmationCallback && await supabaseRegistrationPending()) {
    await client.auth.signOut({ scope: "local" });
    return { pending: true } as const;
  }
  if (!workspace.active || workspace.verified) return null;
  const gate = await supabaseMfaPrepareGate();
  return gate.kind === "ready" ? null : { gate, signup: false };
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
    await clearLegacyDjangoSession();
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
    if (!isPasswordRecoveryPending()) {
      throw new ApiError(403, "Нууц үг сэргээх сесс байхгүй.");
    }
    await supabaseUpdatePassword(password);
    return;
  }
  throw new ApiError(501, "Нууц үг солих энэ горимд боломжгүй.");
}

export async function signOut(): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSignOut();
    await clearLegacyDjangoSession();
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
    await withSessionMfa(async () => {
      const { error } = await getSupabase().rpc("require_recent_workspace_mfa");
      if (error && error.code !== "PGRST202") mapSupabaseError(error);
      await supabaseChangePassword(current, next);
    });
    return;
  }
  await api("/auth/password/change/", { method: "POST", body: payload });
}

/** Subscribe to Supabase auth changes; no-op in Django mode. Returns unsubscribe. */
export function subscribeAuth(onChange: () => void): () => void {
  if (dataBackend() !== "supabase") return () => undefined;
  const client = tryGetSupabase();
  if (!client) return () => undefined;
  const { data } = client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      // Only a real GoTrue recovery event may arm the gate (not crafted URL fragments).
      markPasswordRecovery(session);
    }
    if (event === "INITIAL_SESSION") {
      // Two rAFs: allow PASSWORD_RECOVERY (often scheduled next) to arm before fetchMe.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => onChange());
      });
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
    await clearLegacyDjangoSession();
  }
}
