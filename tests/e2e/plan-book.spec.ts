import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «دفتر الخطة»: the Iraqi daily plan as a table per day; the timetable's lessons are its rows and each row saves
// itself when the teacher leaves it.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/plan-book');
});
test('write the plan of a lesson in the day table and find it again', async ({page}, info) => {
  await expect(page.getByRole('heading', {name: 'دفتر الخطة', level: 1})).toBeVisible();
  const sunday = page.getByRole('region', {name: 'دفتر الخطة · الأحد'});
  for (const h of [
    'الأهداف السلوكية',
    'الوسائل التعليمية',
    'طريقة التدريس',
    'التمهيد',
    'العرض',
    'التقويم',
    'الواجب البيتي',
  ])
    // Phones show each lesson as a card: the headings sit above each field instead of on top of the columns.
    if (info.project.name === 'mobile')
      await expect(sunday.getByLabel(`${h} · الأحد · الحصة 1`, {exact: true})).toBeVisible();
    else await expect(sunday.getByRole('columnheader', {name: h, exact: true})).toBeVisible();
  await sunday.getByLabel('الأهداف السلوكية · الأحد · الحصة 1').fill('أن يجمع الطالب كسرين');
  await page.getByRole('heading', {name: 'دفتر الخطة', level: 1}).click();
  await expect(sunday.getByRole('alert')).toContainText('اكتب عنوان الدرس');
  await sunday.getByLabel('عنوان الدرس · الأحد · الحصة 1').fill('جمع الكسور');
  await sunday.getByLabel('التمهيد · الأحد · الحصة 1').fill('مراجعة الكسر');
  await page.getByRole('heading', {name: 'دفتر الخطة', level: 1}).click();
  await expect(sunday.getByRole('status').first()).toContainText('محفوظ');
  await page.getByRole('button', {name: 'الأسبوع التالي'}).click();
  await expect(page.getByLabel('عنوان الدرس · الأحد · الحصة 1')).toHaveValue('');
  await page.getByRole('button', {name: 'هذا الأسبوع'}).click();
  await expect(page.getByLabel('عنوان الدرس · الأحد · الحصة 1')).toHaveValue('جمع الكسور');
  await expect(page.getByLabel('التمهيد · الأحد · الحصة 1')).toHaveValue('مراجعة الكسر');
  await expect(page.getByRole('button', {name: 'طباعة الأسبوع'})).toBeEnabled();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
test('another lesson can be added to a day and removed', async ({page}) => {
  const monday = page.getByRole('region', {name: /^الاثنين،/});
  await page.getByRole('region', {name: 'دفتر الخطة · الاثنين'}).waitFor();
  await monday.getByRole('button', {name: 'حصة أخرى'}).click();
  const title = page.getByLabel('عنوان الدرس · الاثنين', {exact: true});
  await title.fill('نشاط إضافي');
  await page.getByRole('heading', {name: 'دفتر الخطة', level: 1}).click();
  await expect(title).toHaveValue('نشاط إضافي');
  page.on('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف · الاثنين', exact: true}).click();
  await expect(page.getByLabel('عنوان الدرس · الاثنين', {exact: true})).toHaveCount(0);
});
