/**
 * Smoke: withSessionMfa elevates once then retries; second mfa_required fails.
 * Run: node frontend/scripts/mfa-assurance-smoke.mjs
 */
import assert from "node:assert/strict";

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isMfaRequiredError(error) {
  if (!(error instanceof ApiError)) return false;
  if (error.code === "mfa_required") return true;
  return /mfa_required/i.test(error.message || "");
}

let elevator = null;
let inflight = null;

function registerSessionMfaElevator(next) {
  elevator = next;
}

async function elevateSessionMfa() {
  if (!elevator) throw new ApiError(403, "no elevator", "mfa_required");
  if (!inflight) {
    inflight = Promise.resolve()
      .then(() => elevator())
      .finally(() => {
        inflight = null;
      });
  }
  await inflight;
}

async function withSessionMfa(operation) {
  try {
    return await operation();
  } catch (error) {
    if (!isMfaRequiredError(error)) throw error;
    await elevateSessionMfa();
    return await operation();
  }
}

let elevates = 0;
registerSessionMfaElevator(async () => {
  elevates += 1;
});

let attempts = 0;
const result = await withSessionMfa(async () => {
  attempts += 1;
  if (attempts === 1) throw new ApiError(403, "MFA шаардлагатай", "mfa_required");
  return "ok";
});
assert.equal(result, "ok");
assert.equal(attempts, 2);
assert.equal(elevates, 1);

attempts = 0;
elevates = 0;
await assert.rejects(
  () =>
    withSessionMfa(async () => {
      attempts += 1;
      throw new ApiError(403, "still", "mfa_required");
    }),
  (err) => err instanceof ApiError && err.code === "mfa_required" && attempts === 2 && elevates === 1,
);

registerSessionMfaElevator(null);
await assert.rejects(
  () => withSessionMfa(async () => {
    throw new ApiError(403, "MFA", "mfa_required");
  }),
  (err) => err instanceof ApiError && err.code === "mfa_required",
);

console.log("mfa-assurance-smoke: PASS");
