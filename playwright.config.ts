import {defineConfig, devices} from '@playwright/test';
import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/playwright');
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  use: {baseURL: 'http://localhost:3100', trace: 'retain-on-failure'},
  projects: [
    {name: 'desktop', use: {...devices['Desktop Chrome']}},
    {name: 'mobile', use: {...devices['iPhone 13'], defaultBrowserType: 'chromium'}},
  ],
  webServer: {command: 'pnpm start --port 3100', url: 'http://localhost:3100', reuseExistingServer: !process.env.CI},
});
