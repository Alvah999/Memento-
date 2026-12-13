import { defineConfig, devices } from "@playwright/test";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./playwright.config";

/** No webServer — requires Vite already on :5173. */
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/batch67-repair.spec.ts",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "off",
    screenshot: "off",
    video: "off",
    headless: true,
  },
  // Intentionally no webServer — reuse the owner Vite process.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

void SUPABASE_URL;
void SUPABASE_ANON_KEY;
