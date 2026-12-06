import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 5000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Use single worker to avoid conflicts with shared server state (/api/todos/reset)
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'on-first-retry',
    // Honour a non-standard Chromium location for local runs; unset in CI, where
    // Playwright's managed browser is installed.
    launchOptions: { executablePath: process.env.PW_EXECUTABLE_PATH || undefined },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // BF_E2E_GATES enables the test-only stream gate (server.tsx).
    command: 'bun run build && bunx wrangler dev --var BF_E2E_GATES:1',
    url: 'http://localhost:3001/integrations/hono',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
})
