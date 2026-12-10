import { expect, test } from "@playwright/test";
import {
  cleanupMfa,
  expectCleanNetwork,
  observe,
  prepare,
  reportObserved,
  signInWithMfa,
  USERS,
  visitStaffRoutes,
} from "./helpers";

test("ceo signs in with MFA, reaches all staff routes, and has no admin console", async ({ page }, testInfo) => {
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.ceo);
    await expect(page.locator("aside.side")).toBeVisible();

    await visitStaffRoutes(page);

    // Admin console is super_admin only; the CEO must be redirected to the app.
    await page.goto("/admin/overview");
    await expect(page).toHaveURL("/", { timeout: 20_000 });
    await expect(page.locator(".sa-rail")).toHaveCount(0);

    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "ceo", observed);
    await cleanupMfa(page);
  }
});
