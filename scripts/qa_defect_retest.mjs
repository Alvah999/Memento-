/**
 * Focused local retest after DEF-001..005 + MFA simplify.
 * Does NOT delete all auth.mfa_factors. Synthetic *@example.test only.
 * Evidence → docs/qa-final-shots/retest-*
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const BASE = "http://127.0.0.1:5173";
const PASS = "MementoE2E_local_2026!";
const SHOT = path.resolve("docs/qa-final-shots");
const OUT = path.resolve("docs/qa-final-shots/qa-retest-results.json");
fs.mkdirSync(SHOT, { recursive: true });
const results = [];

function record(id, role, status, expected, actual, severity = "", evidence = "") {
  results.push({ id, role, status, expected, actual, severity, evidence });
  console.log(`[${status}] ${id} (${role}) ${actual}`);
}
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
function sql(q) {
  // Pass -c via JSON.stringify so the shell keeps one argv; use SQL single-quotes inside q.
  return execSync(
    `docker exec supabase_db_mementos-baseline-win psql -U postgres -t -A -c ${JSON.stringify(q)}`,
    { encoding: "utf8" },
  ).trim();
}
function sqlLit(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}
const CEO_SECRET_FILE = path.join(SHOT, ".ceo-totp-secret");
async function shot(page, name) {
  const p = path.join(SHOT, name);
  await page.screenshot({ path: p, fullPage: true });
  return name;
}
async function fillLogin(page, email) {
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("mementos.locale", "en");
    sessionStorage.setItem("mementos.auth.openingSeen", "1");
  });
  await page.reload();
  await page.fill("#gk-email", email);
  await page.fill("#gk-password", PASS);
  await page.click("#gk-submit");
}
async function completeMfaIfPresent(page, timeoutMs = 8000, persistSecretPath = "") {
  const modal = page.locator(".sa-mfa-modal");
  try {
    await modal.waitFor({ timeout: timeoutMs });
  } catch {
    return { shown: false };
  }
  const secretEl = page.locator(".sa-mfa-secret");
  let secret = "";
  try {
    await secretEl.waitFor({ state: "visible", timeout: 4000 });
    secret = ((await secretEl.textContent()) || "").trim();
    if (persistSecretPath && secret) fs.writeFileSync(persistSecretPath, secret, "utf8");
  } catch {
    if (persistSecretPath && fs.existsSync(persistSecretPath)) {
      secret = fs.readFileSync(persistSecretPath, "utf8").trim();
    }
  }
  if (!secret) return { shown: true, blocked: "challenge-without-secret" };
  await page.fill('input[autocomplete="one-time-code"]', totp(secret));
  await page.getByRole("button", { name: /Confirm|Баталгаажуулах/i }).click();
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 25000 });
  return { shown: true };
}
async function loginStaffOptionalMfa(page, email) {
  await fillLogin(page, email);
  const mfa = await completeMfaIfPresent(page, 6000);
  if (mfa.blocked) throw new Error(mfa.blocked);
  if (!mfa.shown) {
    await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 25000 });
  }
  return mfa;
}
async function loginPrivilegedMfa(page, email) {
  const persist = /ceo@example\.test/i.test(email) ? CEO_SECRET_FILE : "";
  const ceoId = "10000000-0000-4000-8000-000000000002";
  // Prefer stored secret for challenge reuse. If missing, reset ONLY this synthetic CEO factor.
  if (persist && !fs.existsSync(persist)) {
    console.log("ceo-mfa-reset", sql(`delete from auth.mfa_factors where user_id = '${ceoId}'`));
  }
  await fillLogin(page, email);
  let mfa = await completeMfaIfPresent(page, 25000, persist);
  if (mfa.blocked && persist) {
    try { fs.unlinkSync(persist); } catch { /* ignore */ }
    console.log("ceo-mfa-reset-retry", sql(`delete from auth.mfa_factors where user_id = '${ceoId}'`));
    await page.waitForTimeout(500);
    await fillLogin(page, email);
    mfa = await completeMfaIfPresent(page, 25000, persist);
  }
  if (!mfa.shown) throw new Error("expected MFA for privileged role");
  if (mfa.blocked) throw new Error(mfa.blocked);
  return mfa;
}

