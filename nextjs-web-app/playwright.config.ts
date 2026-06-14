import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests against a locally-running dev server.
 * Requires: DATABASE_URL in env + `npm run dev` already running.
 *
 * Run with:
 *   npx playwright test
 *   npx playwright test --headed   (headed mode for debugging)
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
