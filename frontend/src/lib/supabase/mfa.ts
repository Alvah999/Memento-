import { ApiError } from "../../api";
import { getSupabase } from "./client";
import { deviceTrustBind, deviceTrustRegister, sessionAssuranceOk } from "./deviceTrust";
import { mapSupabaseError } from "./errors";

export type MfaFactorSummary = {
  id: string;
  friendlyName: string;
  status: string;
  factorType: string;
};

export type MfaStatus = {
  aal: "aal1" | "aal2" | string;
  nextLevel: "aal1" | "aal2" | string | null;
  enrolled: boolean;
  factorId: string | null;
  factorName: string | null;
  factors: MfaFactorSummary[];
};

const FACTOR_NAME = "MEMENTO OS";

export function normalizeTotpCode(raw: string): string {
  return (raw || "").replace(/\D/g, "").slice(0, 8);
}

function throwTotpError(error: { message?: string; code?: string } | null): never {
  const message = error?.message || "";
  if (/invalid\s*totp|invalid.*(code|token)|otp/i.test(message)) {
    throw new ApiError(
      422,
      "Invalid TOTP code. Use the current 6-digit code from the MEMENTO OS authenticator entry, or reset the factor if that entry is missing.",
    );
  }
  mapSupabaseError(error);
}

export async function supabaseMfaStatus(): Promise<MfaStatus> {
  const client = getSupabase();
  const { data: aalData, error: aalError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) mapSupabaseError(aalError);
  const { data: factors, error } = await client.auth.mfa.listFactors();
  if (error) mapSupabaseError(error);

  const all = (factors?.all || []) as {
    id: string;
    friendly_name?: string;
    status?: string;
    factor_type?: string;
  }[];
  const summaries: MfaFactorSummary[] = all.map((row) => ({
    id: row.id,
    friendlyName: row.friendly_name || "",
    status: row.status || "",
    factorType: row.factor_type || "",
  }));

  const verifiedTotp =
    (factors?.totp || []).find((row) => row.status === "verified" && (row.friendly_name || "") === FACTOR_NAME) ||
    (factors?.totp || []).find((row) => row.status === "verified") ||
    null;

  return {
    aal: aalData?.currentLevel || "aal1",
    nextLevel: aalData?.nextLevel || null,
    enrolled: Boolean(verifiedTotp),
    factorId: verifiedTotp?.id || null,
    factorName: verifiedTotp?.friendly_name || null,
    factors: summaries,
  };
}

/** Drop leftover unverified TOTP factors so enroll can be retried after refresh/failure. */
async function clearUnverifiedTotpFactors(): Promise<void> {
  const client = getSupabase();
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) mapSupabaseError(error);
  const pending = (data?.all || []).filter(
    (row) => row.factor_type === "totp" && row.status === "unverified",
  );
  for (const factor of pending) {
    const { error: unenrollError } = await client.auth.mfa.unenroll({ factorId: factor.id });
    if (unenrollError) mapSupabaseError(unenrollError);
  }
}

export async function supabaseMfaStartEnroll(): Promise<{
  factorId: string;
  qr: string;
  secret: string;
  uri: string;
}> {
  const status = await supabaseMfaStatus();
  if (status.enrolled) {
    throw new ApiError(
      409,
      "A verified authenticator already exists. Challenge with its code, or use authorized recovery to replace it.",
    );
  }
  await clearUnverifiedTotpFactors();
  const { data, error } = await getSupabase().auth.mfa.enroll({
    factorType: "totp",
    friendlyName: FACTOR_NAME,
  });
  if (error) throwTotpError(error);
  if (!data?.id || !data.totp) throw new ApiError(400, "MFA enroll failed.");
  return {
    factorId: data.id,
    qr: data.totp.qr_code,
    secret: data.totp.secret,
    uri: data.totp.uri || "",
  };
}

async function challengeAndVerify(factorId: string, code: string): Promise<void> {
  const normalized = normalizeTotpCode(code);
  if (normalized.length < 6) throw new ApiError(400, "Enter the 6-digit authenticator code.");
  const client = getSupabase();
  const challenge = await client.auth.mfa.challenge({ factorId });
  if (challenge.error) throwTotpError(challenge.error);
  const verify = await client.auth.mfa.verify({
    factorId,
    challengeId: challenge.data!.id,
    code: normalized,
  });
  if (verify.error) throwTotpError(verify.error);
}

export async function supabaseMfaVerifyEnroll(factorId: string, code: string): Promise<MfaStatus> {
  await challengeAndVerify(factorId, code);
  await deviceTrustRegister().catch(() => false);
  return supabaseMfaStatus();
}

/** Step-up an already-enrolled factor to aal2 for the current session. */
export async function supabaseMfaVerifyChallenge(code: string, factorId?: string): Promise<MfaStatus> {
  const status = await supabaseMfaStatus();
  const id = factorId || status.factorId;
  if (!id) throw new ApiError(400, "MFA not enrolled.");
  await challengeAndVerify(id, code);
  await deviceTrustRegister().catch(() => false);
  return supabaseMfaStatus();
}

export async function supabaseMfaCancelEnroll(): Promise<void> {
  await clearUnverifiedTotpFactors();
}

/**
 * Owner-authorized recovery: remove verified TOTP factors for THIS session user only,
 * after an explicit confirmation phrase. Does not touch other users.
 */
