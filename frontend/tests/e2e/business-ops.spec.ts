import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../../playwright.config";
import {
  callRpc,
  cleanupMfa,
  expectCleanNetwork,
  observe,
  prepare,
  reportObserved,
  restGet,
  SEED,
  sessionToken,
  signInWithMfa,
  USERS,
} from "./helpers";

function isoDay(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return day.toISOString().slice(0, 10);
}

/** Ulaanbaatar calendar day, matching the attendance policy's time zone. */
function ubDay(offset: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ulaanbaatar" })
    .format(new Date(Date.now() + offset * 86_400_000));
}

function digits(text: string | null): number {
  return Number((text || "").replace(/[^\d]/g, "") || "0");
}

async function openStaffPage(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await prepare(page);
  await signInWithMfa(page, email);
  return { context, page };
}

/**
 * The PurchaseRow section itself. The panel wrapping all purchases also has the
 * `workspace-history` class, so climb from the item heading instead of matching
 * the outer panel (which would collect controls from every accumulated row).
 */
function purchaseRow(page: Page, item: string) {
  return page
    .locator("section.workspace-history > div.toolbar > strong")
    .filter({ hasText: item })
    .first()
    .locator("xpath=..")
    .locator("xpath=..");
}

test("manager records income and expense with one ledger entry per operation", async ({ browser, request }, testInfo) => {
  test.setTimeout(120_000);
  const { context, page } = await openStaffPage(browser, USERS.manager);
  const observed = observe(page);
  let ceo: Awaited<ReturnType<typeof openStaffPage>> | null = null;
  try {
    await page.goto("/finance");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });

    const balances = page.locator("[data-finance-balances]");
    const row = balances.locator("tbody tr").filter({ hasText: SEED.project }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    const expenseCell = row.locator("td").nth(4);
    const before = digits(await expenseCell.textContent());

    const amount = 1_000 + (Date.now() % 9_000);
    const note = `E2E expense ${amount} ${Date.now()}`;
    await page.getByRole("button", { name: /^(Зардал нэмэх|Add expense)$/ }).click();
    const expenseForm = page.locator("form.fin-editor");
    await expect(expenseForm).toBeVisible({ timeout: 20_000 });
    await expect(expenseForm.locator('select[name="project"] option').filter({ hasText: SEED.project })).toHaveCount(1);
    await expenseForm.locator('select[name="project"]').selectOption({ label: SEED.project });
    await expenseForm.locator('input[name="amount"]').fill(String(amount));
    await expenseForm.locator('input[name="date"]').fill(isoDay(0));
    await expenseForm.locator('textarea[name="note"]').fill(note);
    await expenseForm.evaluate((element: HTMLFormElement) => {
      element.requestSubmit();
      element.requestSubmit();
    });

    await expect.poll(async () => digits(await expenseCell.textContent()), { timeout: 20_000 })
      .toBe(before + amount);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    const token = await sessionToken(page);
    const ledgerResponse = await restGet(
      request,
      token,
      `ledger_entries?select=kind,amount,note,idempotency_key&note=eq.${encodeURIComponent(note)}`,
    );
    expect(ledgerResponse.status(), await ledgerResponse.text()).toBe(200);
    const entries = (await ledgerResponse.json()) as { kind: string; amount: number; note: string; idempotency_key: string }[];
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("expense");
    expect(Number(entries[0].amount)).toBe(amount);
    expect(entries[0].note).toBe(note);
    expect(entries[0].idempotency_key).toMatch(/^[0-9a-f-]{36}$/);

    await page.getByRole("button", { name: /^(Төлбөр|Record payment)$/ }).click();
    const income = page.locator("form.fin-payment, form.card").filter({ has: page.getByRole("heading", { name: "Төлбөр", exact: true }) });
    await expect(income).toBeVisible();
    const receivedBefore = digits(await row.locator("td").nth(2).textContent());
    const receivableBefore = digits(await row.locator("td").nth(3).textContent());
    await income.locator('select[name="project"]').selectOption(SEED.projectId);
    await income.locator('input[name="amount"]').fill("125");
    await income.locator('input[name="date"]').fill(isoDay(0));
    await income.locator('input[name="note"]').fill(`E2E income ${Date.now()}`);
    await income.getByRole("button", { name: "Бүртгэх" }).click();
    await expect.poll(async () => digits(await row.locator("td").nth(2).textContent())).toBe(receivedBefore + 125);
    await expect.poll(async () => digits(await row.locator("td").nth(3).textContent())).toBe(receivableBefore - 125);

    // Authorized persistence: the aggregate is rebuilt from the saved ledger row.
    await page.reload();
    const reloadedBalances = page.locator("[data-finance-balances]");
    const reloadedRow = reloadedBalances.locator("tbody tr").filter({ hasText: SEED.project }).first();
    await expect(reloadedRow).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => digits(await reloadedRow.locator("td").nth(4).textContent()), { timeout: 20_000 })
      .toBe(before + amount);
    expect(digits(await reloadedRow.locator("td").nth(2).textContent())).toBe(receivedBefore + 125);

    ceo = await openStaffPage(browser, USERS.ceo);
    await ceo.page.goto("/finance");
    const ceoBalances = ceo.page.locator("[data-finance-balances]");
    await expect(ceoBalances.locator("tbody tr").filter({ hasText: SEED.project })).toBeVisible();
    const brandSwitcher = ceo.page.locator("aside.side .brand-switcher");
    await brandSwitcher.locator("button.brand-toggle").click();
    await brandSwitcher.getByRole("option", { name: "E2E Restricted Brand", exact: true }).click();
    await expect(ceoBalances.locator("tbody tr").filter({ hasText: SEED.project })).toHaveCount(0);
    await expect(ceoBalances.locator("tbody tr").filter({ hasText: "E2E Restricted Project" })).toBeVisible();
    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "business-finance", observed);
    if (ceo) {
      await cleanupMfa(ceo.page);
      await ceo.context.close();
    }
    await cleanupMfa(page);
    await context.close();
  }
});

