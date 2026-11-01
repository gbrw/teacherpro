import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «دفتر الخطة»: the week's lessons come from the timetable; a plan is written for a lesson and the week prints as a book.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/plan-book');
});
test('write a lesson plan from the timetable and find it in the week', async ({page}) => {
  await expect(page.getByRole('heading', {name: 'دفتر الخطة', level: 1})).toBeVisible();
  const lesson = page.getByRole('button', {name: /أضف خطة الدرس/}).first();
  await lesson.click();
  await page.getByRole('button', {name: 'حفظ الخطة'}).click();
  await expect(page.locator('[role=alert]:not(#__next-route-announcer__)')).toContainText('اكتب عنوان الدرس');
  await page.getByLabel('عنوان الدرس').fill('جمع الكسور');
  await page.getByLabel('الأهداف السلوكية').fill('أن يجمع الطالب كسرين');
  await page.getByRole('button', {name: 'حفظ الخطة'}).click();
  await expect(page.getByRole('status')).toContainText('حُفظت الخطة');
  await expect(page.getByRole('button', {name: /جمع الكسور/})).toBeVisible();
  await page.getByRole('button', {name: 'الأسبوع التالي'}).click();
  await expect(page.getByRole('button', {name: /جمع الكسور/})).toHaveCount(0);
  await page.getByRole('button', {name: 'هذا الأسبوع'}).click();
  await expect(page.getByRole('button', {name: /جمع الكسور/})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
