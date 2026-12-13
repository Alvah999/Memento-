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

fs.mkdirSync(SHOT, { recursive: true });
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
  await page.waitForSelector(".sa-mfa-modal", { timeout: 25000 });
  const secret = (await page.textContent(".sa-mfa-secret")).trim();
  await page.fill('input[autocomplete="one-time-code"]', totp(secret));
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 25000 });

  await page.goto(`${BASE}/projects`);
  await page.getByRole("button", { name: /Жагсаалт|List/i }).first().click().catch(() => {});
  await page.waitForSelector(".wf-expandable-list", { timeout: 15000 });
  const expand = page.locator(".wf-expand").first();
  if (await expand.count()) await expand.click();
  await page.waitForTimeout(400);
  await page.locator(".wf-add-task").first().click();
  await page.waitForSelector(".wd-form, .wd-document", { timeout: 10000 });
  const detailOpen = await page.locator(".mementos-detail-tabs, .mementos-project-links").count();
  if (detailOpen > 0) throw new Error("Add Task opened project detail instead of composer");
  const context = (await page.locator(".wd-context").first().textContent().catch(() => "")) || "";
  if (!/Phoenix|E2E/i.test(context) && !(await page.locator(".wd-title-input").count())) {
    throw new Error("task composer missing project context/title");
  }
  log("PASS", `list add-task opened composer (${context || "title ready"})`);
  await page.screenshot({ path: path.join(SHOT, "overlay-add-task-desktop.png"), fullPage: true });
  await page.locator(".workspace-overlay-close").click();
  await page.waitForTimeout(300);

  await page.getByRole("button", { name: /\+\s*(Төсөл|Project)/i }).first().click();
  await page.waitForSelector(".pc-compose, .wd-document", { timeout: 10000 });
  log("PASS", "project create composer");
  await page.screenshot({ path: path.join(SHOT, "overlay-project-create-desktop.png"), fullPage: true });
  await page.locator("button.modal-close, .workspace-overlay-close").first().click().catch(() => {});
  await page.waitForTimeout(300);

  await page.locator(".wf-project-open").first().click();
  await page.waitForSelector(".wd-document, .mementos-detail-tabs", { timeout: 10000 });
  log("PASS", "project detail overlay");
  await page.screenshot({ path: path.join(SHOT, "overlay-project-detail-desktop.png"), fullPage: true });
  await page.locator(".workspace-overlay-close").click();
  await page.waitForTimeout(300);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/projects`);
  await page.waitForTimeout(1000);
  await page.locator(".wf-expand").first().click().catch(() => {});
  await page.locator(".wf-add-task").first().click();
  await page.waitForSelector(".wd-form", { timeout: 10000 });
  await page.screenshot({ path: path.join(SHOT, "overlay-add-task-390.png"), fullPage: true });
  log("PASS", "390 add-task");
} catch (e) {
  log("FAIL", String(e.message || e));
  await page.screenshot({ path: path.join(SHOT, "overlay-FAILURE.png"), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(SHOT, "overlay-results.json"), JSON.stringify(out, null, 2));
process.exitCode = out.some((r) => r.s === "FAIL") ? 1 : 0;
