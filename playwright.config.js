// End-to-end tests: a real browser against the Worker running locally (wrangler dev).
// Run: npm run test:e2e   (starts the Worker itself through scripts/e2e-server.mjs)
import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.E2E_PORT || "8788";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false, // the tests share one local database
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
