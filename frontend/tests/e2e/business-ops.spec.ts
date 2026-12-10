import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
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

function digits(text: string | null): number {
  return Number((text || "").replace(/[^\d]/g, "") || "0");
}

async function openStaffPage(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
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

test("manager records an expense and the ledger entry persists after reload", async ({ browser, request }, testInfo) => {
  test.setTimeout(120_000);
  const { context, page } = await openStaffPage(browser, USERS.manager);
  const observed = observe(page);
  try {
    await page.goto("/finance");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });

    const form = page.locator("form.card").filter({ has: page.locator('input[name="category"]') });
    await expect(form).toBeVisible({ timeout: 20_000 });
    await expect(form.locator('select[name="project"] option').filter({ hasText: SEED.project })).toHaveCount(1);
    await form.locator('select[name="project"]').selectOption({ label: SEED.project });

    const row = page.locator("tbody tr").filter({ hasText: SEED.project }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    const expenseCell = row.locator("td").nth(4);
    const before = digits(await expenseCell.textContent());

    const amount = 1_000 + (Date.now() % 9_000);
    const note = `E2E expense ${amount} ${Date.now()}`;
    await form.locator('input[name="amount"]').fill(String(amount));
    await form.locator('input[name="date"]').fill(isoDay(0));
    await form.locator('input[name="note"]').fill(note);
    await form.getByRole("button", { name: "Бүртгэх", exact: true }).click();

    await expect.poll(async () => digits(await expenseCell.textContent()), { timeout: 20_000 })
      .toBe(before + amount);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    const token = await sessionToken(page);
    const ledgerResponse = await restGet(
      request,
      token,
      `ledger_entries?select=kind,amount,note&note=eq.${encodeURIComponent(note)}`,
    );
    expect(ledgerResponse.status(), await ledgerResponse.text()).toBe(200);
    const entries = (await ledgerResponse.json()) as { kind: string; amount: number; note: string }[];
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("expense");
    expect(Number(entries[0].amount)).toBe(amount);
    expect(entries[0].note).toBe(note);

    // Authorized persistence: the aggregate is rebuilt from the saved ledger row.
    await page.reload();
    const reloadedRow = page.locator("tbody tr").filter({ hasText: SEED.project }).first();
    await expect(reloadedRow).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => digits(await reloadedRow.locator("td").nth(4).textContent()), { timeout: 20_000 })
      .toBe(before + amount);

    expectCleanNetwork(observed);
  } finally {
    reportObserved(testInfo, "business-finance", observed);
    await cleanupMfa(page);
    await context.close();
  }
});

