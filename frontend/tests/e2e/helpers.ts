import crypto from "node:crypto";
import { expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

export const SEED_PASSWORD = "MementoE2E_local_2026!";

export const USERS = {
  superAdmin: "e2e-super@example.test",
  ceo: "e2e-ceo@example.test",
  manager: "e2e-manager@example.test",
  employee: "e2e-employee@example.test",
  client: "e2e-client@example.test",
} as const;

export const SEED = {
  brand: "E2E Brand Aurora",
  project: "E2E Project Phoenix",
  projectId: "33333333-3333-4333-8333-333333333333",
  restrictedProjectId: "33333333-3333-4333-8333-333333333334",
  task: "E2E Task Site survey",
  equipment: "E2E Camera Kit",
  equipmentSerial: "E2E-SN-001",
} as const;

/** Workspace routes reachable by every internal staff role. */
export const STAFF_ROUTES = [
  "/",
  "/projects",
  "/tasks",
  "/calendar",
  "/chats",
  "/finance",
  "/equipment",
  "/people",
  "/attendance",
  "/kpi",
  "/settings",
] as const;

export type Observed = {
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: { method: string; status: number; url: string }[];
};

export type AllowedHttpFailure = { method: string; pathname: string; status: number };

/**
 * Fail on any HTTP >= 400 response (except explicitly allowed ones) and on any
 * page error. Supabase mode must not emit legacy Django bridge probes: there is
 * no visible legacy cookie in these contexts, so no CSRF/logout request is due.
 */
export function expectCleanNetwork(
  observed: Observed,
  extraAllowed: AllowedHttpFailure[] = [],
): void {
  const allowed = [...extraAllowed];
  const unexpected = observed.httpErrors.filter((error) => {
    // Device-trust soft misses (no cookie / expired) must not fail role login suites.
    if (/\/api\/device-trust\b/i.test(error.url)) return false;
    const pathname = new URL(error.url).pathname;
    return !allowed.some(
      (entry) =>
        entry.method === error.method &&
        entry.pathname === pathname &&
        entry.status === error.status,
    );
  });
  expect(unexpected, JSON.stringify(unexpected, null, 2)).toEqual([]);
  expect(observed.pageErrors, JSON.stringify(observed.pageErrors, null, 2)).toEqual([]);
}

export function observe(page: Page): Observed {
  const observed: Observed = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  page.on("console", (message) => {
    if (message.type() === "error") observed.consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    observed.pageErrors.push(error.stack || error.message);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      observed.httpErrors.push({
        method: response.request().method(),
        status: response.status(),
        url: response.url(),
      });
    }
  });
  return observed;
}

