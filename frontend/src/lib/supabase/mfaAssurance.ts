/**
 * Central session-assurance orchestration for Supabase AAL2.
 * Ordinary RPCs that fail with mfa_required elevate once via the registered UI
 * handler, then retry — no dead-end toasts and no per-button MFA wiring.
 */
import { ApiError } from "../../api";

export type SessionMfaElevator = (fresh: boolean) => Promise<void>;

let elevator: SessionMfaElevator | null = null;
let inflight: Promise<void> | null = null;

export function registerSessionMfaElevator(next: SessionMfaElevator | null): void {
  elevator = next;
}

export function isMfaRequiredError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === "mfa_required") return true;
  return /mfa_required|MFA шаардлагатай|MFA verification required|MFA enrollment required/i.test(
    error.message || "",
  );
}

/**
 * Prompt the registered UI to raise the session to AAL2 (enroll or challenge).
 * Concurrent callers share one in-flight elevation.
 */
export async function elevateSessionMfa(fresh = false): Promise<void> {
  if (!elevator) {
    throw new ApiError(403, "MFA шаардлагатай. Баталгаажуулаад дахин оролдоно уу.", "mfa_required");
  }
  if (!inflight) {
    inflight = Promise.resolve()
      .then(() => elevator!(fresh))
      .finally(() => {
        inflight = null;
      });
  }
  await inflight;
}

/** Run an operation; on mfa_required elevate once and retry exactly once. */
export async function withSessionMfa<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!isMfaRequiredError(error)) throw error;
    await elevateSessionMfa(error instanceof ApiError && error.code === "fresh_mfa_required");
    return await operation();
  }
}
