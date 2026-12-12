import { defineConfig } from '@playwright/test';

// Supply the complete Pages URL (including its subdirectory) to test a release.
const remote = process.env.GEB_PAGES_URL;
const baseURL = remote || 'http://127.0.0.1:3200/';

export default defineConfig({
  testDir: './tests/pages',
  timeout: 60000,
  expect: { timeout: 12000 },
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: process.env.GEB_CHROMIUM ? { executablePath: process.env.GEB_CHROMIUM } : {},
  },
  webServer: remote ? undefined : {
    command: 'npm run preview:pages',
    url: baseURL,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
  reporter: 'list',
});
