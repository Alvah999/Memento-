/**
 * Standalone Batch 06.7 UI probe (no Playwright test runner / webServer).
 * Requires Vite on http://127.0.0.1:5173 and seeded e2e users.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const BASE = "http://127.0.0.1:5173";
const PASSWORD = "MementoE2E_local_2026!";
const SHOT = path.resolve("docs/batch67-shots");
const RESULTS = [];

function base32Decode(input) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const normalized = input.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const character of normalized) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error(`Invalid base32: ${character}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function totp(secret, now = Date.now()) {
  const counter = Math.floor(now / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}

async function prepare(page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("mementos.locale", "en");
    window.sessionStorage.setItem("mementos.auth.openingSeen", "1");
  });
}

async function signIn(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.locator("#gk-email").fill(email);
  await page.locator("#gk-password").fill(PASSWORD);
  await page.locator("#gk-submit").click();
  const dialog = page.locator(".sa-mfa-modal");
  await dialog.waitFor({ state: "visible", timeout: 25_000 });
  const secret = (await dialog.locator(".sa-mfa-secret").textContent())?.trim();
  if (!secret) throw new Error(`No MFA secret for ${email} — reseed tests/e2e/seed.sql`);
  await dialog.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 25_000 });
  await page.locator("aside.side").waitFor({ state: "visible", timeout: 25_000 });
}

async function cleanupMfa(page) {
  try {
    const token = await page.evaluate(() => {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key?.startsWith("sb-") && key.endsWith("-auth-token")) {
          const raw = window.localStorage.getItem(key);
          if (raw) return JSON.parse(raw).access_token ?? null;
        }
      }
      return null;
    });
    if (!token) return;
    const SUPABASE_URL = "http://127.0.0.1:54321";
    const ANON =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: ANON, Authorization: `Bearer ${token}` },
    });
    if (!userRes.ok) return;
    const user = await userRes.json();
    for (const factor of user.factors ?? []) {
      await fetch(`${SUPABASE_URL}/auth/v1/factors/${factor.id}`, {
        method: "DELETE",
        headers: { apikey: ANON, Authorization: `Bearer ${token}` },
      });
    }
  } catch {
    /* best effort */
  }
}

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true });
  const file = path.join(SHOT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

function record(role, area, status, detail = "") {
  RESULTS.push({ role, area, status, detail });
  console.log(`[${status}] ${role} · ${area}${detail ? ` — ${detail}` : ""}`);
}

async function probeRole(browser, role, email, desktopOnlyExtras) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await prepare(page);
    await signIn(page, email);
    record(role, "login+MFA", "PASS");

    // Dashboard
    await page.goto(`${BASE}/`);
    await page.locator("h1").first().waitFor({ state: "visible" });
    await shot(page, `${role}-dashboard-desktop`);
    const dashBroken = pageErrors.some((e) => /Cannot read|is not defined|ChunkLoad/i.test(e));
    record(role, "Dashboard render", dashBroken ? "FAIL" : "PASS", pageErrors.slice(0, 2).join("; "));

    // Projects
    await page.goto(`${BASE}/projects`);
    await page.locator("h1").first().waitFor({ state: "visible" });
    const hasSeed = await page.getByText("E2E Project Phoenix").first().isVisible().catch(() => false);
    record(role, "Projects list seed", hasSeed ? "PASS" : "FAIL", hasSeed ? "" : "seed project missing");
    await shot(page, `${role}-projects-desktop`);

    // Kanban tab
    const kanban = page.locator('button:has-text("Канбан"), button:has-text("Kanban"), button[title*="Канбан"]').first();
    if (await kanban.isVisible().catch(() => false)) {
      await kanban.click();
      await page.waitForTimeout(600);
      const board = page.locator('[data-board="unified"], .mementos-project-kanban').first();
      const boardOk = await board.isVisible().catch(() => false);
      record(role, "Projects Kanban", boardOk ? "PASS" : "FAIL");
      await shot(page, `${role}-projects-kanban-desktop`);
    } else {
      record(role, "Projects Kanban", "FAIL", "Kanban control not found");
    }

    // Intake / add project
    const add = page.getByRole("button", { name: /project|төсөл|нэмэх|add/i }).first();
    if (await add.isVisible().catch(() => false)) {
      await add.click();
      await page.waitForTimeout(500);
      const dialog = page.locator("[role='dialog'], .modal, .mementos-intake").first();
      const open = await dialog.isVisible().catch(() => false);
      record(role, "Project create/intake open", open ? "PASS" : "FAIL");
      if (open) await shot(page, `${role}-project-intake-desktop`);
      await page.keyboard.press("Escape");
    } else {
      record(role, "Project create/intake open", role === "employee" ? "PASS" : "FAIL", "no add button");
    }

    // Tasks
    await page.goto(`${BASE}/tasks`);
    await page.locator("h1").first().waitFor({ state: "visible" });
    await shot(page, `${role}-tasks-desktop`);
    record(role, "Tasks page", "PASS");

    if (desktopOnlyExtras) await desktopOnlyExtras(page, role);

    // 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/`);
    await page.locator("h1").first().waitFor({ state: "visible" });
    await shot(page, `${role}-dashboard-390`);
    await page.goto(`${BASE}/projects`);
    await page.locator("h1").first().waitFor({ state: "visible" });
    await shot(page, `${role}-projects-390`);
    await page.goto(`${BASE}/tasks`);
    await page.locator("h1").first().waitFor({ state: "visible" });
    await shot(page, `${role}-tasks-390`);
    record(role, "390px screenshots", "PASS");
  } catch (error) {
    record(role, "probe", "FAIL", String(error?.message || error));
    try {
      await shot(page, `${role}-FAILURE`);
    } catch {
      /* ignore */
    }
  } finally {
    await cleanupMfa(page);
    await context.close();
  }
}

