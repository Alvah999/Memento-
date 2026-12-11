import { expect, test } from "@playwright/test";
import {
  apiLogin,
  callRpc,
  cleanupMfa,
  expectCleanNetwork,
  observe,
  prepare,
  reportObserved,
  signInWithMfa,
  USERS,
  visitStaffRoutes,
} from "./helpers";

test("manager signs in with MFA and gets the first-stage attendance review by role", async ({ page, request }, testInfo) => {
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.manager);
    await expect(page.locator("aside.side")).toBeVisible();
    await visitStaffRoutes(page);
    await page.goto("/people");
    const employee = page.getByRole("button", { name: /E2E Employee/ });
    await expect(employee).toBeVisible();
    await employee.click();
    await expect(employee).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".workspace-person-details")).toContainText("E2E Brand Aurora");
    await expect(page.getByRole("button", { name: /E2E Client/ })).toHaveCount(0);

    await page.goto("/attendance");
    await expect(page.getByText("Attendance policy is inactive.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /clock in/i })).toHaveCount(0);
    // Batch 06 binds the first review stage to the manager role: the manager reviews
    // leave/WFH/trip requests, while corrections and location flags stay CEO-only.
    await expect(page.getByRole("heading", { name: "Manager review", exact: true })).toBeVisible();
    await expect(page.getByText("Correction review", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Location review", { exact: true })).toHaveCount(0);

    // The RPC must independently enforce the same role binding.
    const token = await apiLogin(request, USERS.manager);
    const workspace = await callRpc(request, token, "rpc_attendance_workspace");
    expect(workspace.status(), await workspace.text()).toBe(200);
    const data = (await workspace.json()) as {
      active: boolean;
      can_review_request: boolean;
      can_review_correction: boolean;
      can_review_location: boolean;
      request_stage: string | null;
    };
    expect(data.active).toBe(false);
    expect(data.can_review_request).toBe(true);
    expect(data.request_stage).toBe("manager_review");
    expect(data.can_review_correction).toBe(false);
    expect(data.can_review_location).toBe(false);

    const inbox = await callRpc(request, token, "rpc_attendance_request_inbox");
    expect(inbox.status(), await inbox.text()).toBe(200);
    expect(await inbox.json()).toEqual([]);

    const corrections = await callRpc(request, token, "rpc_attendance_correction_inbox");
    expect(corrections.status(), await corrections.text()).toBe(403);
    expect((await corrections.json()).message).toBe("forbidden");

    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "manager", observed);
    await cleanupMfa(page);
  }
});