test("manager creates a project, CEO approves it, and the new status is authorized and persisted", async ({ browser, request }, testInfo) => {
  test.setTimeout(120_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const managerObserved = observe(manager.page);
  const projectName = `E2E Project ${Date.now()}`;
  let ceo: { context: BrowserContext; page: Page } | null = null;
  const ceoObserved: ReturnType<typeof observe> = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  try {
    // A previous interrupted run may have left a submitted draft with a spent
    // request_id. Start from a fresh, empty server draft so this run is clean.
    const token = await sessionToken(manager.page);
    const readResponse = await callRpc(manager.page.request, token, "rpc_read_project_draft");
    const readText = await readResponse.text();
    expect(readResponse.status(), readText).toBe(200);
    const record = readText ? (JSON.parse(readText) as { version?: number } | null) : null;
    const freshDraft = {
      request_id: randomUUID(),
      brand_id: "",
      name: "",
      primary_manager_id: "",
      member_ids: [],
      start_date: "",
      due_date: "",
      contract_amount: "",
      description: "",
      recurrence: { frequency: "none", interval: 1 },
      tasks: [],
    };
    const saveResponse = await callRpc(manager.page.request, token, "rpc_save_project_draft", {
      p_payload: freshDraft,
      p_version: record?.version ?? 0,
    });
    expect(saveResponse.status(), await saveResponse.text()).toBe(200);

    await manager.page.goto("/projects");
    await manager.page.getByRole("button", { name: "+ Төсөл", exact: true }).click();
    const dialog = manager.page.getByRole("dialog", { name: "+ Төсөл" });
    await expect(dialog).toBeVisible({ timeout: 20_000 });

    await dialog.locator('select[name="brand_id"]').selectOption({ label: SEED.brand });
    await dialog.locator('input[name="name"]').fill(projectName);
    await dialog.locator('input[name="start_date"]').fill(isoDay(0));
    await dialog.locator('input[name="due_date"]').fill(isoDay(14));
    // No task rows were requested for this project.
    const removeRows = dialog.getByRole("button", { name: "Remove row" });
    for (let remaining = await removeRows.count(); remaining > 0; remaining = await removeRows.count()) {
      await removeRows.first().click();
    }
    const save = dialog.getByRole("button", { name: "Хадгалах", exact: true });
    await expect(save).toBeEnabled({ timeout: 20_000 });
    await save.click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });

    await expect(
      manager.page.getByRole("link", { name: projectName, exact: true }).first(),
    ).toBeVisible({ timeout: 20_000 });
    expectCleanNetwork(managerObserved);

    // Close the creator session before the approver signs in.
    await cleanupMfa(manager.page);
    await manager.context.close();

    ceo = await openStaffPage(browser, USERS.ceo);
    Object.assign(ceoObserved, observe(ceo.page));
    await ceo.page.goto("/projects");
    await ceo.page.locator('input[aria-label="Төсөл хайх"]').fill(projectName);
    const link = ceo.page.getByRole("link", { name: projectName, exact: true }).first();
    await expect(link).toBeVisible({ timeout: 20_000 });
    await link.click();
    await expect(ceo.page).toHaveURL(/\/projects\/[0-9a-f-]{36}/);
    const projectId = new URL(ceo.page.url()).pathname.split("/").pop() as string;
    const head = ceo.page.locator(".page-head").first();
    await expect(head.locator("h1")).toContainText(projectName, { timeout: 20_000 });
    await expect(head).toContainText("Хүлээгдэж буй");

    const approve = ceo.page.getByRole("button", { name: "Төсөл батлах", exact: true });
    await expect(approve).toBeVisible({ timeout: 20_000 });
    await approve.click();
    await expect(head).toContainText("Идэвхтэй", { timeout: 20_000 });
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

    expectCleanNetwork(ceoObserved);
  } finally {
    reportObserved(testInfo, "business-project-manager", managerObserved);
    reportObserved(testInfo, "business-project-ceo", ceoObserved);
    if (ceo) {
      await cleanupMfa(ceo.page);
      await ceo.context.close();
    } else if (manager.context) {
      await cleanupMfa(manager.page);
    }
  }
});

