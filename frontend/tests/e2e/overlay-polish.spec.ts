/**
 * Overlay redesign proof: four create/edit popups + desktop/390 shots.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { cleanupMfa, prepare, SEED, signInWithMfa, USERS } from "./helpers";

const SHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../docs/MEMENTOS_Overlay_Polish/shots",
);

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), fullPage: false });
}

async function goStaff(page: Page, route: string) {
  await page.goto(route);
  await expect(page.locator("aside.side")).toBeVisible({ timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

test("overlay redesign: four popups before/after layout markers", async ({ page }) => {
  test.setTimeout(180_000);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.manager);

    // 1) Project create — pc-compose card
    await goStaff(page, "/projects");
    await page.setViewportSize({ width: 1440, height: 900 });
    const addProject = page.getByRole("button", { name: /төсөл нэмэх|add project|нэмэх/i }).first();
    await expect(addProject).toBeVisible({ timeout: 15_000 });
    await addProject.click();
    const projectCreate = page.locator(".modal:has(.pc-compose)");
    await expect(projectCreate).toBeVisible({ timeout: 10_000 });
    await expect(projectCreate.locator(".pc-properties")).toBeVisible();
    await expect(projectCreate.locator(".op-draft-title")).toBeVisible();
    await expect(projectCreate.locator(".modal-close")).toBeVisible();
    await shot(page, "01-project-create-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "01-project-create-390");
    await page.setViewportSize({ width: 1440, height: 900 });
    await projectCreate.locator(".modal-close").click();
    await expect(projectCreate).toBeHidden({ timeout: 5_000 });

    // 2) Project detail overlay — op-project-detail + op-document
    await expect(page.getByText(SEED.project).first()).toBeVisible({ timeout: 20_000 });
    await page.getByText(SEED.project).first().click();
    const projectDetail = page.locator(".workspace-overlay-card:has(.op-project-detail)");
    await expect(projectDetail).toBeVisible({ timeout: 15_000 });
    await expect(projectDetail.locator(".op-document")).toBeVisible();
    await expect(projectDetail.locator(".wd-properties")).toBeVisible();
    await expect(projectDetail.locator(".workspace-overlay-close")).toBeVisible();
    await expect(projectDetail.locator("h2", { hasText: "Тойм" })).toHaveCount(0);
    await shot(page, "02-project-detail-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "02-project-detail-390");
    await page.setViewportSize({ width: 1440, height: 900 });
    await projectDetail.locator(".workspace-overlay-close").click();
    await expect(projectDetail).toBeHidden({ timeout: 5_000 });

    // 3) Task create — op-document in workspace overlay
    await goStaff(page, "/tasks");
    const addTask = page.getByRole("button", { name: /даалгавар нэмэх|add task|нэмэх/i }).first();
    await expect(addTask).toBeVisible({ timeout: 15_000 });
    await addTask.click();
    const taskCreate = page.locator(".workspace-overlay-card:has(.op-document)");
    await expect(taskCreate).toBeVisible({ timeout: 10_000 });
    await expect(taskCreate.locator(".wd-properties")).toBeVisible();
    await expect(taskCreate.locator(".op-type-mark")).toBeVisible();
    await expect(taskCreate.locator(".workspace-overlay-close")).toBeVisible();
    await shot(page, "03-task-create-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "03-task-create-390");
    await page.setViewportSize({ width: 1440, height: 900 });
    await taskCreate.locator(".workspace-overlay-close").click();
    await expect(taskCreate).toBeHidden({ timeout: 5_000 });

    // 4) Task detail — centered op-task-detail card
    await page.getByText(SEED.task).first().click();
    const taskDetail = page.locator(".drawer.op-task-detail");
    await expect(taskDetail).toBeVisible({ timeout: 15_000 });
    await expect(taskDetail.locator(".op-document")).toBeVisible();
    await expect(taskDetail.locator(".wd-properties")).toBeVisible();
    await expect(taskDetail.locator(".op-task-close")).toBeVisible();
    const box = await taskDetail.boundingBox();
    expect(box).toBeTruthy();
    if (box) {
      expect(box.width).toBeGreaterThan(320);
      expect(box.width).toBeLessThanOrEqual(720);
    }
    await shot(page, "04-task-detail-desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "04-task-detail-390");
    await page.setViewportSize({ width: 1440, height: 900 });
    await taskDetail.locator(".op-task-close").click();
    await expect(taskDetail).toBeHidden({ timeout: 5_000 });
  } finally {
    await cleanupMfa(USERS.manager).catch(() => undefined);
  }
});
