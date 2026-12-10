import { expect, test } from "@playwright/test";
import {
  apiLogin,
  callRpc,
  cleanupMfa,
  expectCleanNetwork,
  observe,
  prepare,
  reportObserved,
  SEED_PASSWORD,
  USERS,
} from "./helpers";

test("client is rejected at sign-in with the workspace-excluded message and never gets a session", async ({ page, request }, testInfo) => {
  const observed = observe(page);
  await prepare(page);
  try {
    await page.goto("/login");
    await page.locator("#gk-email").fill(USERS.client);
    await page.locator("#gk-password").fill(SEED_PASSWORD);
    await page.locator("#gk-submit").click();

    const alert = page.locator("#auth-error");
    await expect(alert).toBeVisible({ timeout: 20_000 });
    await expect(alert).toHaveText("Workspace access is restricted to staff.");

    // The client is rejected before MFA, so no enrollment/challenge dialog appears.
    await expect(page.locator(".sa-mfa-modal")).toHaveCount(0);
    await expect(page).toHaveURL(/\/login/);

    // supabaseSignIn signs the rejected session out again.
    const storedSession = await page.evaluate(() =>
      Object.keys(window.localStorage).some((key) => {
        if (!key.startsWith("sb-") || !key.endsWith("-auth-token")) return false;
        const raw = window.localStorage.getItem(key);
        return Boolean(raw && raw.includes("access_token"));
      }),
    );
    expect(storedSession).toBe(false);

    // The API independently proves the role: client, with client permissions set.
    const token = await apiLogin(request, USERS.client);
    const meResponse = await callRpc(request, token, "rpc_me");
    expect(meResponse.status(), await meResponse.text()).toBe(200);
    const me = (await meResponse.json()) as {
      role: string;
      permissions: { client: boolean };
    };
    expect(me.role).toBe("client");
    expect(me.permissions.client).toBe(true);

    // Rejected before MFA, but the short-lived pre-rejection session still fires
    // one workspace read that RLS answers with 401.
    expectCleanNetwork(observed, [
      { method: "GET", pathname: "/rest/v1/projects", status: 401 },
    ]);
  } finally {
    reportObserved(testInfo, "client-denial", observed);
    await cleanupMfa(page);
  }
});
