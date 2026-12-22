import { defineConfig, devices } from '@playwright/test';

const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3001';
const POS_URL = process.env.E2E_POS_URL ?? 'http://localhost:5176';
const WEB_URL = process.env.E2E_WEB_URL ?? 'http://localhost:5177';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'on-first-retry',
    viewport: { width: 1440, height: 900 },
  },
  webServer: [
    {
      command: 'pnpm --filter @coffee-and-cue/api dev',
      url: `${API_URL}/api/v1/health`,
      timeout: 90_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @coffee-and-cue/pos dev',
      url: POS_URL,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @coffee-and-cue/web dev',
      url: WEB_URL,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