test("attendance survives failed geolocation, records breaks and keeps personal KPI after reload", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { page, context } = await openStaffPage(browser, "e2e-attendance-staff@example.test");
  try {
    await context.grantPermissions(["geolocation"], { origin: "http://127.0.0.1:5173" });
    // Outside the seeded office radius: the event must still be recorded and flagged.
    await context.setGeolocation({ latitude: 48.92, longitude: 106.91, accuracy: 10 });
    await page.goto("/attendance");
    const clockIn = page.getByRole("button", { name: "Clock in", exact: true });
    const clockOut = page.getByRole("button", { name: "Clock out", exact: true });
    const startBreak = page.getByRole("button", { name: "Start break", exact: true });
    const flagged = page.getByRole("status").filter({ hasText: /flagged for CEO review/ });
    await clockIn.click();
    // An out-of-radius fix is flagged server-side: the shift still opens and the
    // event is queued for CEO location review.
    await expect(page.getByRole("status").filter({ hasText: "Shift open" })).toBeVisible();
    await expect(page.getByText("Location review pending", { exact: true }).first()).toBeVisible();
    await startBreak.click();
    await expect(page.getByRole("status").filter({ hasText: "On break" })).toBeVisible();
    await clockOut.click();
    await expect(page.getByRole("status").filter({ hasText: "Shift closed" })).toBeVisible();
    // Inside the seeded office radius: the next event verifies cleanly.
    await context.setGeolocation({ latitude: 47.92, longitude: 106.91, accuracy: 10 });
    await clockIn.click();
    await expect(flagged).toHaveCount(0);
    await startBreak.click();
    await page.getByRole("button", { name: "End break", exact: true }).click();
    await page.getByRole("button", { name: "Start overtime", exact: true }).click();
    // A denied location check must not block clock-out either.
    await context.clearPermissions();
    await clockOut.click();
    await expect(flagged).toBeVisible();
    await expect(clockIn).toBeVisible();
    await page.reload();
    await expect(clockIn).toBeVisible();
    const attendance = await callRpc(request, await sessionToken(page), "rpc_attendance_workspace");
    expect(attendance.ok()).toBe(true);
    const state = await attendance.json();
    expect(state.on_break).toBe(false);
    expect(state.open_session).toBe(false);
    expect(state.policy.work_start).toBe("10:00:00");
    expect(state.policy.work_end).toBe("19:00:00");
    expect(state.policy.break_windows).toEqual([{ start: "13:00", end: "14:00" }]);
    expect(state.policy.weekends).toEqual([0, 6]);
    expect(state.policy.holidays).toContain(ubDay(5));
    expect(state.today_events.map((event: { action: string }) => event.action)).toEqual([
      "clock_in", "break_start", "clock_out", "clock_in", "break_start", "break_end", "overtime_start", "clock_out",
    ]);
    expect(state.today_events.map((event: { location_status: string }) => event.location_status)).toEqual([
      "failed", "not_required", "failed", "verified", "not_required", "not_required", "not_required", "failed",
    ]);
    expect(state.today_events.map((event: { review_status: string }) => event.review_status)).toEqual([
      "pending", "none", "pending", "none", "none", "none", "none", "pending",
    ]);
    // The employee never sees a review surface of their own.
    expect(state.can_review_request).toBe(false);
    expect(state.can_review_correction).toBe(false);
    expect(state.can_review_location).toBe(false);
    await page.goto("/kpi");
    await expect(page.getByText("Daily detail", { exact: true })).toBeVisible();
    await page.getByText("Daily detail", { exact: true }).click();
    // Visible text is YY.MM.DD; ISO stays on the datetime attribute.
    await expect(page.locator(`details time[datetime="${state.today}"]`)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Month history", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Team KPI", exact: true })).toHaveCount(0);
    await page.goto("/finance");
    await expect(page.getByText("You do not have access to financial records.", { exact: true })).toBeVisible();
    await expect(page.locator("form.card")).toHaveCount(0);
  } finally {
    await cleanupMfa(page);
    await context.close();
  }
});

