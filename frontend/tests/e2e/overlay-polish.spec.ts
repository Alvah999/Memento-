/**
 * Project and task create/edit popups at desktop and mobile widths.
 */
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { cleanupMfa, prepare, SEED, signInWithMfa, USERS } from "./helpers";

async function goStaff(page: Parameters<typeof signInWithMfa>[0], route: string) {
  await page.goto(route);
  await expect(page.locator("aside.side")).toBeVisible({ timeout: 20_000 });
}

test.describe.configure({ mode: "serial" });

async function capturePopup(page: Page, popup: Locator, name: string, testInfo: TestInfo) {
  await expect(popup.locator("summary, .pc-more")).toHaveCount(0);
  const originalTheme = await page.locator("html").getAttribute("data-mementos-theme");
  const applyTheme = (theme: string) => page.evaluate((themeId) => {
    const root = document.documentElement;
    root.dataset.mementosTheme = themeId;
    root.dataset.theme = themeId;
    root.classList.toggle("dark", themeId === "midnight");
  }, theme);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    expect(await popup.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.E2E_POPUP_SCREENSHOTS === "1") {
      for (const theme of ["classic", "midnight", "lavender", "sage", "warm_sand", "ocean"]) {
        await applyTheme(theme);
        await popup.screenshot({ path: testInfo.outputPath(`${name}-${viewport.width}-${theme}.png`), animations: "disabled" });
      }
    }
  }
  if (originalTheme) await applyTheme(originalTheme);
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function expectCompact(control: Locator) {
  const box = await control.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(139);
  expect(box?.width).toBeLessThanOrEqual(181);
  expect(box?.height).toBeGreaterThanOrEqual(32);
  expect(box?.height).toBeLessThanOrEqual(34);
}

test("overlay popups have compact, directly visible properties", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const locale = process.env.E2E_POPUP_LOCALE === "mn" ? "mn" : "en";
  await prepare(page, locale);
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
    await expectCompact(projectCreate.locator("select[name=brand_id]"));
    await capturePopup(page, projectCreate, "project-create", testInfo);
    await projectCreate.locator(".modal-close").click();
    await expect(projectCreate).toBeHidden({ timeout: 5_000 });

    await expect(page.getByText(SEED.project).first()).toBeVisible({ timeout: 20_000 });
    await page.getByText(SEED.project).first().click();
    const projectDetail = page.locator(".workspace-overlay-card:has(.op-project-detail)");
    await expect(projectDetail).toBeVisible({ timeout: 15_000 });
    await expect(projectDetail.locator(".op-document .wd-properties")).toBeVisible();
    await expect(projectDetail.locator(".workspace-overlay-close")).toBeVisible();
    await expect(projectDetail.locator("h2", { hasText: "Тойм" })).toHaveCount(0);
    await capturePopup(page, projectDetail, "project-edit", testInfo);
    await projectDetail.locator(".workspace-overlay-close").click();
    await expect(projectDetail).toBeHidden({ timeout: 5_000 });

    await goStaff(page, "/tasks");
    await page.getByRole("button", { name: /^\+\s*(Task|Даалгавар)$/ }).click();
    const taskCreate = page.locator(".workspace-overlay-card:has(.op-document)");
    await expect(taskCreate).toBeVisible({ timeout: 10_000 });
    await expect(taskCreate.locator(".wd-properties")).toBeVisible();
    await expect(taskCreate.locator(".op-type-mark")).toBeVisible();
    await expect(taskCreate.locator(".workspace-overlay-close")).toBeVisible();
    await expectCompact(taskCreate.getByLabel(locale === "mn" ? "Давталт" : "Recurrence"));
    await expectCompact(taskCreate.getByLabel(locale === "mn" ? "Цаг" : "Estimated hours"));
    await capturePopup(page, taskCreate, "task-create", testInfo);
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
    await capturePopup(page, taskDetail, "task-edit", testInfo);
    await taskDetail.locator(".op-task-close").click();
    await expect(taskDetail).toBeHidden({ timeout: 5_000 });
  } finally {
    await cleanupMfa(page);
  }
});
