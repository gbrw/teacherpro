import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «جدول الحصص» in the demo: add a lesson, change working days, add a holiday; RTL, phone width and accessibility.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/timetable');
});
test('add a lesson, change the working days and add a holiday', async ({page}) => {
  await expect(page.getByRole('heading', {name: 'جدول الحصص', level: 1})).toBeVisible();
  const week = page.getByRole('table');
  // Days are the rows and periods the columns, as the school prints it.
  await expect(week.locator('tbody tr')).toHaveCount(5);
  await expect(week.locator('thead th').first()).toHaveText('اليوم');
  await page.getByRole('button', {name: /الاثنين · الحصة 2/}).click();
  await page.getByLabel('من', {exact: true}).first().fill('09:00');
  await page.getByLabel('إلى', {exact: true}).first().fill('09:45');
  await page.getByRole('button', {name: 'حفظ', exact: true}).first().click();
  await expect(page.getByRole('status')).toContainText('تم الحفظ');
  await expect(week.getByRole('columnheader', {name: /الثانية/})).toContainText('09:00');
  await expect(page.getByText('عدد الحصص الأسبوعية (النصاب):').first()).toBeVisible();
  await page.getByRole('checkbox', {name: 'السبت'}).check();
  await page.getByRole('region', {name: 'أيام الدوام وعدد الحصص'}).getByRole('button', {name: 'حفظ'}).click();
  await expect(week.locator('tbody tr')).toHaveCount(6);
  // Each day has its own number of lessons: Sunday 5, Tuesday 0; Monday keeps its lesson in period 2.
  const days = page.getByRole('region', {name: 'أيام الدوام وعدد الحصص'});
  await days.getByLabel('عدد الحصص في اليوم · الاثنين').fill('1');
  await days.getByRole('button', {name: 'حفظ'}).click();
  await expect(page.getByText(/احذفها من الجدول أولًا/)).toBeVisible();
  await days.getByLabel('عدد الحصص في اليوم · الاثنين').fill('7');
  await days.getByLabel('عدد الحصص في اليوم · الأحد').fill('5');
  await days.getByLabel('عدد الحصص في اليوم · الثلاثاء').fill('0');
  await days.getByRole('button', {name: 'حفظ'}).click();
  await expect(week.locator('tbody tr').nth(2)).toContainText('لا حصص في هذا اليوم');
  await expect(page.getByRole('button', {name: /الأحد · الحصة 6/})).toHaveCount(0);
  await expect(page.getByRole('button', {name: /الأحد · الحصة 5/})).toHaveCount(1);
  const holidays = page.getByRole('region', {name: 'العطل'});
  await holidays.getByLabel('اسم العطلة').fill('عطلة نوروز');
  await holidays.getByLabel('من').fill('2027-03-21');
  await holidays.getByRole('button', {name: 'إضافة عطلة'}).click();
  await expect(holidays).toContainText('عطلة نوروز');
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
test('no horizontal page scroll at phone width', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile', 'Phone layout only.');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ).toBeLessThanOrEqual(1);
});