test("project draft, scoped membership, CEO decisions, schedule and completion persist across sessions", async ({ browser, request }, testInfo) => {
  test.setTimeout(180_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const managerObserved = observe(manager.page);
  const projectName = `E2E Project ${Date.now()}`;
  let ceo: { context: BrowserContext; page: Page } | null = null;
  let employee: { context: BrowserContext; page: Page } | null = null;
  const ceoObserved: ReturnType<typeof observe> = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  try {
    // ProjectIntakeForm freshStart resets the server draft (new request_id) on open.
    // Avoid a parallel rpc_save_project_draft here — it races the form reset and 500s.
    const token = await sessionToken(manager.page);

    await manager.page.goto("/projects");
    await manager.page.getByRole("button", { name: "+ Төсөл", exact: true }).click();
    const dialog = manager.page.getByRole("dialog", { name: "+ Төсөл" });
    await expect(dialog).toBeVisible({ timeout: 20_000 });

    await dialog.locator('select[name="brand_id"]').selectOption({ label: SEED.brand });
    await dialog.locator('input[name="name"]').fill(projectName);
    // DateCell: click the button, then fill the revealed native date input.
    await dialog.getByRole("button", { name: "Start", exact: true }).click();
    await dialog.locator('input[type="date"][aria-label="Start"]').fill(isoDay(0));
    await dialog.locator('input[type="date"][aria-label="Start"]').press("Enter");
    await dialog.getByRole("button", { name: "Deadline", exact: true }).click();
    await dialog.locator('input[type="date"][aria-label="Deadline"]').fill(isoDay(14));
    await dialog.locator('input[type="date"][aria-label="Deadline"]').press("Enter");
    await dialog.locator('input[name="expense_budget"]').fill("250000");
    const member = dialog.locator('input[name="member_ids"][value="10000000-0000-4000-8000-000000000004"]');
    await expect(member).toBeVisible();
    await member.check();
    // No task rows were requested for this project.
    const removeRows = dialog.getByRole("button", { name: "Remove", exact: true });
    for (let remaining = await removeRows.count(); remaining > 0; remaining = await removeRows.count()) {
      await removeRows.first().click();
    }
    // Autosave persists through rpc_read_project_draft. Re-opening the composer
    // intentionally freshStart-resets the draft (ProjectIntakeForm default).
    await expect.poll(async () => {
      const response = await callRpc(request, token, "rpc_read_project_draft");
      const saved = await response.json();
      return saved?.payload;
    }).toMatchObject({
      name: projectName,
      member_ids: ["10000000-0000-4000-8000-000000000004"],
      tasks: [],
      start_date: isoDay(0),
      due_date: isoDay(14),
      expense_budget: "250000",
    });
    const save = dialog.getByRole("button", { name: "Submit for approval", exact: true });
    await expect(save).toBeEnabled({ timeout: 20_000 });
    await save.click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });

    // List row accessible name includes status + task count; match the open control.
    const created = manager.page.locator("button.wf-project-open").filter({ hasText: projectName });
    await expect(created).toBeVisible({ timeout: 20_000 });
    expectCleanNetwork(managerObserved);

    ceo = await openStaffPage(browser, USERS.ceo);
    Object.assign(ceoObserved, observe(ceo.page));
    await ceo.page.goto("/projects");
    await ceo.page.locator(".mwr-search input").fill(projectName);
    const link = ceo.page.locator("button.wf-project-open").filter({ hasText: projectName });
    await expect(link).toBeVisible({ timeout: 20_000 });
    await link.click();
    await expect(ceo.page).toHaveURL(/\/projects\?project=[0-9a-f-]{36}/);
    const projectId = new URL(ceo.page.url()).searchParams.get("project") as string;
    const denied = await callRpc(request, token, "rpc_project_approve", { p_project_id: projectId });
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toMatchObject({ message: "forbidden" });

    employee = await openStaffPage(browser, USERS.employee);
    const employeeToken = await sessionToken(employee.page);
    const roster = await restGet(request, employeeToken, `project_members?project_id=eq.${projectId}&select=user_id`);
    expect(await roster.json()).toEqual(expect.arrayContaining([{ user_id: "10000000-0000-4000-8000-000000000004" }]));
    const excluded = await restGet(request, employeeToken, `projects?id=eq.${SEED.restrictedProjectId}&select=id`);
    expect(excluded.status()).toBe(200);
    expect(await excluded.json()).toEqual([]);
    const excludedManager = await restGet(request, token, `projects?id=eq.${SEED.restrictedProjectId}&select=id`);
    expect(await excludedManager.json()).toEqual([]);
    // Overlay detail uses WorkDocument (.wd-title / .wd-status), not legacy .page-head.
    const overlay = ceo.page.getByRole("dialog", { name: "Төсөл" });
    const head = overlay.locator(".wd-heading").first();
    await expect(head.locator(".wd-title")).toContainText(projectName, { timeout: 20_000 });
    await expect(head.locator(".wd-status")).toContainText("Хүлээгдэж буй");
    await ceo.page.goto("/projects");
    await ceo.page.getByRole("button", { name: "Канбан" }).click();
    const card = ceo.page.locator(".mementos-project-kanban article").filter({ hasText: projectName });
    await expect(card).toBeVisible({ timeout: 20_000 });
    // Still pending: CEO must revise/approve via overlay (drag-to-active is instant approve under AAL2).
    await expect(card).toHaveAttribute("data-work-status", "pending");
    await card.getByRole("button", { name: projectName, exact: true }).click();
    await expect(ceo.page).toHaveURL(new RegExp(`/projects\\?project=${projectId}$`));
    await expect(overlay).toBeVisible();
    await expect(head.locator(".wd-status")).toContainText("Хүлээгдэж буй");

    const returnNote = "Revise the intake before activation";
    ceo.page.once("dialog", (prompt) => prompt.accept(returnNote));
    await ceo.page.getByRole("button", { name: /^(Request revision|Засвар хүсэх|Засварт буцаах)$/ }).click();
    await expect(ceo.page.getByText(returnNote, { exact: false })).toBeVisible();
    await expect(head.locator(".wd-status")).toContainText("Хүлээгдэж буй");
    await manager.page.goto(`/projects/${projectId}`);
    await expect(manager.page.getByText(returnNote, { exact: false })).toBeVisible();
    await manager.page.getByRole("button", { name: "Тайлбар байхгүй.", exact: true }).click();
    const description = manager.page.getByRole("textbox", { name: "Тайлбар", exact: true });
    await description.fill("Updated intake after CEO feedback");
    await description.press("Control+Enter");
    await expect(manager.page.getByRole("button", { name: "Updated intake after CEO feedback", exact: true })).toBeVisible();
    await ceo.page.reload();
    // Description renders in WorkDocument (.wd-block) and may also appear in activity; pin the document body.
    await expect(ceo.page.locator(".wd-block").filter({ hasText: "Updated intake after CEO feedback" })).toBeVisible();

    const approve = ceo.page.getByRole("button", { name: "Төсөл батлах", exact: true });
    await expect(approve).toBeVisible({ timeout: 20_000 });
    await approve.click();
    const approvalOverlay = ceo.page.getByRole("dialog", { name: new RegExp(`Төсөл батлах · ${projectName}`) });
    await approvalOverlay.getByRole("button", { name: "Төсөл батлах", exact: true }).click();
    await expect(head.locator(".wd-status")).toContainText("Идэвхтэй", { timeout: 20_000 });
    await expect(approve).toHaveCount(0);

    // Authorized read proves the persisted lifecycle status, not just the UI.
    const ceoToken = await sessionToken(ceo.page);
    const projectResponse = await restGet(
      request,
      ceoToken,
      `projects?id=eq.${projectId}&select=id,status,name`,
    );
    expect(projectResponse.status(), await projectResponse.text()).toBe(200);
    const projects = (await projectResponse.json()) as { id: string; status: string; name: string }[];
    expect(projects).toEqual([{ id: projectId, status: "in_progress", name: projectName }]);

    const invalidCompletion = await callRpc(request, ceoToken, "rpc_project_complete", { p_project_id: projectId });
    expect(await invalidCompletion.json()).toMatchObject({ message: "invalid_state" });
    const invalidDelivery = await callRpc(request, token, "rpc_submit_project_completion", {
      p_project_id: projectId, p_attachment_ids: [randomUUID()],
    });
    expect(invalidDelivery.status()).toBe(403);
    const afterInvalidDelivery = await restGet(request, ceoToken, `projects?id=eq.${projectId}&select=status`);
    expect(await afterInvalidDelivery.json()).toEqual([{ status: "in_progress" }]);

    await manager.page.goto("/projects");
    await manager.page.getByRole("button", { name: "Гантт" }).click();
    const timeline = manager.page.locator(".mementos-timeline-row").filter({ hasText: projectName });
    // A pending range shows optimistic dates before accepting the next keyboard or drag edit.
    const savedBar = timeline.locator(".mementos-timeline-bar:not([data-pending])");
    await timeline.locator('[data-date-edge="start"]').press("ArrowLeft");
    await expect(savedBar).toHaveAttribute("data-schedule-start", isoDay(-1));
    await timeline.locator('[data-date-edge="due"]').press("ArrowRight");
    await expect(savedBar).toHaveAttribute("data-schedule-due", isoDay(15));
    const bar = timeline.locator(".mementos-timeline-bar");
    const track = timeline.locator(".mementos-timeline-track");
    const barBox = await bar.boundingBox();
    const trackBox = await track.boundingBox();
    expect(barBox && trackBox).toBeTruthy();
    const dayPx = (trackBox?.width || 0) / new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
    await manager.page.mouse.move((barBox?.x || 0) + (barBox?.width || 0) / 2, (barBox?.y || 0) + (barBox?.height || 0) / 2);
    await manager.page.mouse.down();
    await manager.page.mouse.move((barBox?.x || 0) + (barBox?.width || 0) / 2 + dayPx, (barBox?.y || 0) + (barBox?.height || 0) / 2);
    await manager.page.mouse.up();
    await expect(savedBar).toHaveAttribute("data-schedule-start", isoDay(0));
    await expect(savedBar).toHaveAttribute("data-schedule-due", isoDay(16));
    await timeline.locator('[data-date-edge="start"]').press("ArrowLeft");
    await expect(savedBar).toHaveAttribute("data-schedule-start", isoDay(-1));
    await timeline.locator('[data-date-edge="due"]').press("ArrowLeft");
    await expect(savedBar).toHaveAttribute("data-schedule-due", isoDay(15));
    await manager.page.reload();
    await expect(timeline.locator("[data-schedule-due]")).toHaveAttribute("data-schedule-due", isoDay(15));
    await timeline.locator("button.mwr-name-button").click();
    await manager.page.getByRole("button", { name: "Дуусгах хүсэлт", exact: true }).click();
    await expect(manager.page.getByRole("button", { name: "Дуусгах хүсэлт", exact: true })).toHaveCount(0);
    await ceo.page.reload();
    const revise = ceo.page.getByRole("button", { name: "Засварт буцаах", exact: true });
    await expect(revise).toBeVisible();
    ceo.page.once("dialog", (prompt) => prompt.accept("Review the final delivery"));
    await revise.click();
    await expect(ceo.page.getByText("Review the final delivery", { exact: false })).toBeVisible();
    await manager.page.reload();
    await manager.page.getByRole("button", { name: "Дуусгах хүсэлт", exact: true }).click();
    await expect.poll(async () => {
      const response = await restGet(request, ceoToken, `projects?id=eq.${projectId}&select=status`);
      return (await response.json())[0]?.status;
    }).toBe("review");
    await ceo.page.reload();
    await ceo.page.getByRole("button", { name: "Дуусгалыг батлах", exact: true }).click();
    await expect.poll(async () => {
      const response = await restGet(request, employeeToken, `projects?id=eq.${projectId}&select=status,start_date,due_date`);
      return (await response.json())[0];
    }).toEqual({ status: "done", start_date: isoDay(-1), due_date: isoDay(15) });
    await ceo.page.goto("/projects");
    await ceo.page.getByRole("button", { name: "Канбан" }).click();
    await ceo.page.locator(".mwr-filterbar").getByLabel(/Төлөв|Status/).selectOption("finished");
    await expect(ceo.page.locator(".mementos-project-kanban article").filter({ hasText: projectName })).toBeVisible();
    await ceo.page.getByRole("button", { name: "Жагсаалт" }).click();
    // List open control accessible name includes status/task count — match by class + text.
    const doneRow = ceo.page.locator("button.wf-project-open").filter({ hasText: projectName });
    await expect(doneRow).toBeVisible({ timeout: 20_000 });
    await doneRow.click();
    await ceo.page.getByRole("button", { name: "Архивлах", exact: true }).click();
    await expect(ceo.page.getByRole("button", { name: "Архивлах", exact: true })).toHaveCount(0);
    await ceo.page.goto("/projects");
    await ceo.page.locator(".mwr-filterbar").getByLabel(/Төлөв|Status/).selectOption("finished");
    await expect(ceo.page.locator("button.wf-project-open").filter({ hasText: projectName })).toHaveCount(0);
    await ceo.page.locator(".mwr-filterbar").getByRole("button", { name: /Шүүлтүүр|Filters/ }).click();
    await ceo.page.locator(".mwr-filter-panel .mwr-check").filter({ hasText: /Архивласан|Archived/ }).locator("input").check();
    await expect(ceo.page.locator("button.wf-project-open").filter({ hasText: projectName })).toBeVisible({ timeout: 20_000 });

    expectCleanNetwork(ceoObserved);
  } finally {
    reportObserved(testInfo, "business-project-manager", managerObserved);
    reportObserved(testInfo, "business-project-ceo", ceoObserved);
    if (employee) {
      await cleanupMfa(employee.page);
      await employee.context.close();
    }
    if (ceo) {
      await cleanupMfa(ceo.page);
      await ceo.context.close();
    }
    await cleanupMfa(manager.page);
    await manager.context.close();
  }
});

