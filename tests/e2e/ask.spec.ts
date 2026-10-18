import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/ask');
});
test('«اسأل مسار» is in the menu, and in the demo the ready questions answer from the school data', async ({
  page,
}, info) => {
  await expect(page.getByRole('heading', {level: 1, name: 'اسأل مسار'})).toBeVisible();
  if (info.project.name === 'desktop')
    await expect(page.getByRole('navigation', {name: 'القائمة'}).getByRole('link', {name: 'اسأل مسار'})).toBeVisible();
  // The free-text box is for real accounts; the demo says so.
  await expect(page.getByRole('textbox', {name: 'سؤالك'})).toBeDisabled();
  await page.getByRole('button', {name: 'مقارنة الشعب'}).click();
  const answer = page.locator('article').first();
  await expect(answer.getByRole('heading', {name: 'مقارنة الشعب'})).toBeVisible();
  await expect(answer.getByRole('columnheader', {name: 'عدد الطلاب'})).toBeVisible();
  await expect(answer.getByRole('columnheader', {name: 'نسبة النجاح %'})).toBeVisible();
  await page.getByRole('button', {name: 'ترتيب الطلاب بحسب المعدل'}).click();
  const ranking = page.locator('article').nth(1);
  await expect(ranking.getByRole('heading', {name: 'ترتيب الطلاب بحسب المعدل'})).toBeVisible();
  await expect(ranking.getByRole('row')).not.toHaveCount(1);
  await page.getByRole('button', {name: 'متى ينتهي اشتراكي؟'}).click();
  await expect(page.locator('article').nth(2).getByRole('heading', {name: 'اشتراكك'})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', {name: 'مسح المحادثة'}).click();
  await expect(page.locator('article')).toHaveCount(0);
});
test('a list of students comes with a ready WhatsApp message for each parent', async ({page}) => {
  await page.getByRole('button', {name: 'الطلاب الراسبون'}).click();
  const answer = page.locator('article').first();
  await expect(answer.getByRole('heading', {name: 'الطلاب الراسبون'})).toBeVisible();
  const messages = answer.getByText('رسائل لأولياء الأمور');
  // The demo may have no failing student; then there is no list of messages, only an empty answer.
  if (await messages.count())
    await expect(answer.getByRole('button', {name: /^نسخ رسالة ولي أمر/}).first()).toBeVisible();
  else await expect(answer.getByText('لا توجد نتائج لهذا السؤال.')).toBeVisible();
});
