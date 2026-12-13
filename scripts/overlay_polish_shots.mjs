import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const BASE = "http://127.0.0.1:5173";
const PASS = "MementoE2E_local_2026!";
const SHOT = path.resolve("docs/MEMENTOS_Overlay_Polish/shots");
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
for (const [from, to] of [
  ["docs/batch67-shots/overlay-project-create-desktop.png", "before-01-project-create-desktop.png"],
  ["docs/batch67-shots/overlay-project-detail-desktop.png", "before-02-project-detail-desktop.png"],
  ["docs/batch67-shots/overlay-add-task-desktop.png", "before-03-task-create-desktop.png"],
  ["docs/batch67-shots/overlay-add-task-390.png", "before-03-task-create-390.png"],
]) {
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(SHOT, to));
}

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();

async function shot(name) {
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false });
}

try {
  await page.addInitScript(() => {
    localStorage.setItem("mementos.locale", "en");
    sessionStorage.setItem("mementos.auth.openingSeen", "1");
  });
  await page.goto(`${BASE}/login`);
  await page.fill("#gk-email", "e2e-manager@example.test");
  await page.fill("#gk-password", PASS);
  await page.click("#gk-submit");
  const mfa = page.locator(".sa-mfa-modal");
  if (await mfa.isVisible({ timeout: 8000 }).catch(() => false)) {
    const secret = (await page.textContent(".sa-mfa-secret")).trim();
    await page.fill('input[autocomplete="one-time-code"]', totp(secret));
    await page.getByRole("button", { name: /Confirm|Батлах/i }).click();
  }
  await page.waitForURL((u) => u.pathname === "/" || u.pathname === "/dashboard" || !u.pathname.includes("login"), { timeout: 30000 });
  log("PASS", "signed in");

  // 1 project create
  await page.goto(`${BASE}/projects`);
  await page.waitForSelector("aside.side", { timeout: 20000 });
  await page.getByRole("button", { name: /\+\s*(Төсөл|Project)|Add project|Төсөл нэмэх/i }).first().click();
  await page.waitForSelector(".modal:has(.pc-compose)", { timeout: 10000 });
  if (!(await page.locator(".pc-properties").count())) throw new Error("project create missing pc-properties");
  if (!(await page.locator(".op-draft-title").count())) throw new Error("project create missing folder title mark");
  await shot("after-01-project-create-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("after-01-project-create-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".modal-close").click();
  log("PASS", "project create");

  // 2 project detail
  await page.getByText("E2E Project Phoenix").first().click();
  await page.waitForSelector(".workspace-overlay-card:has(.op-project-detail)", { timeout: 15000 });
  if (!(await page.locator(".op-document .wd-properties").count())) throw new Error("project detail missing properties");
  if (await page.locator(".op-project-detail h2", { hasText: "Тойм" }).count()) throw new Error("duplicate Тойм overview still present");
  await shot("after-02-project-detail-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("after-02-project-detail-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".workspace-overlay-close").click();
  log("PASS", "project detail");

  // 3 task create
  await page.goto(`${BASE}/tasks`);
  await page.waitForSelector("aside.side", { timeout: 20000 });
  await page.getByRole("button", { name: /\+\s*(Даалгавар|Task)|Add task|Даалгавар нэмэх/i }).first().click();
  await page.waitForSelector(".workspace-overlay-card:has(.op-document)", { timeout: 10000 });
  if (!(await page.locator(".wd-properties").count())) throw new Error("task create missing properties");
  if (!(await page.locator(".op-type-mark").count())) throw new Error("task create missing type mark");
  await shot("after-03-task-create-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("after-03-task-create-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".workspace-overlay-close").click();
  log("PASS", "task create");

  // 4 task detail
  await page.getByText("E2E Task Site survey").first().click();
  await page.waitForSelector(".drawer.op-task-detail", { timeout: 15000 });
  if (!(await page.locator(".drawer.op-task-detail .op-document .wd-properties").count())) throw new Error("task detail missing properties");
  const box = await page.locator(".drawer.op-task-detail").boundingBox();
  if (!box || box.width > 760) throw new Error(`task detail still full-side drawer width=${box?.width}`);
  await shot("after-04-task-detail-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("after-04-task-detail-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".op-task-close").click();
  log("PASS", "task detail");
} catch (e) {
  log("FAIL", String(e.message || e));
  await page.screenshot({ path: path.join(SHOT, "FAILURE.png"), fullPage: false }).catch(() => {});
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(SHOT, "results.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
process.exitCode = out.some((r) => r.s === "FAIL") ? 1 : 0;