test("assigned tasks and subtasks enforce prerequisites, revision, attachment review and completion", async ({ browser, request }, testInfo) => {
  test.setTimeout(180_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const managerObserved = observe(manager.page);
  const title = `E2E Task ${Date.now()}`;
  const childTitle = `${title} prerequisite`;
  let employee: { context: BrowserContext; page: Page } | null = null;
  const employeeObserved: ReturnType<typeof observe> = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  try {
    await manager.page.goto("/tasks");
    await manager.page.getByRole("button", { name: "+ Даалгавар", exact: true }).click();
    const dialog = manager.page.getByRole("dialog", { name: "+ Даалгавар" });
    await expect(dialog).toBeVisible({ timeout: 20_000 });

    // Visible project picker has no name=; hidden input carries project_id.
    const projectSelect = dialog.locator("select").first();
    await expect(projectSelect.locator("option").filter({ hasText: SEED.project })).toHaveCount(1);
    await projectSelect.selectOption({ label: SEED.project });

    // Assignees load from project membership; ensure Employee is checked.
    await dialog.getByRole("button", { name: /Assignees:/ }).click();
    const employeePick = dialog.locator("label.wd-person").filter({ hasText: "E2E Employee" });
    await expect(employeePick).toBeVisible({ timeout: 20_000 });
    const employeeBox = employeePick.locator('input[type="checkbox"]');
    if (!(await employeeBox.isChecked())) await employeeBox.check();
    await manager.page.keyboard.press("Escape");

    await dialog.locator('input[name="title"]').fill(title);
    await dialog.locator('input[name="due_date"]').fill(isoDay(7));
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(
      manager.page.locator("button.task-card").filter({ hasText: title }).first(),
    ).toBeVisible({ timeout: 20_000 });
    expectCleanNetwork(managerObserved);

    await manager.page.locator("button.task-card").filter({ hasText: title }).first().click();
    const managerDrawer = manager.page.locator("aside.drawer");
    const parentId = new URL(manager.page.url()).searchParams.get("task");
    expect(parentId).toBeTruthy();
    await managerDrawer.getByRole("button", { name: "Дунд", exact: true }).click();
    const priority = managerDrawer.getByLabel("Зэрэг");
    await priority.selectOption("high");
    await priority.press("Enter");
    const managerToken = await sessionToken(manager.page);
    await expect.poll(async () => {
      const response = await restGet(request, managerToken, `tasks?id=eq.${parentId}&select=priority`);
      return (await response.json())[0]?.priority;
    }).toBe("high");
    const subtaskForm = managerDrawer.locator("form").filter({ has: manager.page.locator('input[name="title"]') });
    await expect(subtaskForm).toBeVisible();
    await subtaskForm.locator('input[name="title"]').fill(childTitle);
    await subtaskForm.locator('select[name="primary_assignee_id"]').selectOption({ label: "E2E Employee" });
    await subtaskForm.locator('input[name="due_date"]').fill(isoDay(7));
    await subtaskForm.getByRole("button", { name: /^(Save|Хадгалах)$/ }).click();
    const childLink = managerDrawer.getByRole("link", { name: childTitle, exact: true });
    await expect(childLink).toBeVisible();
    const childId = (await childLink.getAttribute("href"))!.split("task=")[1];
    const dependencyPicker = managerDrawer.getByLabel(/Add prerequisite|Урьдчилсан даалгавар нэмэх/);
    await expect(dependencyPicker).toBeVisible();
    await dependencyPicker.selectOption(childId);
    await expect(managerDrawer.getByRole("heading", { name: /^(Prerequisites|Урьдчилсан даалгавар)$/ })).toBeVisible();
    await expect(managerDrawer.getByRole("link", { name: childTitle, exact: true })).toHaveCount(2);
    const cycle = await callRpc(request, managerToken, "rpc_set_task_dependency", {
      p_task_id: childId,
      p_prerequisite_id: parentId,
    });
    expect(await cycle.json()).toMatchObject({ message: "invalid_dependency" });

    employee = await openStaffPage(browser, USERS.employee);
    Object.assign(employeeObserved, observe(employee.page));
    await employee.page.goto("/tasks");
    const card = employee.page.locator("button.task-card").filter({ hasText: title }).first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.click();

    const drawer = employee.page.locator("aside.drawer").filter({ hasText: title });
    await expect(drawer).toBeVisible({ timeout: 20_000 });
    const taskId = new URL(employee.page.url()).searchParams.get("task");
    expect(taskId).toBe(parentId);
    const employeeToken = await sessionToken(employee.page);
    const blocked = await callRpc(request, employeeToken, "rpc_task_start", { p_task_id: parentId });
    expect(await blocked.json()).toMatchObject({ message: "blocked_dependency" });
    await expect(drawer.getByRole("button", { name: "Эхлүүлэх", exact: true })).toBeDisabled();
    await drawer.getByRole("link", { name: childTitle, exact: true }).first().click();
    const childDrawer = employee.page.locator("aside.drawer").filter({ hasText: childTitle });
    await childDrawer.getByRole("button", { name: "Эхлүүлэх", exact: true }).click();
    const evidenceName = `evidence-${Date.now()}.txt`;
    await childDrawer.locator('input[type="file"]').setInputFiles({
      name: evidenceName,
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic task delivery"),
    });
    await expect(childDrawer.getByText(evidenceName, { exact: true })).toBeVisible();
    await childDrawer.getByRole("button", { name: "Хянуулах", exact: true }).click();
    await expect(childDrawer).toContainText("Хянагдаж буй");

    await manager.page.goto("/approvals");
    const approvalCard = manager.page.locator("article").filter({ has: manager.page.getByRole("heading", { name: childTitle, exact: true }) });
    await expect(approvalCard.getByRole("button", { name: evidenceName })).toBeVisible();
    const approvalResponse = await restGet(request, managerToken, `approvals?task_id=eq.${childId}&status=eq.pending&select=id`);
    const [{ id: approvalId }] = await approvalResponse.json();
    const selfReview = await callRpc(request, employeeToken, "rpc_decide_approval", { p_approval_id: approvalId, p_action: "approve" });
    expect(selfReview.status()).toBe(403);
    await approvalCard.getByRole("button", { name: "Засварт буцаах" }).click();
    const revision = manager.page.getByRole("dialog", { name: "Засварт буцаах" });
    await revision.locator("textarea").fill("Add the missing acceptance notes");
    await revision.getByRole("button", { name: "Засварт буцаах" }).click();
    await expect(approvalCard).toHaveCount(0);
    await employee.page.reload();
    await expect(childDrawer).toContainText("Засварт");
    await expect(childDrawer.getByText("Add the missing acceptance notes", { exact: false })).toBeVisible();
    await childDrawer.getByRole("button", { name: "Хянуулах", exact: true }).click();
    await expect(childDrawer).toContainText("Хянагдаж буй");
    await manager.page.reload();
    await approvalCard.getByRole("button", { name: "Батлах", exact: true }).click();
    await expect(approvalCard).toHaveCount(0);
    await employee.page.goto(`/tasks?task=${parentId}`);

    await drawer.getByRole("button", { name: "Эхлүүлэх", exact: true }).click();
    await expect(drawer.getByRole("button", { name: "Хянуулах", exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await drawer.getByRole("button", { name: "Хянуулах", exact: true }).click();
    await expect(drawer).toContainText("Хянагдаж буй", { timeout: 20_000 });
    await expect(drawer.getByRole("button", { name: "Хянуулах", exact: true })).toHaveCount(0);

    // Authorized read proves the submit actually moved the persisted row.
    const taskResponse = await restGet(
      request,
      employeeToken,
      `tasks?id=eq.${taskId}&select=id,status,title`,
    );
    expect(taskResponse.status(), await taskResponse.text()).toBe(200);
    const tasks = (await taskResponse.json()) as { id: string; status: string; title: string }[];
    expect(tasks).toEqual([{ id: taskId, status: "in_review", title }]);
    await manager.page.reload();
    const parentApproval = manager.page.locator("article").filter({ has: manager.page.getByRole("heading", { name: title, exact: true }) });
    await parentApproval.getByRole("button", { name: "Батлах", exact: true }).click();
    await expect(parentApproval).toHaveCount(0);
    await employee.page.reload();
    await expect(drawer).toContainText("Дууссан");

    expectCleanNetwork(employeeObserved);
  } finally {
    reportObserved(testInfo, "business-task-manager", managerObserved);
    reportObserved(testInfo, "business-task-employee", employeeObserved);
    if (employee) {
      await cleanupMfa(employee.page);
      await employee.context.close();
    }
    await cleanupMfa(manager.page);
    await manager.context.close();
  }
});

test("calendar event scheduling, recurring creation and deletion persist across roles", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const employee = await openStaffPage(browser, USERS.employee);
  const title = `E2E Calendar ${Date.now()}`;
  const recurringTitle = `${title} series`;
  let releaseCalendar = () => {};
  const pendingCalendar = new Promise<void>((resolve) => { releaseCalendar = resolve; });
  const add = async (name: string, recurring = false) => {
    await manager.page.getByRole("button", { name: "+ Үйл явдал", exact: true }).click();
    const dialog = manager.page.getByRole("dialog", { name: "+ Үйл явдал" });
    await expect(dialog).toBeVisible();
    releaseCalendar();
    await dialog.locator('input[name="title"]').fill(name);
    await dialog.locator('input[name="day"]').fill(isoDay(0));
    await dialog.locator('select[name="project_id"]').selectOption(SEED.projectId);
    if (recurring) {
      await dialog.locator('select[name="recurrence_frequency"]').selectOption("daily");
      await dialog.locator('input[name="recurrence_count_limit"]').fill("2");
    }
    await dialog.getByRole("button", { name: "Хадгалах", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  try {
    await manager.page.route(/\/rest\/v1\/calendar_events\?/, async (route) => {
      await pendingCalendar;
      await route.continue();
    }, { times: 1 });
    await manager.page.goto("/calendar");
    await add(title);
    const item = manager.page.getByRole("link", { name: title, exact: true });
    const dayCell = manager.page.locator(`[data-calendar-day="${isoDay(1)}"]`);
    await item.scrollIntoViewIfNeeded();
    const itemBox = await item.boundingBox();
    const dayBox = await dayCell.boundingBox();
    if (itemBox && dayBox) {
      const dropY = Math.min(Math.max(itemBox.y + itemBox.height / 2, dayBox.y + 10), dayBox.y + dayBox.height - 10);
      await manager.page.mouse.move(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2);
      await manager.page.mouse.down();
      await manager.page.mouse.move(dayBox.x + Math.min(40, dayBox.width / 2), dropY, { steps: 10 });
      await manager.page.mouse.up();
    }
    const edit = manager.page.getByRole("dialog", { name: "Үйл явдал засах" });
    await expect(edit.locator('input[name="day"]')).toHaveValue(isoDay(1));
    await edit.locator('input[name="title"]').fill(`${title} edited`);
    await edit.getByRole("button", { name: "Хадгалах", exact: true }).click();
    await expect(edit).toHaveCount(0);

    await add(recurringTitle, true);
    await manager.page.reload();
    const editedItem = manager.page.getByRole("link", { name: `${title} edited`, exact: true });
    await expect(manager.page.locator(`[data-calendar-day="${isoDay(1)}"]`).getByRole("link", { name: `${title} edited`, exact: true })).toBeVisible();
    const employeeToken = await sessionToken(employee.page);
    const managerToken = await sessionToken(manager.page);
    const series = await restGet(request, employeeToken, `calendar_events?title=eq.${encodeURIComponent(recurringTitle)}&select=id,project_id`);
    expect(await series.json()).toEqual([
      { id: expect.any(String), project_id: SEED.projectId }, { id: expect.any(String), project_id: SEED.projectId },
    ]);
    const invalidTitle = `${title} invalid`;
    const invalid = await callRpc(request, managerToken, "rpc_create_recurring_calendar_event", {
      p_title: invalidTitle, p_starts_at: `${isoDay(0)}T02:00:00Z`, p_ends_at: `${isoDay(0)}T03:00:00Z`,
      p_project_id: SEED.projectId, p_description: "", p_recurrence: { frequency: "daily", countLimit: 367 },
    });
    expect(invalid.ok()).toBe(false);
    const partial = await restGet(request, managerToken, `calendar_events?title=eq.${encodeURIComponent(invalidTitle)}&select=id`);
    expect(await partial.json()).toEqual([]);

    await editedItem.click();
    await edit.getByRole("button", { name: "Устгах", exact: true }).click();
    await expect(edit).toHaveCount(0);
    await employee.page.goto("/calendar");
    await expect(employee.page.getByRole("link", { name: recurringTitle, exact: true }).first()).toBeVisible();
    await expect(employee.page.getByRole("link", { name: `${title} edited`, exact: true })).toHaveCount(0);
  } finally {
    releaseCalendar();
    for (const staff of [employee, manager]) {
      await cleanupMfa(staff.page);
      await staff.context.close();
    }
  }
});

test("project chat delivers notifications and a private attachment that Materials previews and downloads", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const employee = await openStaffPage(browser, USERS.employee);
  let ceo: Awaited<ReturnType<typeof openStaffPage>> | null = null;
  const message = `E2E chat ${Date.now()}`;
  const name = `project-preview-${Date.now()}.png`;
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2QAAAAASUVORK5CYII=", "base64");
  try {
    await manager.page.goto(`/projects/${SEED.projectId}`);
    await manager.page.locator(`a[href="/chats?project=${SEED.projectId}"]`).first().click();
    await expect(manager.page.getByRole("option", { name: new RegExp(SEED.project) })).toHaveAttribute("aria-selected", "true");
    await manager.page.locator('.mementos-chat-attach input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: image });
    await manager.page.getByRole("textbox", { name: "Мессеж" }).fill(message);
    await manager.page.getByRole("button", { name: "Илгээх", exact: true }).click();
    await expect(manager.page.locator(".message-body").getByText(message)).toBeVisible();

    const employeeToken = await sessionToken(employee.page);
    const conversations = await restGet(request, employeeToken, `conversations?project_id=eq.${SEED.projectId}&select=id`);
    const [{ id: conversationId }] = await conversations.json();
    const messages = await restGet(request, employeeToken,
      `messages?conversation_id=eq.${conversationId}&body=eq.${encodeURIComponent(message)}&select=id,created_at`);
    const [{ id: messageId, created_at: createdAt }] = await messages.json();
    const notices = await restGet(request, employeeToken, `notifications?dedup_key=eq.chat:${messageId}&select=url`);
    expect(await notices.json()).toEqual([{ url: `/chats?chat=${conversationId}` }]);
    const cursor = () => restGet(request, employeeToken, `read_cursors?conversation_id=eq.${conversationId}&select=last_read_at`);
    const before = (await (await cursor()).json())[0]?.last_read_at;
    expect(!before || new Date(before) < new Date(createdAt)).toBe(true);
    await employee.page.goto("/notifications");
    await employee.page.locator(`a[href="/chats?chat=${conversationId}"]`).first().click();
    await expect(employee.page.locator(".message-body").getByText(message)).toBeVisible();
    await expect(employee.page.locator(".chat-attachments").getByRole("button", { name, exact: true })).toBeVisible();
    await expect.poll(async () => {
      const value = (await (await cursor()).json())[0]?.last_read_at;
      return value ? new Date(value).getTime() : 0;
    }).toBeGreaterThanOrEqual(new Date(createdAt).getTime());
    await employee.page.reload();
    await expect(employee.page.getByRole("option", { name: new RegExp(SEED.project) })).toHaveAttribute("aria-selected", "true");
    await employee.page.bringToFront();
    const followUp = `${message} follow-up`;
    await manager.page.getByRole("textbox", { name: "Мессеж" }).fill(followUp);
    await manager.page.getByRole("button", { name: "Илгээх", exact: true }).click();
    await expect(employee.page.locator(".message-body").getByText(followUp, { exact: true })).toBeVisible({ timeout: 15_000 });

    await employee.page.goto(`/files?projectId=${SEED.projectId}`);
    const material = employee.page.locator("article.mi-file").filter({ hasText: name });
    await expect(material).toBeVisible();
    await expect(material).toContainText(SEED.project);
    await material.locator("button.mi-file-name").click();
    const preview = employee.page.getByRole("dialog", { name });
    const previewImage = preview.getByRole("img", { name });
    await expect(previewImage).toBeVisible();
    await expect.poll(() => previewImage.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    const downloaded = employee.page.waitForEvent("download");
    await preview.getByRole("button", { name: /^(Download|Татах)$/ }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe(name);
    expect(await readFile(await file.path())).toEqual(image);

    ceo = await openStaffPage(browser, USERS.ceo);
    const restrictedStem = `restricted-${Date.now()}`;
    const restrictedName = `${restrictedStem}.txt`;
    await ceo.page.goto(`/files?projectId=${SEED.restrictedProjectId}`);
    await ceo.page.locator('input[type="file"]').setInputFiles({
      name: restrictedName, mimeType: "text/plain", buffer: Buffer.from("Distinct restricted synthetic attachment"),
    });
    await expect(ceo.page.locator("article.mi-file").filter({ hasText: restrictedName })).toBeVisible({ timeout: 20_000 });
    await expect(ceo.page.locator("article.mi-file").filter({ hasText: restrictedName })).toContainText("E2E Restricted Project");
    const ceoToken = await sessionToken(ceo.page);
    const attachments = await restGet(request, ceoToken,
      `attachments?project_id=eq.${SEED.restrictedProjectId}&name=eq.${encodeURIComponent(restrictedName)}&select=id,storage_path`);
    const [{ id: restrictedAttachmentId, storage_path: path }] = await attachments.json();
    const restrictedChats = await restGet(request, ceoToken, `conversations?project_id=eq.${SEED.restrictedProjectId}&select=id`);
    const [{ id: restrictedConversation }] = await restrictedChats.json();
    const denied = await callRpc(request, employeeToken, "rpc_send_chat_message", {
      p_conversation_id: restrictedConversation, p_body: "Unauthorized synthetic send",
    });
    expect(denied.status()).toBe(403);
    const managerToken = await sessionToken(manager.page);
    for (const token of [managerToken, employeeToken]) {
      const metadata = await restGet(request, token, `attachments?id=eq.${restrictedAttachmentId}&select=id`);
      expect(await metadata.json()).toEqual([]);
      const sign = await request.post(`${SUPABASE_URL}/storage/v1/object/sign/materials/${path.split("/").map(encodeURIComponent).join("/")}`, {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` }, data: { expiresIn: 60 },
      });
      expect(sign.ok()).toBe(false);
    }
  } finally {
    for (const staff of [ceo, employee, manager]) {
      if (!staff) continue;
      await cleanupMfa(staff.page);
      await staff.context.close();
    }
  }
});

test("manager edits equipment metadata and persists reservation drag, resize and cancellation", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const { context, page } = await openStaffPage(browser, USERS.manager);
  const observed = observe(page);
  try {
    await page.goto("/equipment");
    const assetName = `E2E Kit ${Date.now()}`;
    const createAsset = page.locator("form").filter({ has: page.getByRole("button", { name: "Add asset", exact: true }) });
    await createAsset.locator('input[name="name"]').fill(assetName);
    await createAsset.locator('select[name="brand"]').selectOption({ label: SEED.brand });
    await createAsset.locator('input[name="category"]').fill("Video");
    await createAsset.locator('input[name="purpose"]').fill("On-location capture");
    await createAsset.locator('input[name="serial_number"]').fill(`SN-${Date.now()}`);
    await createAsset.locator('input[name="registration_number"]').fill(`REG-${Date.now()}`);
    await createAsset.locator('input[name="value"]').fill("15000.25");
    await createAsset.getByRole("button", { name: "Add asset", exact: true }).click();
    const assetRow = page.locator(".mementos-widget-list form").filter({
      has: page.locator(`input[name="name"][value="${assetName}"]`),
    });
    await expect(assetRow.locator('input[name="value"]')).toHaveValue("15000.25");
    await assetRow.locator('input[name="purpose"]').fill("Updated field purpose");
    await assetRow.getByRole("button", { name: "Save", exact: true }).click();
    await expect(assetRow.locator('input[name="purpose"][value="Updated field purpose"]')).toBeVisible();
    await page.reload();
    await expect(assetRow.locator('input[name="purpose"]')).toHaveValue("Updated field purpose");
    const composer = page.locator("form.toolbar.workspace-form").filter({
      has: page.getByRole("button", { name: "Reserve", exact: true }),
    });
    // The page selects the only eligible project automatically.
    const picker = page.locator("label").filter({ hasText: "Project" }).locator("select").first();
    await expect(picker.or(composer).first()).toBeVisible({ timeout: 20_000 });
    if (await picker.isVisible()) await picker.selectOption({ label: SEED.project });
    await expect(composer).toBeVisible();
    await composer.getByRole("checkbox", { name: assetName, exact: true }).check();

    // A randomized far-future window keeps reruns clear of previous bookings.
    const base = new Date(Date.UTC(2099, 0, 1) + (Date.now() % 365) * 86_400_000);
    const day = base.toISOString().slice(0, 10);
    const time = `${String(1 + (Date.now() % 20)).padStart(2, "0")}:${String(Date.now() % 60).padStart(2, "0")}`;
    const end = new Date(base.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
    await composer.locator('input[name="start"]').fill(`${day}T${time}`);
    await composer.locator('input[name="end"]').fill(`${end}T${time}`);
    await composer.getByRole("button", { name: "Reserve", exact: true }).click();

    const timeline = page.locator("section").filter({ has: page.getByRole("heading", { name: "Booking timeline", exact: true }) });
    await timeline.locator('input[type="date"]').fill(day);
    const lane = timeline.locator(".workspace-reservation-lane").filter({ hasText: assetName });
    const bar = lane.locator("[data-schedule-start]");
    const savedBar = lane.locator("[data-schedule-start]:not([data-pending])");
    await expect(bar).toHaveAttribute("data-schedule-start", day);
    const [track, handle] = await Promise.all([lane.boundingBox(), bar.boundingBox()]);
    if (!track || !handle) throw new Error("Equipment reservation is outside the rendered timeline");
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + track.width / 7, y, { steps: 4 });
    await page.mouse.up();
    const movedDay = new Date(base.getTime() + 86_400_000).toISOString().slice(0, 10);
    await expect(savedBar).toHaveAttribute("data-schedule-start", movedDay);
    const dueHandle = savedBar.locator('[data-date-edge="due"]');
    await dueHandle.focus();
    await dueHandle.press("ArrowRight");
    const resizedEnd = new Date(base.getTime() + 4 * 86_400_000).toISOString().slice(0, 10);
    await expect(savedBar).toHaveAttribute("data-schedule-due", resizedEnd, { timeout: 20_000 });
    await page.reload();
    await timeline.locator('input[type="date"]').fill(day);
    await expect(bar).toHaveAttribute("data-schedule-start", movedDay);
    await expect(bar).toHaveAttribute("data-schedule-due", resizedEnd);

    const activeRow = page
      .locator("div.workspace-history")
      .filter({ hasText: assetName })
      .filter({ has: page.getByRole("button", { name: "Cancel reservation", exact: true }) })
      .first();
    await expect(activeRow).toBeVisible({ timeout: 20_000 });
    await activeRow.getByRole("button", { name: "Cancel reservation", exact: true }).click();

    // History renders YY.MM.DD HH:mm plus the Cancelled badge (not the ISO day key).
    const cancelledRow = page
      .locator("div.workspace-history")
      .filter({ hasText: assetName })
      .filter({ hasText: "Cancelled" })
      .first();
    await expect(cancelledRow).toBeVisible({ timeout: 20_000 });
    await expect(cancelledRow).toContainText(
      `${movedDay.slice(2, 4)}.${movedDay.slice(5, 7)}.${movedDay.slice(8, 10)}`,
    );
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    await page.reload();
    await expect(
      page
        .locator("div.workspace-history")
        .filter({ hasText: assetName })
        .filter({ hasText: "Cancelled" })
        .first(),
    ).toBeVisible({ timeout: 20_000 });

    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "business-equipment", observed);
    await cleanupMfa(page);
    await context.close();
  }
});

test("employee requests a purchase and the manager records, uploads, verifies, and posts it", async ({ browser, request }, testInfo) => {
  test.setTimeout(180_000);
  const item = `E2E Purchase ${Date.now()}`;
  const estimate = 25_000 + (Date.now() % 5_000);
  const actual = estimate + 500;
  let employee: { context: BrowserContext; page: Page } | null = await openStaffPage(browser, USERS.employee);
  const employeeObserved = observe(employee.page);
  let manager: { context: BrowserContext; page: Page } | null = null;
  let ceo: { context: BrowserContext; page: Page } | null = null;
  const managerObserved: ReturnType<typeof observe> = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  const ceoObserved: ReturnType<typeof observe> = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  try {
    // The project-context route renders only purchase requests for the seeded project.
    await employee.page.goto(`/equipment?expenses=${SEED.projectId}`);
    const composer = employee.page.locator("form.toolbar.workspace-form").filter({
      has: employee.page.getByRole("button", { name: "Submit request", exact: true }),
    });
    await expect(composer).toBeVisible({ timeout: 20_000 });
    await composer.locator('input[name="item"]').fill(item);
    await composer.locator('input[name="estimate"]').fill(String(estimate));
    await composer.locator('input[name="reason"]').fill("E2E synthetic purchase request");
    await composer.getByRole("button", { name: "Submit request", exact: true }).click();

    const employeeRow = purchaseRow(employee.page, item);
    await expect(employeeRow).toContainText("Submitted", { timeout: 20_000 });
    expectCleanNetwork(employeeObserved);

    await cleanupMfa(employee.page);
    await employee.context.close();
    employee = null;

    manager = await openStaffPage(browser, USERS.manager);
    Object.assign(managerObserved, observe(manager.page));
    await manager.page.goto(`/equipment?expenses=${SEED.projectId}`);
    const managerRow = purchaseRow(manager.page, item);
    await expect(managerRow).toContainText("Submitted", { timeout: 20_000 });
    // Approved policy: the CEO decides directly, so managers are never offered forwarding.
    await expect(managerRow.getByRole("button", { name: "Forward to CEO", exact: true })).toHaveCount(0);
    await expect(managerRow.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);

    ceo = await openStaffPage(browser, USERS.ceo);
    Object.assign(ceoObserved, observe(ceo.page));
    await ceo.page.goto(`/equipment?expenses=${SEED.projectId}`);
    const ceoRow = purchaseRow(ceo.page, item);
    await expect(ceoRow).toContainText("Submitted", { timeout: 20_000 });
    await ceoRow.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(ceoRow).toContainText("Approved", { timeout: 20_000 });
    expectCleanNetwork(ceoObserved);

    await cleanupMfa(ceo.page);
    await ceo.context.close();
    ceo = null;

    // The manager session stayed open while the CEO approved; reload to pick up
    // the new state and continue the receipt workflow.
    await manager.page.reload();
    const row = purchaseRow(manager.page, item);
    await expect(row).toContainText("Approved", { timeout: 20_000 });
    await row.locator('input[name="actual"]').fill(String(actual));
    await row.locator('input[name="date"]').fill(isoDay(0));
    await row.getByRole("button", { name: "Record purchase", exact: true }).click();
    await expect(row).toContainText("Awaiting receipt", { timeout: 20_000 });

    const upload = row.getByRole("button", { name: "Upload receipt", exact: true });
    await expect(upload).toBeVisible({ timeout: 20_000 });
    await row.locator('input[name="receipt"]').setInputFiles({
      name: "receipt.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"),
    });
    await upload.click();
    await expect(row).toContainText("Recorded", { timeout: 20_000 });

    await row.getByRole("button", { name: "Verify receipt", exact: true }).click();
    await expect(row).toContainText("Verified", { timeout: 20_000 });
    await row.getByRole("button", { name: "Post to ledger", exact: true }).click();
    await expect(row).toContainText("Posted", { timeout: 20_000 });
    await expect(manager.page.locator('[role="alert"]')).toHaveCount(0);

    // The stored receipt is readable through the signed URL the UI builds.
    await row.getByRole("button", { name: "Open receipt", exact: true }).click();
    const receiptLink = row.getByRole("link", { name: "Receipt", exact: true });
    await expect(receiptLink).toBeVisible({ timeout: 20_000 });
    const receiptUrl = await receiptLink.getAttribute("href");
    expect(receiptUrl).toBeTruthy();
    expect(receiptUrl).toContain("/finance-evidence/");
    const receiptResponse = await request.get(receiptUrl as string);
    expect(receiptResponse.status(), await receiptResponse.text()).toBe(200);

    // Authorized persistence: posting creates exactly one expense with the recorded amount.
    const token = await sessionToken(manager.page);
    const workspace = await callRpc(request, token, "rpc_purchase_workspace");
    const { requests } = await workspace.json() as { requests: { id: string; item: string; version: number; receipt_path: string }[] };
    const posted = requests.find((purchase) => purchase.item === item);
    expect(posted?.receipt_path).toBeTruthy();
    const repeatedPost = await callRpc(request, token, "rpc_purchase_transition", {
      p_id: posted!.id, p_version: posted!.version - 1, p_action: "post",
    });
    expect(repeatedPost.ok()).toBe(true);
    expect(await repeatedPost.json()).toMatchObject({ status: "posted", ledger_id: expect.any(String) });
    const ledgerResponse = await restGet(
      request,
      token,
      `ledger_entries?select=kind,amount,note&note=eq.${encodeURIComponent(item)}`,
    );
    expect(ledgerResponse.status(), await ledgerResponse.text()).toBe(200);
    const entries = (await ledgerResponse.json()) as { kind: string; amount: number; note: string }[];
    expect(entries).toEqual([{ kind: "expense", amount: actual, note: item }]);

    employee = await openStaffPage(browser, USERS.employee);
    const employeeToken = await sessionToken(employee.page);
    const ownRequest = await callRpc(request, employeeToken, "rpc_purchase_workspace");
    expect((await ownRequest.json()).requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: posted!.id, status: "posted", receipt_path: null }),
    ]));
    const signDenied = await request.post(`${SUPABASE_URL}/storage/v1/object/sign/finance-evidence/${posted!.receipt_path}`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${employeeToken}` }, data: { expiresIn: 60 },
    });
    expect(signDenied.ok()).toBe(false);
    const materials = await restGet(request, token, `attachments?storage_path=eq.${encodeURIComponent(posted!.receipt_path)}&select=id`);
    expect(await materials.json()).toEqual([]);

    await manager.page.reload();
    await expect(purchaseRow(manager.page, item)).toContainText("Posted", { timeout: 20_000 });

    expectCleanNetwork(managerObserved);
  } finally {
    reportObserved(testInfo, "business-purchase-employee", employeeObserved);
    reportObserved(testInfo, "business-purchase-manager", managerObserved);
    reportObserved(testInfo, "business-purchase-ceo", ceoObserved);
    if (employee) {
      await cleanupMfa(employee.page);
      await employee.context.close();
    }
    if (ceo) {
      await cleanupMfa(ceo.page);
      await ceo.context.close();
    }
    if (manager) {
      await cleanupMfa(manager.page);
      await manager.context.close();
    }
  }
});

test("calendar shows project milestones only and moves one edge at a time", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const employee = await openStaffPage(browser, USERS.employee);
  let original: { start_date: string; due_date: string } | null = null;
  try {
    const token = await sessionToken(manager.page);
    const before = await restGet(request, token, `projects?id=eq.${SEED.projectId}&select=start_date,due_date`);
    original = ((await before.json()) as { start_date: string; due_date: string }[])[0];
    await manager.page.goto("/projects");
    await manager.page.getByRole("button", { name: "Календарь" }).click();
    const startCell = manager.page.locator(`[data-calendar-day="${original.start_date}"]`);
    const mid = new Date(`${original.start_date}T00:00:00Z`);
    mid.setUTCDate(mid.getUTCDate() + 2);
    const midKey = mid.toISOString().slice(0, 10);
    await expect(startCell.locator(`[data-milestone="start"][data-calendar-title="${SEED.project}"]`)).toBeVisible();
    await expect(manager.page.locator(`[data-calendar-day="${midKey}"] [data-calendar-kind="project"][data-calendar-title="${SEED.project}"]`)).toHaveCount(0);

    const chip = startCell.locator(`[data-milestone="start"][data-calendar-title="${SEED.project}"]`);
    // Move start one day earlier (expand). Moving later collides with tasks that
    // inherit the project start via TaskCreateOverlay and trip schedule_conflict.
    const next = new Date(`${original.start_date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() - 1);
    const nextKey = next.toISOString().slice(0, 10);
    const target = manager.page.locator(`[data-calendar-day="${nextKey}"]`);
    // HTML5 DnD can miss once under load; retry until the schedule mutation sticks.
    let last: { start_date: string; due_date: string } | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await chip.dragTo(target, { force: true, targetPosition: { x: 24, y: 12 } });
      const deadline = Date.now() + 8_000;
      while (Date.now() < deadline) {
        const response = await restGet(request, token, `projects?id=eq.${SEED.projectId}&select=start_date,due_date`);
        last = (await response.json())[0] as { start_date: string; due_date: string };
        if (last.start_date === nextKey && last.due_date === original.due_date) break;
        await manager.page.waitForTimeout(250);
      }
      if (last?.start_date === nextKey) break;
    }
    expect(last).toEqual({ start_date: nextKey, due_date: original.due_date });

    await manager.page.goto("/calendar");
    await expect(manager.page.locator(`[data-calendar-day="${midKey}"] [data-calendar-kind="project"][data-calendar-title="${SEED.project}"]`)).toHaveCount(0);
    await expect(manager.page.locator(`[data-calendar-day="${nextKey}"] [data-milestone="start"][data-calendar-title="${SEED.project}"]`)).toBeVisible();
    await employee.page.goto("/calendar");
    const employeeChip = employee.page.locator(`[data-calendar-day="${nextKey}"] [data-milestone="start"][data-calendar-title="${SEED.project}"]`);
    await expect(employeeChip).toHaveAttribute("draggable", "false");
  } finally {
    if (original) {
      const token = await sessionToken(manager.page);
      await callRpc(request, token, "rpc_project_update_schedule", {
        p_project_id: SEED.projectId,
        p_start_date: original.start_date,
        p_due_date: original.due_date,
      });
    }
    await cleanupMfa(manager.page);
    await manager.context.close();
    await cleanupMfa(employee.page);
    await employee.context.close();
  }
});
