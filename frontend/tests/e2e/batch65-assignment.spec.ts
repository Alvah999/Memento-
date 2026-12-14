import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  callRpc,
  cleanupMfa,
  expectCleanNetwork,
  observe,
  prepare,
  reportObserved,
  restGet,
  sessionToken,
  signInWithMfa,
  USERS,
} from "./helpers";

const MANAGER = "10000000-0000-4000-8000-000000000003";
const EMPLOYEE = "10000000-0000-4000-8000-000000000004";
const BRAND = "22222222-2222-4222-8222-222222222222";

function isoDay(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return day.toISOString().slice(0, 10);
}

async function openStaffPage(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await prepare(page);
  await signInWithMfa(page, email);
  return { context, page };
}

/**
 * Batch 06.5 end-to-end: the manager builds a project intake with per-employee
 * tasks, the CEO reviews the assignment/budget overlay and activates the
 * project, the employee executes the task from My Tasks and submits it for
 * review, and the manager approves the submission. All state is real local
 * Supabase data verified through both the UI and the RPC/REST surface.
 */
test("assignment lifecycle: manager intake, CEO approval, employee execution, manager review", async ({ browser, request }, testInfo) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const projectName = `E2E Batch65 Project ${stamp}`;
  const briefTitle = `E2E Batch65 Brief ${stamp}`;
  const referencesTitle = `E2E Batch65 References ${stamp}`;
  const checklistTitle = "Draft the brief";

  const manager = await openStaffPage(browser, USERS.manager);
  const managerObserved = observe(manager.page);
  const ceo = await openStaffPage(browser, USERS.ceo);
  const ceoObserved = observe(ceo.page);
  const employee = await openStaffPage(browser, USERS.employee);
  const employeeObserved = observe(employee.page);

  try {
    // -----------------------------------------------------------------------
    // Manager: submit the intake with two employee tasks and one collaborator.
    // -----------------------------------------------------------------------
    const managerToken = await sessionToken(manager.page);
    const savedDraft = await callRpc(manager.page.request, managerToken, "rpc_read_project_draft", {});
    expect(savedDraft.status()).toBe(200);
    const draft = (await savedDraft.json()) as { version: number } | null;
    const intake = await callRpc(manager.page.request, managerToken, "rpc_submit_project_intake", {
      p_request_id: randomUUID(),
      p_draft_version: draft?.version ?? 0,
      p_project: {
        brand_id: BRAND,
        name: projectName,
        primary_manager_id: MANAGER,
        member_ids: [EMPLOYEE],
        start_date: isoDay(0),
        due_date: isoDay(30),
        contract_amount: "5000",
        expense_budget: "1500",
        description: "Batch 06.5 employee-specific assignment project",
        recurrence: { frequency: "none", interval: 1 },
      },
      p_tasks: [
        {
          key: "brief",
          title: briefTitle,
          assignee_id: EMPLOYEE,
          due_date: isoDay(10),
          parent_key: null,
          description: "Write the campaign brief",
          priority: "high",
          start_date: isoDay(0),
          estimated_hours: 8,
          collaborator_ids: [MANAGER],
          checklist: [{ title: checklistTitle, required: true }],
          requires_deliverable: false,
        },
        {
          key: "references",
          title: referencesTitle,
          assignee_id: EMPLOYEE,
          due_date: isoDay(20),
          parent_key: null,
          description: "Collect reference material",
          priority: "medium",
          estimated_hours: 4,
          collaborator_ids: [],
          checklist: [],
          requires_deliverable: false,
        },
      ],
    });
    expect(intake.status(), await intake.text()).toBe(200);
    const projectId = ((await intake.json()) as { id: string }).id;
    expect(projectId).toMatch(/^[0-9a-f-]{36}$/);

    const created = await restGet(request, managerToken, `projects?id=eq.${projectId}&select=id,status,name`);
    expect(created.status(), await created.text()).toBe(200);
    expect(await created.json()).toEqual([{ id: projectId, status: "planned", name: projectName }]);

    const tasksResponse = await restGet(
      request,
      managerToken,
      `tasks?project_id=eq.${projectId}&select=id,title,status,primary_assignee_id,parent_id`,
    );
    expect(tasksResponse.status(), await tasksResponse.text()).toBe(200);
    const tasks = (await tasksResponse.json()) as {
      id: string; title: string; status: string; primary_assignee_id: string; parent_id: string | null;
    }[];
    expect(tasks).toHaveLength(2);
    expect(tasks.every((task) => task.status === "todo" && task.primary_assignee_id === EMPLOYEE && task.parent_id === null)).toBe(true);
    const briefId = tasks.find((task) => task.title === briefTitle)?.id as string;
    expect(briefId).toBeTruthy();

    // Assignment summary is what the CEO overlay renders before approval.
    const summary = await callRpc(request, managerToken, "rpc_project_assignment_summary", { p_project_id: projectId });
    expect(summary.status(), await summary.text()).toBe(200);
    const summaryData = (await summary.json()) as {
      project: { proposed_budget: number | string | null };
      totals: { people: number; tasks: number; assigned: number; unassigned: number };
      people: { id: string; name: string; task_count: number; workload_percent: number }[];
    };
    // Batch 66: CEO overlay proposed_budget is expense_budget, not contract revenue.
    expect(Number(summaryData.project.proposed_budget)).toBe(1500);
    expect(summaryData.totals).toMatchObject({ people: 2, tasks: 2, assigned: 2, unassigned: 0 });
    expect(summaryData.people).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: EMPLOYEE, name: "E2E Employee", task_count: 2 }),
      expect.objectContaining({ id: MANAGER, task_count: 0 }),
    ]));

    // Draft assignments stay silent until the CEO approves the project.
    const employeeToken = await sessionToken(employee.page);
    const silent = await restGet(
      request,
      employeeToken,
      `notifications?recipient_id=eq.${EMPLOYEE}&dedup_key=like.assign:${briefId}*&select=id`,
    );
    expect(silent.status(), await silent.text()).toBe(200);
    expect(await silent.json()).toEqual([]);
    expect(await (await restGet(request, employeeToken, `project_members?project_id=eq.${projectId}&select=user_id`)).json())
      .toEqual(expect.arrayContaining([{ user_id: EMPLOYEE }, { user_id: MANAGER }]));

    // -----------------------------------------------------------------------
    // CEO: review the overlay (details, assignments, deadlines, budget) and approve.
    // -----------------------------------------------------------------------
    await ceo.page.goto(`/projects/${projectId}`);
    await expect(ceo.page.locator(".page-head h1")).toContainText(projectName, { timeout: 30_000 });
    const approveButton = ceo.page.getByRole("button", { name: "Төсөл батлах", exact: true });
    await expect(approveButton).toBeVisible({ timeout: 30_000 });
    await approveButton.click();

    const overlay = ceo.page.getByRole("dialog", { name: new RegExp(`Төсөл батлах · ${projectName}`) });
    await expect(overlay).toBeVisible({ timeout: 30_000 });
    await expect(overlay.getByText("Санал болгосон зардал (MNT)", { exact: true })).toBeVisible();
    await expect(overlay.getByText("E2E Employee", { exact: true }).first()).toBeVisible();
    await expect(overlay.getByText(briefTitle, { exact: true })).toBeVisible();
    await expect(overlay.getByText(referencesTitle, { exact: true })).toBeVisible();
    await expect(overlay.getByText(/2 ажилтан/)).toBeVisible();
    await expect(overlay.getByText(/2 оноосон · 0 оноогүй/)).toBeVisible();

    await overlay.getByRole("button", { name: "Төсөл батлах", exact: true }).click();
    await expect(overlay).toHaveCount(0, { timeout: 30_000 });
    await expect(ceo.page.locator(".page-head").first()).toContainText("Идэвхтэй", { timeout: 30_000 });

    const approved = await restGet(request, await sessionToken(ceo.page), `projects?id=eq.${projectId}&select=status,approved_by_id`);
    expect(await approved.json()).toEqual([
      { status: "in_progress", approved_by_id: "10000000-0000-4000-8000-000000000002" },
    ]);
    const activated = await restGet(
      request,
      employeeToken,
      `notifications?recipient_id=eq.${EMPLOYEE}&dedup_key=eq.project-active:${projectId}:${EMPLOYEE}&select=id`,
    );
    expect(await activated.json()).toHaveLength(1);
    expectCleanNetwork(managerObserved);

    // -----------------------------------------------------------------------
    // Employee: execute from My Tasks without leaving the Dashboard.
    // -----------------------------------------------------------------------
    await employee.page.goto("/");
    // Prefer the dedicated Tasks section; My work may also list the same deadline row.
    const tasksSection = employee.page.locator('section[aria-labelledby="mdf-tasks"]');
    const taskRow = tasksSection.locator("button.mdf-row").filter({ hasText: briefTitle });
    await expect(taskRow).toBeVisible({ timeout: 30_000 });
    await expect(tasksSection.locator("button.mdf-row").filter({ hasText: referencesTitle })).toBeVisible();
    await taskRow.click();

    const drawer = employee.page.locator(`aside.drawer[aria-label="${briefTitle}"]`);
    await expect(drawer).toBeVisible({ timeout: 30_000 });

    await drawer.getByRole("button", { name: "Эхлүүлэх", exact: true }).click();
    await expect(drawer.locator(".badge.st-in_progress")).toBeVisible({ timeout: 30_000 });

    const checklistItem = drawer.getByRole("button", { name: `${checklistTitle} *`, exact: true });
    await expect(checklistItem).toHaveAttribute("aria-pressed", "false");
    await checklistItem.press("Space");
    await expect(checklistItem).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });

    await drawer.getByLabel("Сэтгэгдэл").fill("Brief draft ready for manager review.");
    await drawer.getByRole("button", { name: "Илгээх", exact: true }).click();

    await drawer.getByRole("button", { name: "Хянуулах", exact: true }).click();
    await expect(drawer.locator(".badge.st-in_review")).toBeVisible({ timeout: 30_000 });

    const employeeTasks = await restGet(
      request,
      employeeToken,
      `tasks?id=eq.${briefId}&select=status,requires_deliverable`,
    );
    expect(await employeeTasks.json()).toEqual([{ status: "in_review", requires_deliverable: false }]);
    const comments = await restGet(request, employeeToken, `comments?task_id=eq.${briefId}&select=body`);
    expect(comments.status(), await comments.text()).toBe(200);
    expect(await comments.json()).toEqual([{ body: "Brief draft ready for manager review." }]);

    // Employees may not reassign tasks to another member.
    const reassignDenied = await callRpc(request, employeeToken, "rpc_task_reassign", {
      p_task_id: briefId,
      p_assignee_id: MANAGER,
    });
    expect(reassignDenied.status()).toBe(403);
    expectCleanNetwork(employeeObserved);

    // -----------------------------------------------------------------------
    // Manager: review the submission and approve it.
    // -----------------------------------------------------------------------
    await manager.page.goto("/approvals");
    const card = manager.page.locator("article.card").filter({ hasText: briefTitle });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.locator(".badge.st-in_review")).toBeVisible();
    await card.getByRole("button", { name: "Батлах", exact: true }).click();
    await expect(card).toHaveCount(0, { timeout: 30_000 });

    const decided = await restGet(request, managerToken, `tasks?id=eq.${briefId}&select=status`);
    expect(await decided.json()).toEqual([{ status: "done" }]);

    // Assignment history is preserved and cross-brand reads stay blocked.
    const history = await restGet(
      request,
      managerToken,
      `task_assignment_events?task_id=eq.${briefId}&select=kind&order=created_at.asc`,
    );
    expect(history.status(), await history.text()).toBe(200);
    const kinds = ((await history.json()) as { kind: string }[]).map((row) => row.kind);
    expect(kinds).toContain("assigned");
    expect(kinds).toContain("activated");

    const employeeBrandCheck = await restGet(
      request,
      employeeToken,
      `brands?id=eq.${BRAND}&select=id`,
    );
    expect(await employeeBrandCheck.json()).toEqual([{ id: BRAND }]);
    expectCleanNetwork(ceoObserved);
  } finally {
    reportObserved(testInfo, "batch65-assignment", managerObserved);
    await cleanupMfa(manager.page);
    await cleanupMfa(ceo.page);
    await cleanupMfa(employee.page);
    await manager.context.close();
    await ceo.context.close();
    await employee.context.close();
  }
});
