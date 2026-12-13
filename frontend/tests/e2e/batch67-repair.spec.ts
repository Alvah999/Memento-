/**
 * Batch 06.7 final functional & visual repair probe.
 * Real localhost:5173 + seeded synthetic staff. Captures desktop + 390px shots.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import {
  cleanupMfa,
  observe,
  prepare,
  reportObserved,
  SEED,
  signInWithMfa,
  USERS,
} from "./helpers";

const SHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../docs/batch67-shots",
);

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SHOT_DIR, `${name}.png`),
    fullPage: true,
  });
}

async function goStaff(page: Page, route: string) {
  await page.goto(route);
  await expect(page.locator("aside.side")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

test("manager: Projects / Tasks / Dashboard interactions + screenshots", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.manager);

    // --- Dashboard ---
    await goStaff(page, "/");
    await expect(page.locator("h1").first()).toBeVisible();
    await shot(page, "01-manager-dashboard-desktop");
    // Stats / my tasks surface should render without blocking on attendance.
    const dashAlert = page.locator('[role="alert"]');
    const alertText = (await dashAlert.count()) ? await dashAlert.first().innerText() : "";
    // Attendance may warn; must not blank the rest of the dashboard.
    await expect(page.locator(".page, .mementos-dashboard, main").first()).toBeVisible();
    if (alertText && /fatal|cannot read|undefined/i.test(alertText)) {
      throw new Error(`Dashboard fatal alert: ${alertText}`);
    }

    // --- Projects list ---
    await goStaff(page, "/projects");
    await expect(page.getByText(SEED.project).first()).toBeVisible({ timeout: 20_000 });
    await shot(page, "02-manager-projects-list-desktop");

    // Open create/intake if available
    const addProject = page.getByRole("button", { name: /төсөл|project|нэмэх|add/i }).first();
    if (await addProject.isVisible().catch(() => false)) {
      await addProject.click();
      const dialog = page.locator(".modal, [role='dialog'], .mementos-intake, .project-intake").first();
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      // Sticky header / close control
      const close = dialog.locator('button[aria-label*="close" i], button:has-text("×"), .modal-close, button.icon-close').first();
      await shot(page, "03-manager-project-intake-desktop");
      if (await close.isVisible().catch(() => false)) {
        await close.click();
      } else {
        await page.keyboard.press("Escape");
      }
    }

    // Kanban view
    const kanbanTab = page.getByRole("button", { name: /канбан|kanban/i }).or(page.locator('[aria-label*="Kanban" i], button:has(svg)').filter({ hasText: /канбан|kanban/i }));
    const kanbanBtn = page.locator('button[title*="Канбан" i], button[aria-label*="Канбан" i], button:has-text("Канбан"), button:has-text("Kanban")').first();
    if (await kanbanBtn.isVisible().catch(() => false)) {
      await kanbanBtn.click();
      await expect(page.locator('[data-board="unified"], .mementos-project-kanban').first()).toBeVisible({ timeout: 15_000 });
      await shot(page, "04-manager-projects-kanban-desktop");

      // Attempt drag of a card if present
      const card = page.locator(".mementos-project-kanban [draggable='true'], .mementos-board-card, .kanban-card").first();
      const columns = page.locator(".mementos-project-kanban .kanban-column, .mementos-board-column, [data-column]");
      if ((await card.count()) && (await columns.count()) >= 2) {
        const box = await card.boundingBox();
        const target = await columns.nth(1).boundingBox();
        if (box && target) {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          await page.mouse.move(target.x + target.width / 2, target.y + 40, { steps: 8 });
          await page.mouse.up();
          await page.waitForTimeout(400);
          await shot(page, "05-manager-kanban-after-drag-desktop");
        }
      }
    }

    // Open seed project detail for inline edit cues
    await page.getByText(SEED.project).first().click();
    await page.waitForTimeout(500);
    await shot(page, "06-manager-project-detail-desktop");

    // --- Tasks ---
    await goStaff(page, "/tasks");
    await expect(page.locator("h1").first()).toBeVisible();
    await shot(page, "07-manager-tasks-desktop");
    const addTask = page.getByRole("button", { name: /даалгавар|task|нэмэх|add/i }).first();
    if (await addTask.isVisible().catch(() => false)) {
      await addTask.click();
      await page.waitForTimeout(400);
      await shot(page, "08-manager-task-create-desktop");
      await page.keyboard.press("Escape");
    }

    // Mobile 390px — Dashboard / Projects / Tasks
    await page.setViewportSize({ width: 390, height: 844 });
    await goStaff(page, "/");
    await shot(page, "09-manager-dashboard-390");
    await goStaff(page, "/projects");
    await shot(page, "10-manager-projects-390");
    await goStaff(page, "/tasks");
    await shot(page, "11-manager-tasks-390");

    // Soft network: allow attendance inactive / known 4xx on unused modules
    const fatal = observed.pageErrors.filter((e) => !/ResizeObserver|favicon/i.test(e));
    expect(fatal, JSON.stringify(fatal)).toEqual([]);
  } finally {
    reportObserved(testInfo, "manager-b67", observed);
    await cleanupMfa(page);
  }
});

test("ceo: approvals surfaces + screenshots", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.ceo);
    await goStaff(page, "/");
    await shot(page, "12-ceo-dashboard-desktop");
    await goStaff(page, "/projects");
    await shot(page, "13-ceo-projects-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await goStaff(page, "/");
    await shot(page, "14-ceo-dashboard-390");
  } finally {
    reportObserved(testInfo, "ceo-b67", observed);
    await cleanupMfa(page);
  }
});

test("employee: my tasks + create self task path", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.employee);
    await goStaff(page, "/");
    await shot(page, "15-employee-dashboard-desktop");
    await goStaff(page, "/tasks");
    await shot(page, "16-employee-tasks-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await goStaff(page, "/tasks");
    await shot(page, "17-employee-tasks-390");
  } finally {
    reportObserved(testInfo, "employee-b67", observed);
    await cleanupMfa(page);
  }
});

test("super_admin: inherits staff surfaces", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const observed = observe(page);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.superAdmin);
    await goStaff(page, "/");
    await shot(page, "18-sa-dashboard-desktop");
    await goStaff(page, "/projects");
    await shot(page, "19-sa-projects-desktop");
    await goStaff(page, "/tasks");
    await shot(page, "20-sa-tasks-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await goStaff(page, "/projects");
    await shot(page, "21-sa-projects-390");
  } finally {
    reportObserved(testInfo, "sa-b67", observed);
    await cleanupMfa(page);
  }
});