test("manager assigns a task and the employee starts and submits it for review", async ({ browser, request }, testInfo) => {
  test.setTimeout(120_000);
  const manager = await openStaffPage(browser, USERS.manager);
  const managerObserved = observe(manager.page);
  const title = `E2E Task ${Date.now()}`;
  let employee: { context: BrowserContext; page: Page } | null = null;
  const employeeObserved: ReturnType<typeof observe> = { consoleErrors: [], pageErrors: [], httpErrors: [] };
  try {
    await manager.page.goto("/tasks");
    await manager.page.getByRole("button", { name: "+ Даалгавар", exact: true }).click();
    const dialog = manager.page.getByRole("dialog", { name: "+ Даалгавар" });
    await expect(dialog).toBeVisible({ timeout: 20_000 });

    const projectSelect = dialog.locator('select[name="project_id"]');
    await expect(projectSelect.locator("option").filter({ hasText: SEED.project })).toHaveCount(1);
    await projectSelect.selectOption({ label: SEED.project });

    const assigneeSelect = dialog.locator('select[name="primary_assignee_id"]');
    await expect(assigneeSelect.locator("option").filter({ hasText: "E2E Employee" })).toHaveCount(1, {
      timeout: 20_000,
    });
    await assigneeSelect.selectOption({ label: "E2E Employee" });
    await dialog.locator('input[name="title"]').fill(title);
    await dialog.locator('input[name="due_date"]').fill(isoDay(7));
    await dialog.getByRole("button", { name: "Хадгалах", exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(
      manager.page.locator("button.task-card").filter({ hasText: title }).first(),
    ).toBeVisible({ timeout: 20_000 });
    expectCleanNetwork(managerObserved);

    await cleanupMfa(manager.page);
    await manager.context.close();

    employee = await openStaffPage(browser, USERS.employee);
    Object.assign(employeeObserved, observe(employee.page));
    await employee.page.goto("/tasks");
    const card = employee.page.locator("button.task-card").filter({ hasText: title }).first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.click();

    const drawer = employee.page.locator("aside.drawer").filter({ hasText: title });
    await expect(drawer).toBeVisible({ timeout: 20_000 });
    const taskId = new URL(employee.page.url()).searchParams.get("task");
    expect(taskId).toBeTruthy();

    await drawer.getByRole("button", { name: "Эхлүүлэх", exact: true }).click();
    await expect(drawer.getByRole("button", { name: "Хянуулах", exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await drawer.getByRole("button", { name: "Хянуулах", exact: true }).click();
    await expect(drawer).toContainText("Хянагдаж буй", { timeout: 20_000 });
    await expect(drawer.getByRole("button", { name: "Хянуулах", exact: true })).toHaveCount(0);

    // Authorized read proves the submit actually moved the persisted row.
    const employeeToken = await sessionToken(employee.page);
    const taskResponse = await restGet(
      request,
      employeeToken,
      `tasks?id=eq.${taskId}&select=id,status,title`,
    );
    expect(taskResponse.status(), await taskResponse.text()).toBe(200);
    const tasks = (await taskResponse.json()) as { id: string; status: string; title: string }[];
    expect(tasks).toEqual([{ id: taskId, status: "in_review", title }]);

    expectCleanNetwork(employeeObserved);
  } finally {
    reportObserved(testInfo, "business-task-manager", managerObserved);
    reportObserved(testInfo, "business-task-employee", employeeObserved);
    if (employee) {
      await cleanupMfa(employee.page);
      await employee.context.close();
    } else if (manager.context) {
      await cleanupMfa(manager.page);
    }
  }
});

test("manager books equipment, cancels the reservation, and the cancellation persists", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const { context, page } = await openStaffPage(browser, USERS.manager);
  const observed = observe(page);
  try {
    await page.goto("/equipment");
    // The picker only renders when more than one project is visible, and the
    // wrapping label owns the select, so match the label rather than its text.
    const picker = page.locator("label").filter({ hasText: "Project" }).locator("select").first();
    await expect(picker).toBeVisible({ timeout: 20_000 });
    await picker.selectOption({ label: SEED.project });

    const composer = page.locator("form.toolbar.workspace-form").filter({
      has: page.getByRole("button", { name: "Reserve", exact: true }),
    });
    await expect(composer).toBeVisible({ timeout: 20_000 });
    await composer.getByRole("checkbox", { name: SEED.equipment }).check();

    // A randomized far-future window keeps reruns clear of previous bookings.
    const base = new Date(Date.UTC(2099, 0, 1) + (Date.now() % 365) * 86_400_000);
    const day = base.toISOString().slice(0, 10);
    const time = `${String(1 + (Date.now() % 20)).padStart(2, "0")}:${String(Date.now() % 60).padStart(2, "0")}`;
    const end = new Date(base.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
    await composer.locator('input[name="start"]').fill(`${day}T${time}`);
    await composer.locator('input[name="end"]').fill(`${end}T${time}`);
    await composer.getByRole("button", { name: "Reserve", exact: true }).click();

    const activeRow = page
      .locator("div.workspace-history")
      .filter({ hasText: SEED.equipment })
      .filter({ has: page.getByRole("button", { name: "Cancel reservation", exact: true }) })
      .first();
    await expect(activeRow).toBeVisible({ timeout: 20_000 });
    await activeRow.getByRole("button", { name: "Cancel reservation", exact: true }).click();

    const cancelledRow = page
      .locator("div.workspace-history")
      .filter({ hasText: SEED.equipment })
      .filter({ hasText: day })
      .filter({ hasText: "Cancelled" })
      .first();
    await expect(cancelledRow).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    await page.reload();
    await expect(
      page
        .locator("div.workspace-history")
        .filter({ hasText: SEED.equipment })
        .filter({ hasText: day })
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
    await managerRow.getByRole("button", { name: "Forward to CEO", exact: true }).click();
    await expect(managerRow).toContainText("Forwarded", { timeout: 20_000 });

    ceo = await openStaffPage(browser, USERS.ceo);
    Object.assign(ceoObserved, observe(ceo.page));
    await ceo.page.goto(`/equipment?expenses=${SEED.projectId}`);
    const ceoRow = purchaseRow(ceo.page, item);
    await expect(ceoRow).toContainText("Forwarded", { timeout: 20_000 });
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
    const ledgerResponse = await restGet(
      request,
      token,
      `ledger_entries?select=kind,amount,note&note=eq.${encodeURIComponent(item)}`,
    );
    expect(ledgerResponse.status(), await ledgerResponse.text()).toBe(200);
    const entries = (await ledgerResponse.json()) as { kind: string; amount: number; note: string }[];
    expect(entries).toEqual([{ kind: "expense", amount: actual, note: item }]);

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
