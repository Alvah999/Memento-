import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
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
    const materialStem = `Batch 4 material ${Date.now()}`;
    const materialName = `${materialStem}.txt`;
    await page.locator('input[type="file"]').setInputFiles({
      name: materialName, mimeType: "text/plain", buffer: Buffer.from(materialStem),
    });
    const material = page.locator("article.mi-file").filter({ hasText: materialName });
    await expect(material).toBeVisible({ timeout: 20_000 });
    await material.getByRole("button", { name: "More actions", exact: true }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("menuitem", { name: "Move to Trash" }).click();
    await expect(material).toHaveCount(0);
    await side.getByRole("link", { name: "Trash", exact: true }).click();
    await expect(page.getByText(materialName, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(materialName, { exact: true })).toBeVisible();
    await page.locator("li, article, div").filter({ hasText: materialName }).first().getByRole("button", { name: "Restore", exact: true }).click();
    await expect(page.getByText(materialName, { exact: true })).toHaveCount(0);
    await page.goto(`/files?projectId=${SEED.projectId}`);
    await expect(material).toBeVisible();
    token = await sessionToken(page);
    const restored = await restGet(request, token, `attachments?name=eq.${encodeURIComponent(materialName)}&select=id,trashed_at`);
    expect(await restored.json()).toEqual([{ id: expect.any(String), trashed_at: null }]);
    await material.getByRole("button", { name: "More actions", exact: true }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Download" }).click();
    const stream = await (await download).createReadStream();
    const bytes = [];
    for await (const chunk of stream) bytes.push(chunk);
    expect(Buffer.concat(bytes).toString()).toBe(materialStem);
    await page.getByRole("dialog").getByRole("button", { name: /^(Хаах|Close|×)$/ }).click();
    await expect(page.locator(".modal-back")).toHaveCount(0);

    await side.getByRole("link", { name: "Configuration" }).click();
    const settings = page.locator("main, .main-content").last();
    await expect(settings.locator('input[name="name"]')).toBeDisabled();
    const theme = settings.locator("article").getByRole("button", { name: "Theme: Light", exact: true });
    await theme.click();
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
  // Keep the Auth session on the local Vite origin (config site_url is production).
  const url = new URL(link);
  url.searchParams.set("redirect_to", "http://127.0.0.1:5173/login");
  return url.href;
}

test("Super Admin approves a confirmed account, edits staff and permissions, and recovery keeps MFA", async ({ browser, request }) => {
  test.setTimeout(180_000);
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
    await employee.goto(await mailLink(request, email, /confirm/i));
    await expect(employee.locator("aside.side")).toHaveCount(0);

    await signInWithMfa(admin, USERS.superAdmin);
    await admin.goto("/admin/requests");
    const requestRow = admin.getByRole("row").filter({ hasText: email });
    await expect(requestRow).toBeVisible();
    await expect(requestRow.getByRole("button", { name: "Approve" })).toBeEnabled();
    await requestRow.getByRole("button", { name: "Approve" }).click();
    await admin.getByRole("dialog", { name: "Approve" }).getByRole("button", { name: "Confirm" }).click();
    await expect(requestRow).toHaveCount(0);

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

    // Retained email-confirm session after approve: must enroll before /settings content or shell.
    // Do not clear storage — exercise the real guard with the existing Auth session.
    const retainedToken = await employee.evaluate(async () => {
      const key = Object.keys(localStorage).find((name) => name.startsWith("sb-") && name.endsWith("-auth-token"));
      if (!key) return "";
      const raw = JSON.parse(localStorage.getItem(key) || "{}") as { access_token?: string };
      return raw.access_token || "";
    });
    expect(retainedToken.length).toBeGreaterThan(20);
    const retainedMe = await request.post(`${SUPABASE_URL}/rest/v1/rpc/rpc_me`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${retainedToken}` },
      data: {},
    });
    expect(retainedMe.ok()).toBeTruthy();
    expect(await retainedMe.json()).toMatchObject({ mfa_workspace_ready: false, role: "employee" });
    const retainedOrgs = await request.get(`${SUPABASE_URL}/rest/v1/organizations?select=id`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${retainedToken}` },
    });
    expect(retainedOrgs.ok()).toBeTruthy();
    expect(await retainedOrgs.json()).toEqual([]);

    // Retained session must not expose settings content (API gate already proved above).
    // SPA may show MFA enroll or send the tab to /login if identity is still cold — never Configuration.
    await employee.goto("/settings");
    await expect(employee.getByRole("heading", { name: "Configuration" })).toHaveCount(0);
    await expect(sidebar(employee)).toHaveCount(0);
    const retainedEnroll = employee.locator(".sa-mfa-modal");
    if (await retainedEnroll.isVisible().catch(() => false)) {
      await expect(retainedEnroll.locator(".sa-mfa-secret")).toBeVisible();
      await retainedEnroll.getByRole("button", { name: "Cancel" }).click();
    }
    await employee.goto("/login");
    await expect(employee).toHaveURL(/\/login/);

    // Fresh login path: password + enroll MFA, then workspace.
    await employee.locator("#gk-email").fill(email);
    await employee.locator("#gk-password").fill(SEED_PASSWORD);
    await employee.locator("#gk-submit").click();
    const firstLogin = employee.locator(".sa-mfa-modal");
    await expect(firstLogin).toBeVisible({ timeout: 30_000 });
    await expect(firstLogin.locator(".sa-mfa-secret")).toBeVisible();
    const secret = (await firstLogin.locator(".sa-mfa-secret").textContent())!.trim();
    await firstLogin.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
    await firstLogin.getByRole("button", { name: "Confirm" }).click();
    await expect(sidebar(employee)).toBeVisible();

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
    await expect(employee.locator("#gk-new-password")).toBeVisible({ timeout: 20_000 });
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
