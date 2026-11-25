import { ApiError } from "../../api";
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";

export type MfaStatus = {
  aal: "aal1" | "aal2" | string;
  enrolled: boolean;
  factorId: string | null;
};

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

export async function supabaseMfaStartEnroll(): Promise<{
  factorId: string;
  qr: string;
  secret: string;
}> {
  const { data, error } = await getSupabase().auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "MEMENTO OS",
  });
  if (error) mapSupabaseError(error);
  if (!data?.id || !data.totp) throw new ApiError(400, "MFA enroll failed.");
  return {
    factorId: data.id,
    qr: data.totp.qr_code,
    secret: data.totp.secret,
  };
}

export async function supabaseMfaVerifyEnroll(factorId: string, code: string): Promise<void> {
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
