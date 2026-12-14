import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { cleanupMfa, prepare, signInWithMfa, STAFF_ROUTES, USERS } from "./helpers";

const themes = [
  { id: "classic", label: "Light", canvas: "#F4F5F7", surface: "#FFFFFF", text: "#24262D", colorScheme: "light" },
  { id: "midnight", label: "Dark", canvas: "#15161A", surface: "#202127", text: "#F2F1F5", colorScheme: "dark" },
  { id: "lavender", label: "Lavender", canvas: "#EEEAF5", surface: "#FAF8FD", text: "#30273D", colorScheme: "light" },
] as const;
const preference = "mementos.appearance.theme";
const widths = [{ width: 1440, height: 900 }, { width: 1024, height: 900 }, { width: 390, height: 844 }];

function rgb(hex: string) {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${channels.join(", ")})`;
}

async function expectTheme(page: Page, theme: (typeof themes)[number]) {
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-mementos-theme", theme.id);
  await expect(root).toHaveAttribute("data-theme", theme.id);
  const darkClass = /(?:^|\s)dark(?:\s|$)/;
  if (theme.colorScheme === "dark") await expect(root).toHaveClass(darkClass);
  else await expect(root).not.toHaveClass(darkClass);
  await expect(root).toHaveCSS("color-scheme", theme.colorScheme);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", theme.canvas);
  await expect(page.locator("body")).toHaveCSS("background-color", rgb(theme.canvas));
  await expect(page.locator("body")).toHaveCSS("color", rgb(theme.text));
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
    await page.emulateMedia({ colorScheme: "dark" });
    for (const viewport of [{ width: 750, height: 844 }, ...widths]) {
      await page.setViewportSize(viewport);
      const documentStart = await page.evaluate(() => performance.timeOrigin);
      // Start in Light, then exercise both directions between every pair.
      for (const theme of [themes[0], themes[1], themes[2], themes[0], themes[2], themes[1], themes[0]]) {
        await trigger.click();
        await expect(selector.getByRole("button")).toHaveText(["Light", "Dark", "Lavender"]);
        await expect(selector.locator('button[aria-pressed="true"] svg')).toHaveCount(2);
        // Verify pointer hit targets before Playwright can scroll a clipped menu into view.
        expect(await selector.getByRole("button").evaluateAll((options) => options.map((option) => {
          const { x, y, width, height } = option.getBoundingClientRect();
          return option.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }))).toEqual([true, true, true]);
        const option = selector.getByRole("button", { name: theme.label, exact: true });
        await option.click({ timeout: 5_000 });
        await expect(trigger).toBeFocused();
        await expect(selector).not.toHaveAttribute("open", "");
        await expectTheme(page, theme);
        await expect(page.locator(".top")).toHaveCSS("background-color", rgb(theme.surface));
        expect(await page.evaluate((key) => [localStorage.getItem(key), performance.timeOrigin], preference)).toEqual([theme.id, documentStart]);
      }
      for (const theme of themes) {
        await trigger.click();
        await selector.getByRole("button", { name: theme.label, exact: true }).click();
        await page.reload();
        await expectTheme(page, theme);
        if (process.env.E2E_THEME_SCREENSHOTS === "1") {
          await trigger.click();
          await page.screenshot({ path: testInfo.outputPath(`theme-menu-${theme.id}-${viewport.width}.png`), animations: "disabled" });
          await trigger.press("Escape");
        }
      }
    }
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

    await page.evaluate((key) => localStorage.setItem(key, "memento_light"), preference);
    await page.reload();
    await expectTheme(page, themes[2]);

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
    await page.emulateMedia({ colorScheme: "dark" });
    await expectTheme(page, themes[1]);
    await trigger.click();
    await selector.getByRole("button", { name: "Light", exact: true }).click();
    await expectTheme(page, themes[0]);
    await page.emulateMedia({ colorScheme: "light" });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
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
