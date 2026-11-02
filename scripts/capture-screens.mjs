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
const writeExam = async page => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await page.getByLabel('رأس الورقة · يمين').fill('المدرسة: ثانوية المستقبل\nالمادة: الرياضيات\nالصف: الأول المتوسط');
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByLabel('نص: السؤال الأول').fill('أجب عن الفروع الآتية:');
  await q1.getByRole('button', {name: 'إضافة فرع'}).click();
  await page.getByLabel('نص: أ-').fill('جد ناتج: ٣٥ + ٤٧');
  await q1.getByRole('button', {name: 'إضافة فرع'}).click();
  await page.getByLabel('نص: ب-').fill('رتّب الأعداد تصاعديًا: ١٢، ٧، ٢٠، ٣');
  await page.getByRole('button', {name: 'إضافة سؤال'}).last().click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await q2.getByLabel('نوع السؤال: السؤال الثاني').selectOption('truefalse');
  await q2.getByLabel('نص: السؤال الثاني').fill('العدد ٩ عدد زوجي.');
  await page.waitForTimeout(500);
  // On phones the editor tab stays open: the questions are readable there; wide screens show both.
  await page.evaluate(() => document.activeElement?.blur?.());
  // Zoom the paper so the questions can be read on a phone.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
};
const showResults = async page => {
  await page.getByText('الفصلي والنتيجة').first().click();
  await page.waitForTimeout(800);
};
await shot('dashboard', '/demo/dashboard');
await shot('attendance', '/demo/attendance', {prepare: markAttendance});
await shot('grades', '/demo/grades', {prepare: showResults});
await shot('reports', '/demo/reports');
await shot('exams', '/demo/exams', {prepare: writeExam});
await shot('new-year', '/demo/promotion');
await shot('stats', '/demo/stats');
await shot('phone-attendance', '/demo/attendance', {width: 390, height: 780, prepare: markAttendance});

// Phone screens for visitors on phones: the real app at phone width, scrolled to the data itself.
async function phone(name, path, {prepare, focus, offset = 76} = {}) {
  const page = await browser.newPage({
    viewport: {width: 390, height: 844},
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-IQ',
  });
  await page.goto(base + path);
  await page.waitForLoadState('load');
  await page.waitForTimeout(1200);
  await page.addStyleTag({content: '.demo-banner,.ai-orb{display:none!important} main{padding-bottom:40vh!important}'});
  if (prepare) await prepare(page);
  if (focus) {
    const target = (typeof focus === 'string' ? page.locator(focus) : focus(page)).first();
    // Just under the app's top bar, so the screen starts at the data.
    await target.evaluate((e, o) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - o), offset);
  }
  await page.waitForTimeout(800);
  await page.screenshot({path: `${out}/m-${name}.jpg`, type: 'jpeg', quality: 80});
  await page.close();
  console.log('m-' + name);
}
await phone('dashboard', '/demo/dashboard');
await phone('attendance', '/demo/attendance', {prepare: markAttendance, focus: 'table', offset: 300});
await phone('grades', '/demo/grades', {prepare: showResults, focus: 'table', offset: 330});
await phone('exams', '/demo/exams', {
  prepare: writeExam,
  focus: p => p.getByRole('article', {name: 'السؤال الأول'}),
  offset: 120,
});
await phone('reports', '/demo/reports', {focus: p => p.getByText('اختر التقرير')});
await phone('stats', '/demo/stats', {focus: p => p.getByText('عدد الطلاب')});
await phone('new-year', '/demo/promotion');
await browser.close();
