import { defineConfig } from '@playwright/test';

export default defineConfig({
 testDir: './tests/end-to-end',
 testMatch: 'browser-save.spec.js',
 outputDir: 'test-results/browser-save',
 timeout: 60000,
 workers: 1,
 use: {
  baseURL: 'http://127.0.0.1:3201',
  launchOptions: process.env.GEB_CHROMIUM ? { executablePath: process.env.GEB_CHROMIUM } : {},
 },
 webServer: {
  command: 'npx vite --mode browser --port 3201 --host 127.0.0.1 --strictPort',
  url: 'http://127.0.0.1:3201',
  reuseExistingServer: false,
  timeout: 30000,
 },
 reporter: 'list',
});
