import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/end-to-end',
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3100',
    // Existing gameplay regression tests exercise the Chinese version.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:3100', localStorage: [{ name: 'geb.locale', value: 'zh-CN' }] }] },
    viewport: { width: 1440, height: 1050 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: process.env.GEB_CHROMIUM ? { executablePath: process.env.GEB_CHROMIUM } : {},
  },
  webServer: {
    command: 'node scripts/test-server.mjs',
    url: 'http://127.0.0.1:3100/api/v1/health',
    reuseExistingServer: false,
    timeout: 120000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
  reporter: 'list',
});
