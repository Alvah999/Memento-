import crypto from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  apiLogin,
  callRpc,
  cleanupMfa,
  expectCleanNetwork,
  observe,
  prepare,
  reportObserved,
  SEED,
  sessionToken,
  signInWithMfa,
  USERS,
  visitStaffRoutes,
} from "./helpers";

test("employee signs in with MFA and sees seeded work while attendance stays inactive", async ({ page, request }, testInfo) => {
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.employee);
    await expect(page.locator("aside.side")).toBeVisible();
    await visitStaffRoutes(page);

    // Seeded project, task and equipment are visible to the assigned employee.
    await page.goto("/projects");
    await expect(page.getByText(SEED.project, { exact: true }).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/tasks");
    await expect(page.getByText(SEED.task, { exact: true }).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/equipment");
    await expect(page.getByText(SEED.equipment, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(SEED.equipmentSerial, { exact: false }).first()).toBeVisible();

    // No approved attendance policy: the UI must be explicit and offer no clock action.
    await page.goto("/attendance");
    await expect(page.getByText("Attendance policy is inactive.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /clock in/i })).toHaveCount(0);

    // And the RPC must reject the clock action rather than silently succeeding.
    const unverified = await callRpc(request, await apiLogin(request, USERS.employee), "rpc_attendance_clock", {
      p_id: crypto.randomUUID(),
      p_action: "clock_in",
    });
    expect(unverified.status()).toBe(403);
    expect(await unverified.json()).toMatchObject({ message: "mfa_required" });
    const token = await sessionToken(page);
    const clock = await callRpc(request, token, "rpc_attendance_clock", {
      p_id: crypto.randomUUID(),
      p_action: "clock_in",
    });
    expect(clock.status(), await clock.text()).toBe(400);
    const clockError = (await clock.json()) as { code: string; message: string };
    expect(clockError.code).toBe("22023");
    expect(clockError.message).toBe("attendance_inactive");

    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "employee", observed);
    await cleanupMfa(page);
  }
});
