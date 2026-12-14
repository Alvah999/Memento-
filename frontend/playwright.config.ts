import { defineConfig, devices } from "@playwright/test";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./tests/e2e/env";

// Re-export for older imports; prefer tests/e2e/env.ts in helpers.
export { SUPABASE_ANON_KEY, SUPABASE_URL };

const skipWebServer = process.env.PLAYWRIGHT_NO_WEBSERVER === "1";
const baseURL = new URL(process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:5173");
if (baseURL.protocol !== "http:" || baseURL.hostname !== "127.0.0.1") {
  throw new Error("Playwright requires an isolated loopback frontend.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: baseURL.origin,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // PLAYWRIGHT_NO_WEBSERVER=1: skip Vite spawn (required on this Windows host to avoid hangs).
  ...(skipWebServer
    ? {}
    : {
        webServer: {
          command: `npm run dev -- --host 127.0.0.1 --port ${baseURL.port || "80"}`,
          url: baseURL.origin,
          reuseExistingServer: true,
          timeout: 180_000,
          stdout: "pipe",
          stderr: "pipe",
          env: {
            VITE_DATA_BACKEND: "supabase",
            VITE_SUPABASE_URL: SUPABASE_URL,
            VITE_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY,
            VITE_SUPABASE_PUBLISHABLE_KEY: SUPABASE_ANON_KEY,
          },
        },
      }),
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
