import {defineConfig, devices} from '@playwright/test';
import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/playwright');
// Measurements only (not in the normal run): a production build must already be running on port 3100.
export default defineConfig({
  testDir: '.',
  testMatch: /\.perf\.ts$/,
  workers: 1,
  reporter: 'list',
  use: {baseURL: 'http://localhost:3100', ...devices['Desktop Chrome'], locale: 'ar-IQ'},
});
