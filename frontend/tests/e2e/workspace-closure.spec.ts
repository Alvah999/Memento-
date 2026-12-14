import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../../playwright.config";
import { callRpc, cleanupMfa, restGet, SEED, SEED_PASSWORD, sessionToken, signInWithMfa, totp, USERS } from "./helpers";

async function prepareWorkspace(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem("mementos.locale")) localStorage.setItem("mementos.locale", "en");
    sessionStorage.setItem("mementos.auth.openingSeen", "1");
  });
}

function sidebar(page: Page) {
  return page.locator("aside.side");
}

test("scoped workspace search, navigation, notification reads and Materials Trash persist", async ({ page, request }) => {
  test.setTimeout(100_000);
  await prepareWorkspace(page);
  await signInWithMfa(page, USERS.manager);
  try {
    const side = sidebar(page);
    for (const [group, links] of [
      ["Home", ["Dashboard"]],
      ["Work", ["Projects & Tasks", "Chat", "Materials"]],
      ["Ops", ["Finance", "Equipment"]],
      ["Team", ["People", "Attendance", "KPI"]],
    ] as const) {
      for (const label of links) {
        const item = side.getByRole("group", { name: group, exact: true }).getByRole("link", { name: label, exact: true });
        await item.click();
        await expect(item).toHaveAttribute("aria-current", "page");
        await expect(page.locator("h1").first()).toBeVisible();
      }
    }
    await expect(side.getByRole("link", { name: "Calendar", exact: true })).toHaveCount(0);
    await page.goto("/calendar");
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(side.getByRole("link", { name: "Audit History" })).toHaveCount(0);
    await expect(side.getByRole("link", { name: "Admin Control" })).toHaveCount(0);
    await expect(side.getByRole("button", { name: "Add brand" })).toHaveCount(0);
    const search = page.getByRole("textbox", { name: "Search", exact: true });
    await search.fill("E2E Restricted");
    await expect(page.getByText("No matching results.")).toBeVisible();
    await search.fill(SEED.task);
    await page.getByRole("button", { name: SEED.task, exact: true }).click();
    await expect(page).toHaveURL(/\/tasks\?task=/);
    await expect(page.getByText(SEED.task).first()).toBeVisible();
    // The task sheet is modal: its backdrop covers the header actions until it
    // is dismissed, so close it before using the notification indicator.
    const drawer = page.locator(".drawer-back");
    await expect(drawer).toBeVisible();
    await drawer.click({ position: { x: 8, y: 8 } });
    await expect(drawer).toHaveCount(0);

    await page.getByRole("link", { name: /^Notifications \([1-9]/ }).click();
    await page.getByRole("link", { name: "E2E workspace notification" }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${SEED.projectId}$`));
    let token = await sessionToken(page);
    const notification = await restGet(request, token, "notifications?id=eq.48100000-0000-4000-8000-000000000001&select=read_at");
    expect((await notification.json())[0].read_at).toBeTruthy();

    await page.goto(`/files?projectId=${SEED.projectId}`);
    const materialName = `Batch 4 material ${Date.now()}`;
    await page.locator('input[type="file"]').setInputFiles({
      name: `${materialName}.txt`, mimeType: "text/plain", buffer: Buffer.from(materialName),
    });
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    const material = page.locator("article.mementos-material-card").filter({ hasText: materialName });
    await expect(material).toBeVisible();
    await material.getByRole("button", { name: "Menu", exact: true }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await material.getByRole("menuitem", { name: "Move to Trash" }).click();
    await expect(material).toHaveCount(0);
    await side.getByRole("link", { name: "Trash", exact: true }).click();
    await expect(page.getByText(materialName, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(materialName, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByText("Trash is empty.")).toBeVisible();
    await page.goto(`/files?projectId=${SEED.projectId}`);
    await expect(material).toBeVisible();
    token = await sessionToken(page);
    const restored = await restGet(request, token, `attachments?name=eq.${encodeURIComponent(materialName)}&select=id,trashed_at`);
    expect(await restored.json()).toEqual([{ id: expect.any(String), trashed_at: null }]);
    await material.getByRole("button", { name: "Menu", exact: true }).click();
    const download = page.waitForEvent("download");
    await material.getByRole("menuitem", { name: "Download" }).click();
    const stream = await (await download).createReadStream();
    const bytes = [];
    for await (const chunk of stream) bytes.push(chunk);
    expect(Buffer.concat(bytes).toString()).toBe(materialName);

    await side.getByRole("link", { name: "Configuration" }).click();
    const settings = page.locator("main, .main-content").last();
    await expect(settings.locator('input[name="name"]')).toBeDisabled();
    const theme = settings.locator(".ui-theme-selector.comfortable");
    await theme.locator("summary").click();
    await theme.getByRole("button", { name: "Dark", exact: true }).click();
    await page.locator(".top").getByRole("button", { name: "Монгол" }).click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "mn");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "midnight");
    await page.screenshot({ path: test.info().outputPath("configuration-dark-mn.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".top .menu-btn").click();
    await expect(side.locator('a[href="/calendar"]')).toHaveCount(0);
    await expect(page.locator("nav.bottom-navigation a[href='/calendar']")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("navigation-mobile-dark-mn.png") });
  } finally {
    await cleanupMfa(page);
  }
});

test("CEO creates and switches brands and updates configuration with persistent authorization", async ({ page, request }) => {
  await prepareWorkspace(page);
  await signInWithMfa(page, USERS.ceo);
  try {
    const brand = `Batch 4 Brand ${Date.now()}`;
    await sidebar(page).getByRole("button", { name: "Add brand" }).click();
    const form = page.getByRole("form", { name: "Add brand" });
    await form.getByRole("textbox", { name: "Brand name" }).fill(brand);
    await form.getByRole("button", { name: "Create brand" }).click();
    await expect(sidebar(page).locator(".brand-toggle")).toHaveText(brand);
    await page.reload();
    await expect(sidebar(page).locator(".brand-toggle")).toHaveText(brand);
    await sidebar(page).locator(".brand-toggle").click();
    await sidebar(page).getByRole("option", { name: SEED.brand }).click();
    await expect(sidebar(page).locator(".brand-toggle")).toHaveText(SEED.brand);
    await sidebar(page).getByRole("link", { name: "Configuration" }).click();
    const organization = page.locator("form").filter({ has: page.locator('input[name="name"]') });
    const phone = organization.locator('input[name="phone"]');
    await expect(phone).toBeEnabled();
    const original = await phone.inputValue();
    await phone.fill("555-0140");
    await organization.getByRole("button", { name: "Save" }).click();
    const token = await sessionToken(page);
    await expect.poll(async () => {
      const result = await restGet(request, token, "organizations?select=phone");
      return (await result.json())[0].phone;
    }).toBe("555-0140");
    await page.reload();
    await expect(phone).toHaveValue("555-0140");
    await phone.fill(original);
    await organization.getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => {
      const result = await restGet(request, token, "organizations?select=phone");
      return (await result.json())[0].phone;
    }).toBe(original);
    const denied = await callRpc(request, token, "rpc_admin_revoke_workspace_sessions", { p_user_id: "10000000-0000-4000-8000-000000000004" });
    expect(denied.status()).toBe(403);
  } finally {
    await cleanupMfa(page);
  }
});

const mailOrigin = new URL(process.env.E2E_MAIL_URL || "http://127.0.0.1:54324");
if (mailOrigin.protocol !== "http:" || mailOrigin.hostname !== "127.0.0.1") throw new Error("E2E mail must be isolated and loopback.");

async function mailLink(request: APIRequestContext, address: string, subject: RegExp) {
  let messageId = "";
  await expect.poll(async () => {
    const listing = await request.get(`${mailOrigin.origin}/api/v1/messages`);
    if (!listing.ok()) return false;
    const { messages } = await listing.json() as {
      messages: { ID: string; Subject: string; To: { Address: string }[] }[];
    };
    messageId = messages.find((item) => subject.test(item.Subject) && item.To.some((to) => to.Address === address))?.ID || "";
    return Boolean(messageId);
  }, { timeout: 15_000 }).toBe(true);
  const message = await (await request.get(`${mailOrigin.origin}/api/v1/message/${encodeURIComponent(messageId)}`)).json();
  const link = String(message.Text || "").match(/https?:\/\/[^\s)>]+\/auth\/v1\/verify\?[^\s)>]+/)?.[0];
  if (!link || new URL(link).origin !== "http://127.0.0.1:54321") throw new Error("Expected an isolated Auth email link.");
  return link;
}

async function confirmSignup(page: Page, request: APIRequestContext, email: string) {
  const response = await request.get(await mailLink(request, email, /confirm/i), { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  const redirect = new URL(response.headers().location);
  expect(redirect.protocol).toBe("http:");
  expect(redirect.hostname).toBe("127.0.0.1");
  await page.goto(`/login?mode=signup-mfa${redirect.hash}`);
}

async function submitStaffLogin(page: Page, email: string) {
  await page.locator("#gk-email").fill(email);
  await page.locator("#gk-password").fill(SEED_PASSWORD);
  await page.locator("#gk-submit").click();
}

function ageSyntheticSession(token: string, email: string) {
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { session_id: string };
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(claims.session_id)
      || !/^e2e-weekly-employee-\d+@example\.test$/.test(email)) {
    throw new Error("Only the synthetic weekly MFA test session can be aged.");
  }
  const sql = `update auth.mfa_amr_claims a set updated_at = now() - interval '8 days'
    from auth.sessions s join auth.users u on u.id = s.user_id
    where a.session_id = s.id and a.authentication_method = 'totp'
      and s.id = '${claims.session_id}' and u.email = '${email}'`;
  const psql = ["-X", "-v", "ON_ERROR_STOP=1", "-c", sql];
  const result = process.env.E2E_LOCAL_DB_CONTAINER === "supabase_db_mementos-baseline-win"
    ? execFileSync("docker", ["exec", process.env.E2E_LOCAL_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", ...psql])
    : execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", ...psql]);
  expect(result.toString().trim()).toBe("UPDATE 1");
}

for (const role of ["ceo", "manager", "employee"] as const) {
  test(`confirmed ${role} is approved before MFA and keeps trust only in the verified session`, async ({ browser, request }) => {
    test.setTimeout(100_000);
    const applicant = await browser.newPage();
    const admin = await browser.newPage();
    const device = await browser.newPage();
    const email = `e2e-weekly-${role}-${Date.now()}@example.test`;
    try {
      for (const page of [applicant, admin, device]) await prepareWorkspace(page);
      await applicant.goto("/register");
      await applicant.locator("#gk-first-name").fill("Weekly MFA");
      await applicant.locator("#gk-last-name").fill(role);
      await applicant.locator("#gk-reg-email").fill(email);
      await applicant.locator("#gk-reg-password").fill(SEED_PASSWORD);
      await applicant.locator("#gk-password-confirm").fill(SEED_PASSWORD);
      await applicant.locator("#gk-submit").click();
      await confirmSignup(applicant, request, email);
      await expect(applicant.getByText("Your registration is pending approval.")).toBeVisible();
      await expect(applicant.locator(".sa-mfa-modal")).toHaveCount(0);
      await expect(sidebar(applicant)).toHaveCount(0);

      await signInWithMfa(admin, USERS.superAdmin);
      await admin.goto("/admin/requests");
      const row = admin.getByRole("row").filter({ hasText: email });
      await row.getByRole("button", { name: "Approve" }).click();
      const decision = admin.getByRole("dialog", { name: "Approve" });
      await decision.getByRole("combobox", { name: "Role" }).selectOption(role);
      if (role === "manager") await decision.getByRole("checkbox", { name: SEED.brand, exact: true }).check();
      await decision.getByRole("button", { name: "Confirm" }).click();
      await expect(row).toHaveCount(0);

      await submitStaffLogin(applicant, email);
      const enrollment = applicant.locator(".sa-mfa-modal");
      await expect(enrollment).toBeVisible();
      const beforeMfa = await callRpc(request, await sessionToken(applicant), "rpc_me");
      expect(beforeMfa.status()).toBe(403);
      expect(await beforeMfa.json()).toMatchObject({ message: "mfa_required" });
      const secret = (await enrollment.locator(".sa-mfa-secret").textContent())!.trim();
      await enrollment.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
      await enrollment.getByRole("button", { name: "Confirm" }).click();
      await expect(sidebar(applicant)).toBeVisible();
      const token = await sessionToken(applicant);
      const account = await callRpc(request, token, "rpc_me");
      expect(await account.json()).toMatchObject({ role });
      const trusted = await (await callRpc(request, token, "rpc_workspace_mfa_status")).json();
      expect(trusted).toMatchObject({ active: true, verified: true });
      expect(Date.parse(trusted.expires_at) - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
      await applicant.reload();
      await expect(sidebar(applicant)).toBeVisible();
      await expect(enrollment).toHaveCount(0);

      if (role === "employee") {
        ageSyntheticSession(token, email);
        const expired = await callRpc(request, await sessionToken(applicant), "rpc_me");
        expect(expired.status()).toBe(403);
        expect(await expired.json()).toMatchObject({ message: "mfa_required" });
        await applicant.reload();
        await expect(enrollment).toBeVisible();
        await expect(sidebar(applicant)).toHaveCount(0);
        await expect(enrollment.locator(".sa-mfa-secret")).toHaveCount(0);
        await enrollment.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
        await enrollment.getByRole("button", { name: "Confirm" }).click();
        await expect(sidebar(applicant)).toBeVisible();
      }

      await device.goto("/login");
      await submitStaffLogin(device, email);
      const challenge = device.locator(".sa-mfa-modal");
      await expect(challenge).toBeVisible();
      await expect(challenge.locator(".sa-mfa-secret")).toHaveCount(0);
      const denied = await restGet(request, await sessionToken(device), "projects?select=id");
      expect(denied.status()).toBe(403);
      await challenge.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
      await challenge.getByRole("button", { name: "Confirm" }).click();
      await expect(sidebar(device)).toBeVisible();
    } finally {
      await cleanupMfa(admin);
      await Promise.all([applicant.close(), admin.close(), device.close()]);
    }
  });
}

test("Super Admin approves a confirmed account, edits staff and permissions, and recovery keeps MFA", async ({ browser, request }) => {
  test.setTimeout(135_000);
  const admin = await browser.newPage();
  const employee = await browser.newPage();
  const email = `e2e-closure-${Date.now()}@example.test`;
  const rotated = "LocalClosure92!First";
  const recovered = "LocalClosure93!Second";
  await prepareWorkspace(admin);
  await prepareWorkspace(employee);
  try {
    await employee.goto("/register");
    await employee.locator("#gk-first-name").fill("Batch Four");
    await employee.locator("#gk-last-name").fill("Applicant");
    await employee.locator("#gk-reg-email").fill(email);
    await employee.locator("#gk-reg-password").fill(SEED_PASSWORD);
    await employee.locator("#gk-password-confirm").fill(SEED_PASSWORD);
    await employee.locator("#gk-submit").click();
    await confirmSignup(employee, request, email);
    await expect(employee.getByText("Your registration is pending approval.")).toBeVisible();
    await expect(employee.locator("aside.side")).toHaveCount(0);
    await expect(employee.locator(".sa-mfa-modal")).toHaveCount(0);

    await signInWithMfa(admin, USERS.superAdmin);
    await admin.goto("/admin/requests");
    const requestRow = admin.getByRole("row").filter({ hasText: email });
    await expect(requestRow).toBeVisible();
    await requestRow.getByRole("button", { name: "Approve" }).click();
    await admin.getByRole("dialog", { name: "Approve" }).getByRole("button", { name: "Confirm" }).click();
    await expect(requestRow).toHaveCount(0);

    await submitStaffLogin(employee, email);
    const enroll = employee.locator(".sa-mfa-modal");
    await expect(enroll).toBeVisible();
    await expect(sidebar(employee)).toHaveCount(0);
    const secret = (await enroll.locator(".sa-mfa-secret").textContent())!.trim();
    await enroll.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
    await enroll.getByRole("button", { name: "Confirm" }).click();
    await expect(sidebar(employee)).toBeVisible();

    await admin.goto("/admin/settings/access");
    const permission = admin.getByRole("checkbox", { name: "employee calendar.update" });
    await expect(permission).toBeVisible();
    const wasAllowed = await permission.isChecked();
    await permission.setChecked(!wasAllowed);
    await admin.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.locator(".toast")).toHaveText("Saved");
    await admin.reload();
    await expect(permission).toBeChecked({ checked: !wasAllowed });
    await permission.setChecked(wasAllowed);
    await admin.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.locator(".toast")).toHaveText("Saved");

    await admin.goto("/admin/users");
    const staff = admin.getByRole("row").filter({ hasText: email });
    await expect(admin.getByRole("row").filter({ hasText: USERS.superAdmin }).getByRole("button", { name: "menu" })).toHaveCount(0);
    await staff.getByRole("button", { name: "menu" }).click();
    await staff.getByRole("button", { name: "Change role" }).click();
    const drawer = admin.locator(".sa-drawer");
    await drawer.locator('select[name="role"]').selectOption("manager");
    await drawer.getByRole("checkbox", { name: SEED.brand, exact: true }).check();
    await drawer.getByRole("button", { name: "Confirm" }).click();
    await expect(staff).toContainText("manager");
    await admin.reload();
    await staff.getByRole("button", { name: "menu" }).click();
    await staff.getByRole("button", { name: "Change role" }).click();
    await expect(drawer.getByRole("checkbox", { name: SEED.brand, exact: true })).toBeChecked();
    await drawer.locator('select[name="role"]').selectOption("employee");
    await drawer.getByRole("button", { name: "Confirm" }).click();
    await expect(staff).toContainText("employee");
    await staff.getByRole("button", { name: "menu" }).click();
    await staff.getByRole("button", { name: "Suspend" }).click();
    await expect(staff.getByTitle("suspended", { exact: true })).toBeVisible();
    await staff.getByRole("button", { name: "menu" }).click();
    await staff.getByRole("button", { name: "Restore" }).click();
    await expect(staff.getByTitle("active", { exact: true })).toBeVisible();

    await employee.goto("/settings");
    await expect(employee.getByRole("heading", { name: "Configuration" })).toBeVisible();
    const passwordForm = employee.locator("form").filter({ has: employee.locator('input[name="current_password"]') });
    await passwordForm.locator('input[name="current_password"]').fill(SEED_PASSWORD);
    await passwordForm.locator('input[name="password"]').fill(rotated);
    await passwordForm.locator('input[name="password_confirm"]').fill(rotated);
    await passwordForm.getByRole("button", { name: "Update" }).click();
    await expect(employee.getByText("Password updated.")).toBeVisible();
    const token = await sessionToken(employee);
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { aal: string; sub: string };
    expect(claims.aal).toBe("aal2");
    await expect(sidebar(employee).getByRole("link", { name: "Finance" })).toHaveCount(0);
    await sidebar(employee).getByRole("button", { name: "Log out" }).click();
    await expect(employee).toHaveURL(/\/login/);
    await employee.goto("/settings");
    await expect(employee).toHaveURL(/\/login/);

    await staff.getByRole("button", { name: "menu" }).click();
    const resetResponse = admin.waitForResponse((response) =>
      response.url().endsWith("/functions/v1/admin-user-ops") && response.request().method() === "POST");
    await staff.getByRole("button", { name: "Reset password" }).click();
    expect((await resetResponse).status()).toBe(200);
    await employee.goto(await mailLink(request, email, /reset|recovery/i));
    await employee.locator("#gk-new-password").fill(recovered);
    await employee.locator("#gk-new-password-confirm").fill(recovered);
    await employee.locator('form.ld-form button[type="submit"]').click();
    const challenge = employee.locator(".sa-mfa-modal");
    await expect(challenge).toBeVisible();
    await challenge.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
    await challenge.getByRole("button", { name: "Confirm" }).click();
    await expect(sidebar(employee)).toBeVisible();
    const refreshToken = await employee.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.startsWith("sb-") && name.endsWith("-auth-token"));
      return key ? (JSON.parse(localStorage.getItem(key) || "{}") as { refresh_token?: string }).refresh_token : undefined;
    });
    expect(refreshToken).toBeTruthy();
    await staff.getByRole("button", { name: "menu" }).click();
    await staff.getByRole("button", { name: "Revoke sessions" }).click();
    await expect(admin.locator(".toast")).toHaveText("Saved");
    const revoked = await request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      headers: { apikey: SUPABASE_ANON_KEY }, data: { refresh_token: refreshToken },
    });
    expect(revoked.ok()).toBe(false);

    const adminRail = admin.locator("aside.sa-rail .sa-nav");
    for (const route of ["overview", "requests", "users", "database", "activity", "settings", "files"]) {
      const link = adminRail.locator(`a[href="/admin/${route}"]`);
      await link.click();
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(admin.locator("main h1")).toBeVisible();
    }
    await expect(admin.locator("main .sa-table")).toBeVisible();
    await expect(admin.locator("main").getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
    await admin.locator("main").getByRole("link", { name: "Trash", exact: true }).click();
    await expect(admin.getByRole("heading", { name: "Trash" })).toBeVisible();

    await admin.goto("/settings/audit");
    await expect(admin.getByRole("heading", { name: "Audit History" })).toBeVisible();
    await expect(admin.getByText("password_reset_sent", { exact: true }).first()).toBeVisible();
    await expect(admin.getByText("sessions_revoked", { exact: true }).first()).toBeVisible();
    const audit = await restGet(request, await sessionToken(admin),
      `audit_logs?entity_id=eq.${claims.sub}&action=in.(password_reset_sent,sessions_revoked)&select=action&order=action`);
    expect(await audit.json()).toEqual([{ action: "password_reset_sent" }, { action: "sessions_revoked" }]);
  } finally {
    await cleanupMfa(admin);
    await admin.close();
    await employee.close();
  }
});