async function managerExtras(page, role) {
  // Open seed project if listed
  const seed = page.getByText("E2E Project Phoenix").first();
  if (await seed.isVisible().catch(() => false)) {
    await seed.click();
    await page.waitForTimeout(700);
    await shot(page, `${role}-project-detail-desktop`);
    record(role, "Project detail open", "PASS");
  }

  // Task create overlay
  await page.goto(`${BASE}/tasks`);
  const addTask = page.getByRole("button", { name: /даалгавар|task|нэмэх|add/i }).first();
  if (await addTask.isVisible().catch(() => false)) {
    await addTask.click();
    await page.waitForTimeout(500);
    await shot(page, `${role}-task-create-desktop`);
    const overlay = page.locator("[role='dialog'], .modal, .overlay, .mementos-task-create").first();
    record(role, "Task create UI", (await overlay.isVisible().catch(() => false)) ? "PASS" : "FAIL");
    await page.keyboard.press("Escape");
  } else {
    record(role, "Task create UI", "FAIL", "add task control missing");
  }
}

const browser = await chromium.launch({ headless: true });
try {
  await probeRole(browser, "manager", "e2e-manager@example.test", managerExtras);
  // Reseed MFA between roles — seed clears factors; cleanup may leave AAL2 without enroll secret.
  // cleanupMfa deletes factors so next login re-enrolls.
  await probeRole(browser, "ceo", "e2e-ceo@example.test", null);
  await probeRole(browser, "employee", "e2e-employee@example.test", null);
  await probeRole(browser, "super_admin", "e2e-super@example.test", null);
} finally {
  await browser.close();
}

fs.mkdirSync(SHOT, { recursive: true });
fs.writeFileSync(path.join(SHOT, "results.json"), JSON.stringify(RESULTS, null, 2));
const failed = RESULTS.filter((r) => r.status === "FAIL");
console.log("\n=== SUMMARY ===");
console.log(`PASS ${RESULTS.filter((r) => r.status === "PASS").length} / FAIL ${failed.length}`);
if (failed.length) {
  for (const row of failed) console.log(`FAIL ${row.role} ${row.area}: ${row.detail}`);
  process.exitCode = 1;
}
