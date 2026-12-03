import { ApiError } from "../../api";
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";

export type MfaStatus = {
  aal: "aal1" | "aal2" | string;
  enrolled: boolean;
  factorId: string | null;
};

const FACTOR_NAME = "MEMENTO OS";

export async function supabaseMfaStatus(): Promise<MfaStatus> {
  const client = getSupabase();
  const { data: aalData, error: aalError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) mapSupabaseError(aalError);
  const { data: factors, error } = await client.auth.mfa.listFactors();
  if (error) mapSupabaseError(error);
  const totp = (factors?.totp || []).find((row) => row.status === "verified") || null;
  return {
    aal: aalData?.currentLevel || "aal1",
    enrolled: Boolean(totp),
    factorId: totp?.id || null,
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
}> {
  await clearUnverifiedTotpFactors();
  const { data, error } = await getSupabase().auth.mfa.enroll({
    factorType: "totp",
    friendlyName: FACTOR_NAME,
  });
  if (error) mapSupabaseError(error);
  if (!data?.id || !data.totp) throw new ApiError(400, "MFA enroll failed.");
  return {
    factorId: data.id,
    qr: data.totp.qr_code,
    secret: data.totp.secret,
  };
}

async function challengeAndVerify(factorId: string, code: string): Promise<void> {
  const client = getSupabase();
  const challenge = await client.auth.mfa.challenge({ factorId });
  if (challenge.error) mapSupabaseError(challenge.error);
  const verify = await client.auth.mfa.verify({
    factorId,
    challengeId: challenge.data!.id,
    code: code.trim(),
  });
  if (verify.error) mapSupabaseError(verify.error);
}

export async function supabaseMfaVerifyEnroll(factorId: string, code: string): Promise<void> {
  await challengeAndVerify(factorId, code);
}

/** Step-up an already-enrolled factor to aal2 for the current session. */
export async function supabaseMfaVerifyChallenge(code: string): Promise<MfaStatus> {
  const status = await supabaseMfaStatus();
  if (!status.factorId) throw new ApiError(400, "MFA not enrolled.");
  await challengeAndVerify(status.factorId, code);
  return supabaseMfaStatus();
}

export async function supabaseMfaCancelEnroll(): Promise<void> {
  await clearUnverifiedTotpFactors();
}

export type MfaGateNeed =
  | { kind: "ready"; status: MfaStatus }
  | { kind: "challenge"; status: MfaStatus }
  | { kind: "enroll"; status: MfaStatus; enroll: { factorId: string; qr: string; secret: string } };

/** Inspect session AAL and return the next actionable MFA step for privileged RPCs. */
export async function supabaseMfaPrepareGate(): Promise<MfaGateNeed> {
  const status = await supabaseMfaStatus();
  if (status.aal === "aal2") return { kind: "ready", status };
  if (status.enrolled && status.factorId) return { kind: "challenge", status };
  const enroll = await supabaseMfaStartEnroll();
  return { kind: "enroll", status, enroll };
}
