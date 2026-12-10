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

test("super_admin signs in with MFA, reaches the dashboard, all staff routes and /admin", async ({ page }, testInfo) => {
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.superAdmin);

    // Dashboard shell for the highest-privilege staff role.
    await expect(page.locator("aside.side")).toBeVisible();
    await expect(page.getByText("Super Admin", { exact: false }).first()).toBeVisible();

    await visitStaffRoutes(page);

    await page.goto("/admin/overview");
    await expect(page.locator(".sa-rail")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/admin\/overview/);

    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "super-admin", observed);
    await cleanupMfa(page);
  }
});
