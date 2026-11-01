// Captures real screenshots of the app (local demo data) for the landing page: node scripts/capture-screens.mjs
// Needs the app running on http://localhost:3100 with the local demo enabled.
import {chromium} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
// Run with PLAYWRIGHT_BROWSERS_PATH=.cache/playwright (set before Playwright loads).
const base = process.env.CAPTURE_URL ?? 'http://localhost:3100';
const out = resolve('public/screens');
await mkdir(out, {recursive: true});
const browser = await chromium.launch();
async function shot(name, path, {width = 1280, height = 800, prepare} = {}) {
  const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 2, locale: 'ar-IQ'});
  await page.goto(base + path);
  await page.waitForLoadState('load');
  await page.waitForTimeout(1200);
  // The «sample data» banner is for the live demo; the landing page says these are sample screens.
  await page.addStyleTag({content: '.demo-banner{display:none!important}'});
  if (prepare) await prepare(page);
  await page.waitForTimeout(800);
  await page.screenshot({path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82});
  await page.close();
  console.log(name);
}
const markAttendance = async page => {
  const rows = page.getByRole('table', {name: 'الحضور والغياب'}).locator('tbody tr');
  const marks = [
    [0, 0, 1],
    [1, 0, 1],
    [2, 0, 2],
    [3, 0, 1],
    [0, 1, 1],
    [1, 1, 3],
    [2, 1, 1],
    [3, 1, 1],
    [0, 2, 1],
    [1, 2, 1],
    [2, 2, 1],
  ];
  for (const [r, c, taps] of marks)
    for (let i = 0; i < taps; i++) {
      const cell = rows.nth(r).locator('td button').nth(c);
      if (await cell.count()) await cell.click();
    }
};
await shot('dashboard', '/demo/dashboard');
await shot('attendance', '/demo/attendance', {prepare: markAttendance});
await shot('grades', '/demo/grades');
await shot('reports', '/demo/reports');
await shot('exams', '/demo/exams');
await shot('new-year', '/demo/promotion');
await shot('phone-attendance', '/demo/attendance', {width: 390, height: 780, prepare: markAttendance});
await browser.close();
