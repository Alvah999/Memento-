import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { callRpc, cleanupMfa, SEED, SEED_PASSWORD, sessionToken, signInWithMfa, totp, USERS } from "./helpers";
import { SUPABASE_URL } from "./env";

const mail = new URL(process.env.E2E_MAIL_URL || "http://127.0.0.1:54324");
if (mail.protocol !== "http:" || mail.hostname !== "127.0.0.1") throw new Error("Expected isolated local mail.");

for (const role of ["ceo", "manager", "employee"] as const) {
  test(`confirmed ${role} resumes MFA and first signs in after approval`, async ({ browser, request }) => {
    test.setTimeout(90_000);
    const applicant = await browser.newPage();
    const admin = await browser.newPage();
    const email = `signup-${role}-${randomUUID().slice(0, 8)}@example.test`;
    try {
      for (const page of [applicant, admin]) {
        await page.addInitScript(() => {
          localStorage.setItem("mementos.locale", "en");
          sessionStorage.setItem("mementos.auth.openingSeen", "1");
        });
      }
      await applicant.goto("/register");
      await applicant.locator("#gk-first-name").fill("Registration");
      await applicant.locator("#gk-last-name").fill(role);
      await applicant.locator("#gk-reg-email").fill(email);
      await applicant.locator("#gk-reg-password").fill(SEED_PASSWORD);
      await applicant.locator("#gk-password-confirm").fill(SEED_PASSWORD);
      await applicant.locator("#gk-submit").click();

      let mailId = "";
      await expect.poll(async () => {
        const response = await request.get(new URL(`/api/v1/search?query=to:${encodeURIComponent(email)}`, mail).href);
        if (!response.ok()) return false;
        const { messages } = await response.json() as { messages: { ID: string; Subject: string }[] };
        mailId = messages.find((item) => /confirm/i.test(item.Subject))?.ID || "";
        return Boolean(mailId);
      }).toBe(true);
      const received = await (await request.get(new URL(`/api/v1/message/${mailId}`, mail).href)).json();
      const confirmation = new URL(String(received.Text).match(/https?:\/\/[^\s)>]+\/auth\/v1\/verify\?[^\s)>]+/)?.[0] || "");
      expect(confirmation.origin).toBe(SUPABASE_URL);

      await signInWithMfa(admin, USERS.superAdmin);
      const adminToken = await sessionToken(admin);
      const board = await (await callRpc(request, adminToken, "rpc_admin_control_board_with_enrollment")).json();
      const registration = board.pending_registrations.find((row: { email: string }) => row.email === email);
      expect(registration).toMatchObject({ enrollment: "email_pending", approval_ready: false });

      const confirmed = await request.get(confirmation.href, { maxRedirects: 0 });
      expect(confirmed.status()).toBe(303);
      const landing = new URL(confirmed.headers().location);
      expect(landing.protocol).toBe("http:");
      expect(landing.hostname).toBe("127.0.0.1");
      expect(new URLSearchParams(landing.hash.slice(1)).has("access_token")).toBe(true);

      const blocked = await callRpc(request, adminToken, "rpc_registration_decide", {
        p_request_id: registration.id, p_action: "approve", p_role: role,
      });
      expect(blocked.status()).toBe(400);
      expect(await blocked.json()).toMatchObject({ message: "signup_authenticator_required" });

      // An ordinary login landing may lack the optional signup query parameter.
      await applicant.goto(`/login${landing.hash}`);
      const enrollment = applicant.locator(".sa-mfa-modal");
      await expect(enrollment).toBeVisible();
      const pendingToken = await sessionToken(applicant);
      expect((await callRpc(request, pendingToken, "rpc_me")).status()).toBe(403);
      expect((await callRpc(request, pendingToken, "rpc_admin_control_board_with_enrollment")).status()).toBe(403);
      await expect(applicant.locator("aside.side")).toHaveCount(0);

      await admin.goto("/admin/requests");
      const row = admin.getByRole("row").filter({ hasText: email });
      await expect(row).toContainText("Authenticator setup required");
      await expect(row.getByRole("button", { name: "Approve" })).toBeDisabled();

      // Refresh while still pending and use the currently displayed authenticator.
      await applicant.reload();
      await expect(enrollment).toBeVisible();
      await enrollment.getByRole("button", { name: "Cancel", exact: true }).click();
      await applicant.locator("#gk-email").fill(email);
      await applicant.locator("#gk-password").fill(SEED_PASSWORD);
      await applicant.locator("#gk-submit").click();
      await expect(enrollment).toBeVisible();
      const secret = (await enrollment.locator(".sa-mfa-secret").textContent())!.trim();
      await enrollment.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
      await enrollment.getByRole("button", { name: "Confirm" }).click();
      await expect(applicant.getByText("Your registration is pending approval.")).toBeVisible();
      await expect(applicant.locator("aside.side")).toHaveCount(0);

      await admin.reload();
      await expect(row).toContainText("Authenticator verified");
      await row.getByRole("button", { name: "Approve" }).click();
      const decision = admin.getByRole("dialog", { name: "Approve" });
      await decision.getByRole("combobox", { name: "Role" }).selectOption(role);
      if (role === "manager") await decision.getByRole("checkbox", { name: SEED.brand, exact: true }).check();
      await decision.getByRole("button", { name: "Confirm" }).click();
      await expect(row).toHaveCount(0);

      await applicant.goto("/login");
      await applicant.locator("#gk-email").fill(email);
      await applicant.locator("#gk-password").fill(SEED_PASSWORD);
      await applicant.locator("#gk-submit").click();
      const challenge = applicant.locator(".sa-mfa-modal");
      await expect(challenge).toBeVisible();
      await expect(challenge.locator(".sa-mfa-secret")).toHaveCount(0);
      await challenge.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
      await challenge.getByRole("button", { name: "Confirm" }).click();
      await expect(applicant.locator("aside.side")).toBeVisible();
      const account = await callRpc(request, await sessionToken(applicant), "rpc_me");
      expect(account.ok()).toBe(true);
      expect(await account.json()).toMatchObject({ role });
    } finally {
      await cleanupMfa(admin);
      await applicant.close();
      await admin.close();
    }
  });
}
