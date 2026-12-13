import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const BASE = "http://127.0.0.1:5173";
const PASS = "MementoE2E_local_2026!";
const SHOT = path.resolve("docs/batch67-shots");
const out = [];
function log(s, d = "") { out.push({ s, d }); console.log(`[${s}] ${d}`); }
function b32(input) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0; const bytes = [];
  for (const c of input.toUpperCase().replace(/[\s=]/g, "")) {
    value = (value << 5) | a.indexOf(c); bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 0xff); }
  }
  return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const dig = crypto.createHmac("sha1", b32(secret)).update(buf).digest();
  const o = dig[dig.length - 1] & 0x0f;
  return String((dig.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
try {
  await page.addInitScript(() => {
    localStorage.setItem("mementos.locale", "en");
    sessionStorage.setItem("mementos.auth.openingSeen", "1");
  });
  await page.goto(`${BASE}/login`);
  await page.fill("#gk-email", "e2e-manager@example.test");
  await page.fill("#gk-password", PASS);
  await page.click("#gk-submit");
  await page.waitForSelector(".sa-mfa-modal");
  const secret = (await page.textContent(".sa-mfa-secret")).trim();
  await page.fill('input[autocomplete="one-time-code"]', totp(secret));
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 25000 });
  await page.goto(`${BASE}/projects`);
  const createBtn = page.getByRole("button", { name: /\+\s*(Төсөл|Project)/i }).first();
  await createBtn.waitFor({ timeout: 20000 });
  await createBtn.click();
  const dialog = page.locator(".modal[role='dialog']");
  await dialog.waitFor();
  const compose = dialog.locator(".pc-compose");
  await compose.waitFor({ timeout: 15000 });
  log("PASS", "composer mounted");
  await page.screenshot({ path: path.join(SHOT, "composer-desktop.png"), fullPage: true });

  await compose.locator(".pc-project-name").fill(`Composer Probe ${Date.now()}`);
  // Ensure dates
  const startBtn = compose.locator(".pc-property .pc-date").first();
  if (await startBtn.isVisible()) {
    await startBtn.click();
    const startInput = compose.locator(".pc-date-input").first();
    await startInput.fill(new Date().toISOString().slice(0, 10));
    await startInput.blur();
  }
  const dueBtns = compose.locator(".pc-property .pc-date");
  if (await dueBtns.count() >= 2) {
    await dueBtns.nth(1).click();
    const dueInput = compose.locator(".pc-date-input").first();
    const day = new Date(); day.setDate(day.getDate() + 30);
    await dueInput.fill(day.toISOString().slice(0, 10));
    await dueInput.blur();
  }
  await compose.locator('input[name="expense_budget"]').fill("1500");

  await compose.getByRole("button", { name: /Add task|Ажил нэмэх/i }).first().click();
  const title = compose.locator(".pc-task-title").first();
  await title.waitFor();
  await title.fill("Probe task A");
  log("PASS", "task row + title");

  await compose.locator(".pc-assignee-trigger").first().click();
  const panel = page.locator(".pc-picker-panel");
  await panel.waitFor();
  const boxes = panel.locator('input[type="checkbox"]');
  const n = await boxes.count();
  if (n >= 1) await boxes.nth(0).check();
  if (n >= 2) await boxes.nth(1).check();
  await panel.locator('button[aria-label="Close"], button[aria-label="Хаах"]').click();
  log("PASS", `assignee picker toggled (${n})`);
  const dueCell = compose.locator(".pc-task-row .pc-date").first();
  await dueCell.click();
  const taskDue = compose.locator(".pc-task-row .pc-date-input").first();
  const day = new Date(); day.setDate(day.getDate() + 14);
  await taskDue.fill(day.toISOString().slice(0, 10));
  await taskDue.blur();
  const submit = dialog.locator('button[type="submit"]');
  await page.waitForTimeout(400);
  const disabled = await submit.isDisabled();
  if (disabled) throw new Error("submit still disabled after required fields");
  log("PASS", "submit enabled");
  await page.screenshot({ path: path.join(SHOT, "composer-assigned-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(SHOT, "composer-390.png"), fullPage: true });
  log("PASS", "390 shot");

  await dialog.locator("button.modal-close").click();
  log("PASS", "closed via X");
} catch (e) {
  log("FAIL", String(e.message || e));
  await page.screenshot({ path: path.join(SHOT, "composer-FAILURE.png"), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(SHOT, "composer-results.json"), JSON.stringify(out, null, 2));
process.exitCode = out.some((r) => r.s === "FAIL") ? 1 : 0;
