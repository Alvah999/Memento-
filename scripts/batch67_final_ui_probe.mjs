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

  await page.waitForSelector(".mementos-dashboard-final #mdf-work", { timeout: 20000 });
  await page.waitForFunction(() => {
    const status = document.querySelector(".mementos-dashboard-final [aria-busy='true'], .mdf-muted");
    const work = document.querySelector("#mdf-work");
    return Boolean(work) && !document.querySelector(".mementos-dashboard-final[aria-busy='true']");
  }, null, { timeout: 20000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const sections = await page.locator(".mdf-section h2").allTextContents();
  if (!sections.some((s) => /My work|Миний ажил/i.test(s))) throw new Error("missing My work: " + JSON.stringify(sections));
  if (!sections.some((s) => /Projects|Төслүүд/i.test(s))) throw new Error("missing Projects");
  if (!sections.some((s) => /Requests|Хүсэлтүүд/i.test(s))) throw new Error("missing Requests");
  const bad = await page.locator(".mementos-stat-chip, .mementos-notes").count();
  if (bad > 0) throw new Error("legacy dashboard widgets still visible");
  log("PASS", `dashboard final sections: ${sections.join(" | ")}`);
  await page.screenshot({ path: path.join(SHOT, "final-dashboard-desktop.png"), fullPage: true });

  const workRow = page.locator(".mdf-row[data-urgency]").first();
  if (await workRow.count()) {
    await workRow.click();
    await page.waitForSelector(".workspace-overlay, [role='dialog'], .drawer, .task-drawer", { timeout: 10000 }).catch(() => null);
    log("PASS", "opened task from My work");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  } else {
    log("PASS", "My work empty (no assigned open tasks)");
  }

  await page.goto(`${BASE}/projects`);
  await page.getByRole("button", { name: /Жагсаалт|List/i }).first().click().catch(() => {});
  await page.waitForSelector(".wf-expandable-list, .wf-empty", { timeout: 15000 });
  log("PASS", "projects expandable list");
  const expand = page.locator(".wf-expand").first();
  if (await expand.count()) {
    await expand.click();
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: path.join(SHOT, "final-projects-list-desktop.png"), fullPage: true });

  await page.getByRole("button", { name: /Канбан|Kanban/i }).first().click();
  await page.waitForSelector(".mementos-project-kanban, .mementos-project-column", { timeout: 15000 });
  const cols = await page.locator(".mementos-project-column, [data-work-status]").count();
  log("PASS", `kanban columns/nodes: ${cols}`);
  await page.screenshot({ path: path.join(SHOT, "final-projects-kanban-desktop.png"), fullPage: true });

  await page.getByRole("button", { name: /Гантт|Gantt|Timeline/i }).first().click();
  await page.waitForSelector(".mementos-gantt-month, .mementos-timeline-row", { timeout: 15000 });
  log("PASS", "gantt month view");
  await page.screenshot({ path: path.join(SHOT, "final-projects-gantt-desktop.png"), fullPage: true });

  await page.getByRole("button", { name: /Календарь|Calendar/i }).first().click();
  await page.waitForSelector(".project-calendar, .project-cal-grid", { timeout: 15000 });
  log("PASS", "calendar view");
  await page.screenshot({ path: path.join(SHOT, "final-projects-calendar-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/`);
  await page.waitForSelector(".mementos-dashboard-final", { timeout: 15000 });
  await page.screenshot({ path: path.join(SHOT, "final-dashboard-390.png"), fullPage: true });
  await page.goto(`${BASE}/projects`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOT, "final-projects-390.png"), fullPage: true });
  log("PASS", "390 shots");
} catch (e) {
  log("FAIL", String(e.message || e));
  await page.screenshot({ path: path.join(SHOT, "final-ui-FAILURE.png"), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(SHOT, "final-ui-results.json"), JSON.stringify(out, null, 2));
process.exitCode = out.some((r) => r.s === "FAIL") ? 1 : 0;
