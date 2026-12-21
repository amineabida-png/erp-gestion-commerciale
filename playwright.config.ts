import { defineConfig, devices } from "@playwright/test";
import { loadTestEnv } from "./tests/setup/test-env";

// E2E runs the app against the isolated test database on port 3100.
const env = loadTestEnv();

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure", locale: "fr-FR" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx next dev --port 3100",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 180_000,
    env: { ...env, BETTER_AUTH_URL: "http://localhost:3100", APP_URL: "http://localhost:3100", SMTP_URL: "", E2E: "1" },
  },
});