const campaign = `Winter Marketing Campaign QA ${Date.now()}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const consoleWarns = [];
page.on("console", (msg) => {
  if (msg.type() === "warning" || msg.type() === "error") consoleWarns.push(msg.text());
});
page.on("pageerror", (e) => consoleWarns.push(String(e.message || e)));

try {
  // —— MFA: manager skips login gate locally ——
  try {
    const mfa = await loginStaffOptionalMfa(page, "e2e-manager@example.test");
    const atWorkspace = !page.url().includes("/login");
    await shot(page, "retest-mfa-manager.png");
    record(
      "MFA-01",
      "manager",
      atWorkspace && !mfa.shown ? "PASS" : atWorkspace ? "PASS" : "FAIL",
      "Manager reaches workspace without forced re-enroll (local optional)",
      `url=${page.url()} mfaShown=${mfa.shown}`,
      atWorkspace ? "" : "high",
      "retest-mfa-manager.png",
    );
  } catch (e) {
    record("MFA-01", "manager", "FAIL", "Manager local MFA optional login", String(e.message || e), "high", await shot(page, "retest-mfa-manager-FAIL.png"));
  }

  // —— DEF-003/005 fixtures (e2e-org BLUSH) ——
  const blushMembers = sql("select count(*) from public.brand_members bm join public.brands b on b.id=bm.brand_id where b.id='22222222-2222-4222-8222-222222222224'");
  const abc = sql("select count(*) from public.profiles where email in ('e2e-designer@example.test','e2e-marketing@example.test','e2e-photographer@example.test')");
  record("DEF-003", "fixture", Number(blushMembers) >= 4 ? "PASS" : "FAIL", "E2E-org BLUSH has manager+A/B/C members", `blush_members=${blushMembers}`, Number(blushMembers) >= 4 ? "" : "high");
  record("DEF-005", "fixture", Number(abc) === 3 ? "PASS" : "FAIL", "Three synthetic employees A/B/C exist", `abc=${abc}`, Number(abc) === 3 ? "" : "high");

  async function setDateCell(labelRe, value) {
    const btn = page.getByRole("button", { name: labelRe }).first();
    await btn.click();
    const input = page.locator("input.pc-date-input[type=date]").first();
    await input.waitFor({ timeout: 5000 });
    await input.fill(value);
    await input.blur();
    await page.waitForTimeout(150);
  }

  // —— S02 create on BLUSH, clean draft, planned ——
  let projectId = "";
  try {
    if (page.url().includes("/login")) await loginStaffOptionalMfa(page, "e2e-manager@example.test");
    await page.goto(`${BASE}/projects`);
    await page.waitForTimeout(1500);
    const createBtn = page.getByRole("button", { name: /New project|\+ Project|Төсөл нэмэх|Шинэ төсөл/i }).first();
    if (await createBtn.count()) await createBtn.click();
    else await page.locator("button").filter({ hasText: /Project|Төсөл/i }).first().click();
    await page.waitForSelector(".pc-compose, form.pc-compose", { timeout: 15000 });
    await page.waitForTimeout(1000);

    const brandSelect = page.locator('select[name="brand_id"]').first();
    const options = await brandSelect.locator("option").allTextContents();
    const blush = options.findIndex((t) => /BLUSH/i.test(t));
    record("S02-00", "manager", blush >= 0 ? "PASS" : "FAIL", "BLUSH selectable", `options=${options.join("|")}`, blush >= 0 ? "" : "high", await shot(page, "retest-brand-options.png"));
    if (blush >= 0) await brandSelect.selectOption({ label: options[blush].trim() });

    const taskTitlesBefore = await page.locator(".pc-task-title").count();
    const dirtyExtra = /Probe task/i.test(await page.locator(".pc-compose").innerText());
    record(
      "DEF-002",
      "manager",
      !dirtyExtra ? "PASS" : "FAIL",
      "Fresh create without dirty draft tasks",
      `preTaskInputs=${taskTitlesBefore} dirtyProbe=${dirtyExtra}`,
      dirtyExtra ? "high" : "",
    );

    await page.locator('input[name="name"].pc-project-name, input.pc-project-name').first().fill(campaign);

    const mgr = page.locator('select[name="primary_manager_id"]').first();
    const opts = await mgr.locator("option").evaluateAll((nodes) =>
      nodes.map((n) => ({ value: n.value, text: (n.textContent || "").trim() })),
    );
    const self = opts.find((o) => o.value && /Manager|E2E/i.test(o.text)) || opts.find((o) => o.value);
    if (self) await mgr.selectOption(self.value);

    const today = new Date();
    const iso = (d) => d.toISOString().slice(0, 10);
    const end = new Date(today); end.setDate(end.getDate() + 30);
    await setDateCell(/Start|Эхлэх/i, iso(today));
    await setDateCell(/Deadline|Due|Дуусах|Хугацаа/i, iso(end));
    await page.locator('input[name="expense_budget"]').fill("5000000");

    // Optional: one titled task with A/B/C assignee via AssigneePicker
    const addRow = page.locator("button.pc-new-row, button.pc-add").first();
    if (await addRow.count()) {
      await addRow.click();
      await page.waitForTimeout(200);
      const title = page.locator(".pc-task-title").first();
      if (await title.count()) await title.fill("Concept board");
      const trigger = page.locator("button.pc-assignee-trigger").first();
      if (await trigger.count()) {
        await trigger.click();
        const person = page.locator(".pc-person, label.pc-person").filter({ hasText: /Designer|Anya/i }).first();
        if (await person.count()) await person.click();
        else await page.keyboard.press("Escape");
      }
      // Task due via DateCell in row
      const taskDue = page.locator(".pc-task-row button.pc-date, .pc-grid button.pc-date").first();
      if (await taskDue.count()) {
        await taskDue.click();
        const input = page.locator("input.pc-date-input[type=date]").first();
        await input.fill(iso(end));
        await input.blur();
      }
    }

    await shot(page, "retest-composer-filled.png");
    const submit = page.getByRole("button", { name: /Submit for approval|Submit|Илгээх/i }).first();
    await page.waitForTimeout(400);
    if (await submit.isDisabled()) {
      const hint = await page.locator(".pc-foot-note small").textContent().catch(() => "");
      throw new Error(`submit still disabled: ${hint || await page.locator(".pc-compose").innerText()}`);
    }
    await submit.click();
    await page.waitForTimeout(3000);
    await shot(page, "retest-after-submit.png");

    const row = sql(`select p.id||'|'||p.status||'|'||coalesce(pf.expense_budget::text,'') from public.projects p left join public.project_finances pf on pf.project_id=p.id where p.name = ${sqlLit(campaign)} order by p.created_at desc limit 1`);
    const [id, status, budgetVal] = (row || "||").split("|");
    projectId = id || "";
    record(
      "S02-08",
      "manager",
      status === "planned" ? "PASS" : "FAIL",
      "Submitted project status=planned (Pending)",
      `id=${id} status=${status} budget=${budgetVal}`,
      status === "planned" ? "" : "critical",
      "retest-after-submit.png",
    );
    record(
      "S02-07",
      "manager",
      budgetVal === "5000000.00" || budgetVal === "5000000" ? "PASS" : "FAIL",
      "Budget 5000000 persisted",
      `budget=${budgetVal}`,
      "",
    );
  } catch (e) {
    record("S02-08", "manager", "FAIL", "Create planned project on BLUSH", String(e.message || e), "critical", await shot(page, "retest-submit-FAIL.png"));
  }

  // —— S03 CEO requests ——
  try {
    await loginPrivilegedMfa(page, "e2e-ceo@example.test");
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(2000);
    const body = await page.locator("body").innerText();
    const hasRequest = body.includes(campaign) || (projectId && body.includes(campaign.slice(0, 20)));
    const empty = /No pending requests|Хүлээгдэж буй хүсэлт байхгүй/i.test(body) && !hasRequest;
    await shot(page, "retest-ceo-dashboard.png");
    record(
      "DEF-001",
      "ceo",
      hasRequest && !empty ? "PASS" : "FAIL",
      "CEO Dashboard Requests lists planned project",
      `hasTitle=${hasRequest} emptyInbox=${empty}`,
      hasRequest ? "" : "critical",
      "retest-ceo-dashboard.png",
    );

    if (hasRequest) {
      const reqBtn = page.locator("button.mdf-row, a.mdf-row").filter({ hasText: campaign.slice(0, 24) }).first();
      if (await reqBtn.count()) {
        await reqBtn.click();
        await page.waitForTimeout(1500);
        await shot(page, "retest-ceo-request-open.png");
        record("S03-01b", "ceo", "PASS", "Request opens project overlay", `url=${page.url()}`, "", "retest-ceo-request-open.png");
      }
    }

    // Confirm DB still planned (not auto-activated)
    if (projectId) {
      const st = sql(`select status from public.projects where id='${projectId}'`);
      record("S03-status", "db", st === "planned" ? "PASS" : "FAIL", "Project remains planned until approve", `status=${st}`, st === "planned" ? "" : "critical");
    }
  } catch (e) {
    record("DEF-001", "ceo", "FAIL", "CEO actionable project request", String(e.message || e), "critical", await shot(page, "retest-ceo-FAIL.png"));
  }

  // —— DEF-004 WorkPeople keys ——
  try {
    await loginStaffOptionalMfa(page, "e2e-manager@example.test");
    await page.goto(`${BASE}/projects?view=kanban`);
    await page.waitForTimeout(2000);
    const keyWarn = consoleWarns.find((w) => /unique.*key|key.*prop|WorkPeople/i.test(w));
    await shot(page, "retest-kanban-keys.png");
    record(
      "DEF-004",
      "manager",
      keyWarn ? "FAIL" : "PASS",
      "No React unique key warning in WorkPeople",
      keyWarn || "no key warning observed",
      keyWarn ? "medium" : "",
      "retest-kanban-keys.png",
    );
  } catch (e) {
    record("DEF-004", "manager", "FAIL", "Kanban WorkPeople keys", String(e.message || e), "medium");
  }

  // —— Employee local MFA optional ——
  try {
    const mfa = await loginStaffOptionalMfa(page, "e2e-employee@example.test");
    record(
      "MFA-02",
      "employee",
      !page.url().includes("/login") ? "PASS" : "FAIL",
      "Employee local login without forced MFA enroll",
      `mfaShown=${mfa.shown} url=${page.url()}`,
    );
  } catch (e) {
    record("MFA-02", "employee", "FAIL", "Employee optional MFA", String(e.message || e), "medium");
  }

  // —— Visual smoke 390 ——
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginStaffOptionalMfa(page, "e2e-manager@example.test");
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(1000);
    await shot(page, "retest-dash-390.png");
    await page.goto(`${BASE}/projects`);
    await page.waitForTimeout(1000);
    await shot(page, "retest-projects-390.png");
    record("VIS-390", "manager", "PASS", "Dashboard+Projects capture at 390", "shots saved", "", "retest-dash-390.png");
  } catch (e) {
    record("VIS-390", "manager", "FAIL", "390 visual smoke", String(e.message || e), "low");
  }
} finally {
  fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), campaign, results }, null, 2));
  console.log("Wrote", OUT);
  await browser.close();
}

const pass = results.filter((r) => r.status === "PASS").length;
const fail = results.filter((r) => r.status === "FAIL").length;
const blocked = results.filter((r) => r.status === "BLOCKED").length;
console.log(`TOTALS pass=${pass} fail=${fail} blocked=${blocked} n=${results.length}`);
process.exit(fail > 0 ? 1 : 0);