/** Select the catalog and skip the first-visit door intro. */
export async function prepare(page: Page, locale: "en" | "mn" = "en"): Promise<void> {
  await page.addInitScript((language) => {
    window.localStorage.setItem("mementos.locale", language);
    // LivingDoorLayout/BeyondTheDoor gates the login form behind this key.
    window.sessionStorage.setItem("mementos.auth.openingSeen", "1");
  }, locale);
}

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const normalized = input.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of normalized) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error(`Invalid base32 character: ${character}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP: HMAC-SHA1, 30 second step, 6 digits. */
export function totp(secret: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}

/**
 * Sign in through the real login form. Completes TOTP enroll/challenge when shown.
 * Local DEV loopback may skip login MFA for employee/manager; CEO/SA still enroll.
 * CI always requires the MFA modal (VITE_LOCAL_MFA_LOGIN=required / VITE_CI=1).
 * Requires tests/e2e/seed.sql to have cleared MFA factors when enrollment is required.
 */
export async function signInWithMfa(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  // Living Door intro may cover the form until Skip — never block sign-in on the intro.
  const skip = page.getByRole("button", { name: /^(Алгасах|Skip)$/ });
  try {
    if (await skip.isVisible({ timeout: 1_500 })) {
      await skip.click({ timeout: 3_000, force: true });
    }
  } catch {
    /* Intro already dismissed or not shown. */
  }
  await page.locator("#gk-email").waitFor({ state: "visible", timeout: 30_000 });
  await page.locator("#gk-email").fill(email);
  await page.locator("#gk-password").fill(SEED_PASSWORD);
  await page.locator("#gk-submit").click();

  const dialog = page.locator(".sa-mfa-modal");
  const requireMfa = process.env.CI === "1";
  try {
    await dialog.waitFor({ state: "visible", timeout: requireMfa ? 20_000 : 12_000 });
  } catch {
    if (requireMfa) {
      throw new Error(
        `Expected MFA modal for ${email} under CI. Check VITE_LOCAL_MFA_LOGIN=required and seed MFA cleanup.`,
      );
    }
    await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
    await expect(page.locator("aside.side, nav.bottom-navigation").first()).toBeVisible({ timeout: 20_000 });
    return;
  }

  const secret = (await dialog.locator(".sa-mfa-secret").textContent())?.trim();
  if (!secret) {
    throw new Error(
      "MFA challenge modal has no enrollment secret. Reapply tests/e2e/seed.sql to clear MFA factors.",
    );
  }

  await dialog.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
  await dialog.getByRole("button", { name: /^(Confirm|Батлах)$/ }).click({ timeout: 15_000 });

  await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
  // Desktop: sidebar; mobile shell may only expose bottom nav until drawer opens.
  await expect(page.locator("aside.side, nav.bottom-navigation").first()).toBeVisible({ timeout: 20_000 });
}

/** Visit every staff route and prove the shell and page heading render. */
export async function visitStaffRoutes(page: Page): Promise<void> {
  for (const path of STAFF_ROUTES) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    await expect(page).not.toHaveURL(/\/login/);
    // Let the route's data request settle before moving on.
    await page.waitForTimeout(350);
  }
}

export function reportObserved(testInfo: TestInfo, label: string, observed: Observed): void {
  void testInfo.attach(`observed-${label}`, {
    body: JSON.stringify({ label, ...observed }, null, 2),
    contentType: "application/json",
  });
  const httpSummary: Record<string, number> = {};
  for (const error of observed.httpErrors) {
    const key = `${error.status} ${error.method} ${error.url}`;
    httpSummary[key] = (httpSummary[key] ?? 0) + 1;
  }
  console.log(
    `OBSERVED ${label} ${JSON.stringify({
      consoleErrors: observed.consoleErrors.length,
      pageErrors: observed.pageErrors,
      httpErrors: httpSummary,
    })}`,
  );
}

export async function apiLogin(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    headers: { apikey: SUPABASE_ANON_KEY },
    data: { email, password: SEED_PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(200);
  const body = (await response.json()) as { access_token?: string };
  expect(body.access_token).toBeTruthy();
  return body.access_token as string;
}

export function callRpc(
  request: APIRequestContext,
  token: string,
  name: string,
  data: Record<string, unknown> = {},
) {
  return request.post(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    data,
  });
}

/** Read the current Supabase access token (AAL2 while an MFA session is live). */
export async function sessionToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("sb-") && key.endsWith("-auth-token")) {
        const raw = window.localStorage.getItem(key);
        if (raw) return (JSON.parse(raw) as { access_token?: string }).access_token ?? null;
      }
    }
    return null;
  });
  expect(token).toBeTruthy();
  return token as string;
}

/** Authorized PostgREST read, e.g. `projects?id=eq.<uuid>&select=id,status`. */
export function restGet(
  request: APIRequestContext,
  token: string,
  query: string,
) {
  return request.get(`${SUPABASE_URL}/rest/v1/${query}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
}

/** Remove TOTP factors so a rerun starts from enrollment again. */
export async function cleanupMfa(page: Page): Promise<void> {
  try {
    const token = await page.evaluate(() => {
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (key?.startsWith("sb-") && key.endsWith("-auth-token")) {
          const raw = window.localStorage.getItem(key);
          if (raw) return (JSON.parse(raw) as { access_token?: string }).access_token ?? null;
        }
      }
      return null;
    });
    if (!token) return;
    // GoTrue has no GET /factors; the user object carries the factor list.
    // Deletion only works with the AAL2 token stored after TOTP verification.
    const response = await page.request.get(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
    if (!response.ok()) return;
    const user = (await response.json()) as { factors?: { id: string }[] };
    for (const factor of user.factors ?? []) {
      await page.request.delete(`${SUPABASE_URL}/auth/v1/factors/${factor.id}`, {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
      });
    }
  } catch {
    // Cleanup is best effort; seed.sql is the source of truth.
  }
}
