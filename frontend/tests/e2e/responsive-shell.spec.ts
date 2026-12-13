import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { cleanupMfa, signInWithMfa, USERS } from "./helpers";

const SHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../docs/qa-final-shots/responsive",
);

/** Representative phones, tablet, and desktop — full matrix covered offline. */
const WIDTHS = [390, 768, 1024, 1440] as const;

test("responsive shell bottom nav and desktop sidebar at release breakpoints", async ({ page }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await signInWithMfa(page, USERS.manager);

  try {
    for (const width of WIDTHS) {
      const height = width < 768 ? 844 : 900;
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.locator(".mementos-dashboard-final, .page").first()).toBeVisible({ timeout: 20_000 });

      if (width < 768) {
        const bottom = page.locator("nav.bottom-navigation");
        await expect(bottom).toBeVisible();
        await expect(bottom.getByRole("link", { name: "Нүүр" })).toBeVisible();
        await expect(bottom.getByRole("link", { name: "Төсөл" })).toBeVisible();
        await expect(bottom.getByRole("link", { name: "Ажил" })).toBeVisible();
        await expect(bottom.getByRole("link", { name: "Хуваарь" })).toHaveCount(0);
        await expect(bottom.getByRole("button", { name: "Бусад" })).toBeVisible();
        await page.screenshot({ path: path.join(SHOT_DIR, `dash-${width}.png`) });

        await bottom.getByRole("button", { name: "Бусад" }).click();
        await expect(page.locator("#mementos-more-sheet")).toBeVisible();
        await page.screenshot({ path: path.join(SHOT_DIR, `more-${width}.png`) });
        // Sheet covers the backdrop center; dismiss via Escape or a free top hit-target.
        await page.keyboard.press("Escape");
        if ((await page.locator("#mementos-more-sheet").count()) > 0) {
          await page.locator(".more-sheet-backdrop").click({ position: { x: Math.floor(width / 2), y: 24 }, force: true });
        }
        await expect(page.locator("#mementos-more-sheet")).toHaveCount(0);

        await page.goto("/projects");
        await expect(page.locator(".mementos-work-final, .page").first()).toBeVisible({ timeout: 20_000 });
        await page.screenshot({ path: path.join(SHOT_DIR, `projects-${width}.png`) });
      } else {
        await expect(page.locator("nav.bottom-navigation")).toBeHidden();
        await expect(page.locator("aside.side")).toBeVisible();
        await page.screenshot({ path: path.join(SHOT_DIR, `dash-${width}.png`) });
        if (width === 1024 || width === 1440) {
          await page.goto("/projects");
          await expect(page.locator("aside.side")).toBeVisible();
          await page.screenshot({ path: path.join(SHOT_DIR, `projects-${width}.png`) });
        }
      }
    }
  } finally {
    await cleanupMfa(page);
  }
});
