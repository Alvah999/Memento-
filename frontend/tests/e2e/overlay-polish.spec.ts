/**
 * Overlay redesign proof: four create/edit popups + layout markers.
 * Locale is English via prepare(); selectors must match EN labels.
 */
import { expect, test } from "@playwright/test";
import { cleanupMfa, prepare, SEED, signInWithMfa, USERS } from "./helpers";

async function goStaff(page: Parameters<typeof signInWithMfa>[0], route: string) {
  await page.goto(route);
  await expect(page.locator("aside.side")).toBeVisible({ timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

test("overlay redesign: four popups layout markers", async ({ page }) => {
  test.setTimeout(180_000);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.manager);
    await page.setViewportSize({ width: 1440, height: 900 });

    await goStaff(page, "/projects");
    await page.getByRole("button", { name: /^\+\s*(Project|Төсөл)$/ }).click();
    const projectCreate = page.locator(".modal:has(.pc-compose)");
    await expect(projectCreate).toBeVisible({ timeout: 10_000 });
    await expect(projectCreate.locator(".pc-properties")).toBeVisible();
    await expect(projectCreate.locator(".op-draft-title")).toBeVisible();
    await expect(projectCreate.locator(".modal-close")).toBeVisible();
    await projectCreate.locator(".modal-close").click();
    await expect(projectCreate).toBeHidden({ timeout: 5_000 });

    await expect(page.getByText(SEED.project).first()).toBeVisible({ timeout: 20_000 });
    await page.getByText(SEED.project).first().click();
    const projectDetail = page.locator(".workspace-overlay-card:has(.op-project-detail)");
    await expect(projectDetail).toBeVisible({ timeout: 15_000 });
    await expect(projectDetail.locator(".op-document .wd-properties")).toBeVisible();
    await expect(projectDetail.locator(".workspace-overlay-close")).toBeVisible();
    await expect(projectDetail.locator("h2", { hasText: "Тойм" })).toHaveCount(0);
    await projectDetail.locator(".workspace-overlay-close").click();
    await expect(projectDetail).toBeHidden({ timeout: 5_000 });

    await goStaff(page, "/tasks");
    await page.getByRole("button", { name: /^\+\s*(Task|Даалгавар)$/ }).click();
    const taskCreate = page.locator(".workspace-overlay-card:has(.op-document)");
    await expect(taskCreate).toBeVisible({ timeout: 10_000 });
    await expect(taskCreate.locator(".wd-properties")).toBeVisible();
    await expect(taskCreate.locator(".op-type-mark")).toBeVisible();
    await expect(taskCreate.locator(".workspace-overlay-close")).toBeVisible();
    await taskCreate.locator(".workspace-overlay-close").click();
    await expect(taskCreate).toBeHidden({ timeout: 5_000 });

    await page.getByText(SEED.task).first().click();
    const taskDetail = page.locator(".drawer.op-task-detail");
    await expect(taskDetail).toBeVisible({ timeout: 15_000 });
    await expect(taskDetail.locator(".op-document .wd-properties")).toBeVisible();
    await expect(taskDetail.locator(".op-task-close")).toBeVisible();
    const box = await taskDetail.boundingBox();
    expect(box).toBeTruthy();
    if (box) {
      expect(box.width).toBeGreaterThan(320);
      expect(box.width).toBeLessThanOrEqual(760);
    }
    await taskDetail.locator(".op-task-close").click();
    await expect(taskDetail).toBeHidden({ timeout: 5_000 });
  } finally {
    await cleanupMfa(page);
  }
});
