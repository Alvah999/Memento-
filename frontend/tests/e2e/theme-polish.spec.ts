import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { cleanupMfa, prepare, signInWithMfa, STAFF_ROUTES, USERS } from "./helpers";

const themes = [
  { id: "classic", label: "Light", canvas: "#F4F5F7", surface: "#FFFFFF", colorScheme: "light" },
  { id: "midnight", label: "Dark", canvas: "#15161A", surface: "#202127", colorScheme: "dark" },
  { id: "lavender", label: "Lavender", canvas: "#EEEAF5", surface: "#FAF8FD", colorScheme: "light" },
] as const;
const preference = "mementos.appearance.theme";
const widths = [{ width: 1440, height: 900 }, { width: 1024, height: 900 }, { width: 390, height: 844 }];

async function expectTheme(page: Page, theme: (typeof themes)[number]) {
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-mementos-theme", theme.id);
  await expect(root).toHaveCSS("color-scheme", theme.colorScheme);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", theme.canvas);
  const palette = await root.evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.getPropertyValue("--bg-canvas"), style.getPropertyValue("--bg-surface")].map((value) => value.trim().toUpperCase());
  });
  expect(palette).toEqual([theme.canvas, theme.surface]);
}

test("theme dropdown, persistence and legacy preferences", async ({ page }, testInfo) => {
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.manager);
    const selector = page.locator(".top .ui-theme-selector");
    const trigger = selector.locator("summary");
    for (const viewport of widths) {
      await page.setViewportSize(viewport);
      for (const theme of themes) {
        await trigger.click();
        await expect(selector.getByRole("button")).toHaveText(["Light", "Dark", "Lavender"]);
        await expect(selector.locator('button[aria-pressed="true"] svg')).toHaveCount(2);
        const option = selector.getByRole("button", { name: theme.label, exact: true });
        await option.click();
        await expect(trigger).toBeFocused();
        await expect(selector).not.toHaveAttribute("open", "");
        await expectTheme(page, theme);
        if (process.env.E2E_THEME_SCREENSHOTS === "1") {
          await trigger.click();
          await page.screenshot({ path: testInfo.outputPath(`theme-menu-${theme.id}-${viewport.width}.png`), animations: "disabled" });
          await trigger.press("Escape");
        }
      }
    }
    await page.reload();
    await expectTheme(page, themes[2]);
    await trigger.focus();
    await trigger.press("Enter");
    await expect(selector.getByRole("button", { name: "Lavender" })).toHaveAttribute("aria-pressed", "true");
    await selector.getByRole("button", { name: "Light" }).focus();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(selector).not.toHaveAttribute("open", "");

    await trigger.click();
    await page.locator(".top").click({ position: { x: 4, y: 4 } });
    await expect(selector).not.toHaveAttribute("open", "");

    await page.evaluate(([key, accent]) => {
      localStorage.setItem(key, "ocean");
      localStorage.setItem("mementos.appearance.accentId", accent);
    }, [preference, "amber"]);
    await page.reload();
    await expectTheme(page, themes[0]);
    await expect(page.locator("html")).toHaveAttribute("data-accent", "amber");
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), preference)).toBe("classic");

    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate((key) => localStorage.setItem(key, "system"), preference);
    await page.reload();
    await expectTheme(page, themes[1]);
    await page.emulateMedia({ colorScheme: "light" });
    await expectTheme(page, themes[0]);
    await expect(page.locator("html")).toHaveAttribute("data-accent", "amber");
  } finally {
    await cleanupMfa(page);
  }
});

async function captureWidths(page: Page, name: string, theme: (typeof themes)[number], testInfo: TestInfo) {
  await page.waitForLoadState("networkidle");
  for (const viewport of widths) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: testInfo.outputPath(`${name}-${theme.id}-${viewport.width}.png`), animations: "disabled" });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name}, ${theme.label}, ${viewport.width}px`).toBeLessThanOrEqual(1);
  }
}

test("capture workspace theme matrix", async ({ page, browser, baseURL }, testInfo) => {
  test.skip(process.env.E2E_THEME_SCREENSHOTS !== "1", "Opt-in visual review matrix");
  test.setTimeout(540_000);
  await prepare(page);
  try {
    await signInWithMfa(page, USERS.superAdmin);
    const adminRoutes = ["overview", "requests", "users", "database", "files", "activity", "settings"].map((section) => `/admin/${section}`);
    const routes = [...STAFF_ROUTES, "/brands", "/approvals", "/files", "/crm", "/reports", "/notifications", "/settings/trash", "/settings/audit", ...adminRoutes];
    for (const theme of themes) {
      await page.goto("/");
      await page.locator(".top .ui-theme-selector summary").click();
      await page.locator(".top .ui-theme-selector").getByRole("button", { name: theme.label, exact: true }).click();
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator(route.startsWith("/admin") ? ".sa-rail" : "aside.side")).toBeAttached();
        await expectTheme(page, theme);
        if (route === "/projects") await page.getByRole("button", { name: "Жагсаалт", exact: true }).click();
        const name = route.slice(1).replaceAll("/", "-") || "dashboard";
        await captureWidths(page, name, theme, testInfo);
        if (route === "/projects") {
          const filter = page.locator(".mwr-filter-toggle").first();
          await filter.click();
          await captureWidths(page, "projects-filters", theme, testInfo);
          await filter.click();
          for (const [label, view] of [["Канбан", "kanban"], ["Гантт", "gantt"], ["Календарь", "calendar"]]) {
            await page.getByRole("button", { name: label, exact: true }).click();
            await captureWidths(page, `projects-${view}`, theme, testInfo);
          }
        }
      }
    }
    const guest = await browser.newPage({ baseURL, reducedMotion: "reduce" });
    try {
      await prepare(guest);
      for (const theme of themes) {
        await guest.goto("/login");
        await guest.locator(".living-top-tools .ui-theme-selector summary").click();
        await guest.locator(".living-top-tools .ui-theme-selector").getByRole("button", { name: theme.label, exact: true }).click();
        await expectTheme(guest, theme);
        await captureWidths(guest, "login", theme, testInfo);
        await guest.goto("/register");
        await expectTheme(guest, theme);
        await captureWidths(guest, "register", theme, testInfo);
      }
    } finally {
      await guest.close();
    }
  } finally {
    await cleanupMfa(page);
  }
});
