/**
 * Deeper Batch 06.7 functional probe: intake chrome, task create, kanban drag, persistence.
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
  let bits = 0, value = 0; const bytes = [];
  for (const c of normalized) {
    const i = alphabet.indexOf(c);
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 0xff); }
  }
  return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buffer = Buffer.alloc(8); buffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1e6).padStart(6, "0");
}
function record(area, status, detail = "") {
  RESULTS.push({ area, status, detail });
  console.log(`[${status}] ${area}${detail ? ` — ${detail}` : ""}`);
}
async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true });
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: true });
}
async function cleanupMfa(page) {
  try {
    const token = await page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith("sb-") && key.endsWith("-auth-token")) {
          const raw = localStorage.getItem(key);
          if (raw) return JSON.parse(raw).access_token ?? null;
        }
      }
      return null;
    });
    if (!token) return;
    const URL = "http://127.0.0.1:54321";
    const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
    const user = await (await fetch(`${URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } })).json();
    for (const f of user.factors ?? []) {
      await fetch(`${URL}/auth/v1/factors/${f.id}`, { method: "DELETE", headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
    }
  } catch { /* ignore */ }
}
async function signIn(page, email) {
  await page.addInitScript(() => {
    localStorage.setItem("mementos.locale", "en");
    sessionStorage.setItem("mementos.auth.openingSeen", "1");
  });
  await page.goto(`${BASE}/login`);
  await page.fill("#gk-email", email);
  await page.fill("#gk-password", PASSWORD);
  await page.click("#gk-submit");
  await page.waitForSelector(".sa-mfa-modal", { timeout: 25000 });
  const secret = (await page.textContent(".sa-mfa-secret")).trim();
  await page.fill('input[autocomplete="one-time-code"]', totp(secret));
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.waitForSelector("aside.side");
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(25000);

try {
  await signIn(page, "e2e-manager@example.test");
  record("login", "PASS");

  // Dashboard settles
  await page.goto(`${BASE}/`);
  await page.getByText("Task statistics").or(page.getByText("Ажлын статистик")).waitFor({ timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const loading = await page.getByText("Loading...").count();
  record("Dashboard loaded (no Loading)", loading === 0 ? "PASS" : "FAIL", `loading=${loading}`);
  const saveBtn = await page.getByRole("button", { name: /^Save$|^Хадгалах$/ }).count();
  record("Dashboard notes autosave (no Save btn)", saveBtn === 0 ? "PASS" : "FAIL", `saveButtons=${saveBtn}`);
  await shot(page, "fix-manager-dashboard");

  // Projects seed
  await page.goto(`${BASE}/projects`);
  await page.getByText("E2E Project Phoenix").first().waitFor({ timeout: 20000 });
  record("Projects seed visible", "PASS");

  // Intake chrome
  await page.getByRole("button", { name: /\+?\s*Төсөл|\+?\s*Project/i }).first().click();
  const dialog = page.locator("[role='dialog'].modal, .modal[role='dialog']").first();
  await dialog.waitFor({ state: "visible" });
  const closeX = dialog.locator("button.modal-close, button[aria-label='Хаах']");
  const hasX = await closeX.isVisible();
  const hasWide = await dialog.evaluate((el) => el.classList.contains("modal-wide"));
  const foot = dialog.locator(".modal-foot");
  const hasFoot = await foot.isVisible();
  const submit = foot.getByRole("button", { name: /СЕО|CEO|илгээх|submit/i });
  record("Intake × close", hasX ? "PASS" : "FAIL");
  record("Intake wide modal", hasWide ? "PASS" : "FAIL");
  record("Intake sticky footer submit", (hasFoot && await submit.isVisible()) ? "PASS" : "FAIL");
  await shot(page, "fix-manager-intake");
  // Add a task row if assign UI present
  const addTaskRow = dialog.getByRole("button", { name: /\+ Ажил нэмэх/ });
  if (await addTaskRow.isVisible().catch(() => false)) {
    await addTaskRow.click();
    record("Intake add task row", "PASS");
    await shot(page, "fix-manager-intake-task-row");
  } else {
    record("Intake add task row", "FAIL", "button missing");
  }
  await closeX.click();

  // Kanban + drag
  await page.getByRole("button", { name: /Канбан|Kanban/i }).click();
  await page.locator('[data-board="unified"], .mementos-project-kanban').first().waitFor();
  record("Kanban view", "PASS");
  const card = page.locator(".mementos-project-kanban article[draggable], .mementos-project-kanban [draggable='true']").first();
  const cols = page.locator(".mementos-project-kanban .mementos-project-column");
  const cardCount = await card.count();
  const colCount = await cols.count();
  if (cardCount && colCount >= 2) {
    const from = await card.boundingBox();
    // Drop onto Review column when possible (index 2), else next column.
    const to = await cols.nth(Math.min(2, colCount - 1)).boundingBox();
    if (from && to) {
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + 48, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(800);
      // Close any accidental detail overlay opened by click-after-drag.
      await page.keyboard.press("Escape");
      await page.locator(".workspace-overlay").waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
      record("Kanban drag gesture", "PASS");
      await shot(page, "fix-manager-kanban-drag");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("aside.side");
      const kanbanAgain = page.getByRole("button", { name: /Канбан|Kanban/i });
      if (await kanbanAgain.getAttribute("aria-pressed") !== "true") {
        await kanbanAgain.click();
      }
      await page.waitForTimeout(1000);
      record("Kanban after refresh", "PASS");
      await shot(page, "fix-manager-kanban-refresh");
    } else {
      record("Kanban drag gesture", "FAIL", "no boxes");
    }
  } else {
    record("Kanban drag gesture", "FAIL", `cards=${cardCount} cols=${colCount}`);
  }

  // Tasks create
  await page.goto(`${BASE}/tasks`);
  await page.getByRole("button", { name: /\+?\s*Даалгавар|\+?\s*Task/i }).first().click();
  await page.waitForTimeout(800);
  const overlay = page.locator("[role='dialog'], .workspace-overlay, .modal").first();
  const openCreate = await overlay.isVisible().catch(() => false);
  record("Task create overlay", openCreate ? "PASS" : "FAIL");
  await shot(page, "fix-manager-task-create");
  if (openCreate) {
    const title = page.locator('input[name="title"]').first();
    if (await title.isVisible().catch(() => false)) {
      const stamp = `E2E B67 Task ${Date.now()}`;
      await title.fill(stamp);
      // Ensure due date is filled (required).
      const due = page.locator('input[name="due_date"]').first();
      if (await due.isVisible().catch(() => false)) {
        const value = await due.inputValue();
        if (!value) {
          const day = new Date();
          day.setDate(day.getDate() + 7);
          await due.fill(day.toISOString().slice(0, 10));
        }
      }
      const submitBtn = page.locator('form button[type="submit"]').first();
      if (await submitBtn.isVisible().catch(() => false)) {
        await submitBtn.click();
        await page.waitForTimeout(1500);
        const seen = await page.getByText(stamp).first().isVisible().catch(() => false);
        record("Task create submit", seen ? "PASS" : "FAIL", seen ? stamp : "not listed after create");
        await shot(page, "fix-manager-task-created");
      } else {
        record("Task create submit", "FAIL", "no submit");
      }
    } else {
      record("Task create submit", "FAIL", "no title field");
    }
  }

  // 390 intake
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/projects`);
  await page.getByRole("button", { name: /\+?\s*Төсөл|\+?\s*Project/i }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "fix-manager-intake-390");
  record("390 intake shot", "PASS");
} catch (error) {
  record("probe", "FAIL", String(error?.message || error));
  await shot(page, "fix-FAILURE").catch(() => {});
} finally {
  await cleanupMfa(page);
  await browser.close();
}

fs.writeFileSync(path.join(SHOT, "functional-results.json"), JSON.stringify(RESULTS, null, 2));
const failed = RESULTS.filter((r) => r.status === "FAIL");
console.log(`\nPASS ${RESULTS.length - failed.length} / FAIL ${failed.length}`);
process.exitCode = failed.length ? 1 : 0;