export async function supabaseMfaReplaceAuthenticator(confirmPhrase: string): Promise<MfaStatus> {
  if ((confirmPhrase || "").trim() !== "RESET MFA") {
    throw new ApiError(400, 'Type RESET MFA to authorize authenticator recovery.');
  }
  const status = await supabaseMfaStatus();
  // Fresh AAL2 required — device trust must not authorize authenticator replacement.
  if (status.aal !== "aal2") {
    throw new ApiError(
      403,
      "AAL2 is required to replace a verified authenticator. If the authenticator is lost, request owner Auth Admin recovery outside the SPA.",
    );
  }
  const { error: freshError } = await getSupabase().rpc("require_fresh_mfa" as never, { p_max_age_seconds: 600 } as never);
  if (freshError) {
    throw new ApiError(403, "Fresh MFA verification is required to replace the authenticator.", "mfa_required");
  }
  const client = getSupabase();
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) mapSupabaseError(error);
  const verified = (data?.all || []).filter(
    (row) => row.factor_type === "totp" && row.status === "verified",
  );
  for (const factor of verified) {
    const { error: unenrollError } = await client.auth.mfa.unenroll({ factorId: factor.id });
    if (unenrollError) mapSupabaseError(unenrollError);
  }
  await clearUnverifiedTotpFactors();
  // Factor delete trigger revokes server trust; clear first-party cookie too.
  const { deviceTrustRevoke } = await import("./deviceTrust");
  await deviceTrustRevoke().catch(() => undefined);
  return supabaseMfaStatus();
}

export type MfaGateNeed =
  | { kind: "ready"; status: MfaStatus }
  | { kind: "challenge"; status: MfaStatus }
  | { kind: "enroll"; status: MfaStatus; enroll: { factorId: string; qr: string; secret: string; uri: string } };

/** Inspect session AAL and return the next actionable MFA step for privileged RPCs. */
export async function supabaseMfaPrepareGate(): Promise<MfaGateNeed> {
  const status = await supabaseMfaStatus();
  if (status.aal === "aal2") return { kind: "ready", status };
  if (status.enrolled && status.factorId) return { kind: "challenge", status };
  const enroll = await supabaseMfaStartEnroll();
  return { kind: "enroll", status, enroll };
}

/**
 * Local-only: ordinary staff may enter the workspace at AAL1 when talking to a
 * loopback Supabase URL under Vite DEV (or VITE_LOCAL_MFA_LOGIN=optional).
 * CEO / Super Admin still require login AAL2. Privileged RPCs keep step-up via
 * supabaseMfaPrepareGate / registerSessionMfaElevator regardless of this flag.
 * Production must leave VITE_LOCAL_MFA_LOGIN unset or "required".
 */
export function isLocalMfaLoginOptional(): boolean {
  const flag = String(import.meta.env.VITE_LOCAL_MFA_LOGIN || "").trim().toLowerCase();
  if (flag === "required") return false;
  if (flag === "optional") return true;
  // CI E2E must exercise real login AAL2; never treat the runner as optional-MFA DEV.
  if (String(import.meta.env.VITE_CI || "").trim() === "1") return false;
  const url = String(import.meta.env.VITE_SUPABASE_URL || "");
  return Boolean(import.meta.env.DEV) && /^(https?:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?\/?$/i.test(url);
}

/** Login-time AAL2 gate — not the same as privileged-action step-up. */
export function sessionMfaRequiredAtLogin(me?: import("../../api").Me | null): boolean {
  if (!me || me.permissions?.client) return false;
  if (me.role === "ceo" || me.role === "super_admin") return true;
  if (isLocalMfaLoginOptional() && (me.role === "employee" || me.role === "manager")) return false;
  return true;
}

/**
 * Session policy: privileged roles enroll once and verify AAL2 at auth time.
 * Local ordinary staff may skip login AAL2; server MFA gates still apply.
 * Throws ApiError(428) with `.gate` when enroll/challenge is still required.
 */
export class MfaSessionPendingError extends ApiError {
  gate: Extract<MfaGateNeed, { kind: "enroll" | "challenge" }>;
  me?: import("../../api").Me;
  constructor(
    gate: Extract<MfaGateNeed, { kind: "enroll" | "challenge" }>,
    me?: import("../../api").Me,
    readonly signup = false,
  ) {
    super(
      428,
      gate.kind === "enroll" ? "MFA enrollment required." : "MFA verification required.",
      "mfa_required",
    );
    this.gate = gate;
    this.me = me;
  }
}

export async function ensureSessionMfa(me?: import("../../api").Me): Promise<MfaStatus> {
  if (!sessionMfaRequiredAtLogin(me)) return supabaseMfaStatus();

  // Remembered device: bind HttpOnly cookie → session_id without TOTP prompt.
  if (await deviceTrustBind().catch(() => false)) {
    return supabaseMfaStatus();
  }

  // Already assured (bound trust from earlier bind, or aal2 within 7-day amr window).
  if (await sessionAssuranceOk().catch(() => false)) {
    const status = await supabaseMfaStatus();
    if (status.aal === "aal2") await deviceTrustRegister().catch(() => false);
    return status;
  }

  const status = await supabaseMfaStatus();
  if (status.aal === "aal2") {
    // Stale aal2 past 7-day amr window: force a fresh challenge, then re-mint trust.
    if (status.factorId) {
      throw new MfaSessionPendingError({ kind: "challenge", status }, me);
    }
  }
  const gate = await supabaseMfaPrepareGate();
  if (gate.kind === "ready") {
    await deviceTrustRegister().catch(() => false);
    return gate.status;
  }
  throw new MfaSessionPendingError(gate, me);
}
