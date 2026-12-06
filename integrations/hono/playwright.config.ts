import { defineConfig, devices } from '@playwright/test'
import { E2E_BASE, E2E_ORIGIN, E2E_PORT } from './e2e/server'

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
    baseURL: E2E_ORIGIN,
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
    // Its own port (e2e/server.ts), so `bun run dev` on 3001 is never reused
    // for the suite; BF_E2E_GATES enables the test-only stream gate (server.tsx).
    command: `bun run build && bunx wrangler dev --port ${E2E_PORT} --var BF_E2E_GATES:1`,
    url: E2E_BASE,
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
})
