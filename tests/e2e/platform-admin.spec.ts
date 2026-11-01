import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «الحدود واستهلاك الذكاء الاصطناعي» in the demo admin: limits change only with a reason, and the month's AI use is shown.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/admin');
});
test('change the fallback section limit with a reason and read the AI usage', async ({page}) => {
  await page.getByRole('button', {name: /الحدود واستهلاك الذكاء الاصطناعي/}).click();
  await expect(page.getByRole('heading', {name: 'الحدود واستهلاك الذكاء الاصطناعي', level: 1})).toBeVisible();
  const limits = page.getByRole('region', {name: 'حدود المنصة'});
  await limits.getByLabel('القيمة الجديدة: الحد الاحتياطي للشعب النشطة').fill('8');
  await limits
    .getByRole('listitem')
    .filter({hasText: 'الحد الاحتياطي للشعب النشطة'})
    .getByRole('button', {name: 'حفظ'})
    .click();
  await expect(page.locator('[role=alert]:not(#__next-route-announcer__)')).toContainText('اكتب سبب التغيير');
  await limits.getByLabel(/سبب التغيير/).fill('زيادة الحد للمدارس الكبيرة');
  await limits
    .getByRole('listitem')
    .filter({hasText: 'الحد الاحتياطي للشعب النشطة'})
    .getByRole('button', {name: 'حفظ'})
    .click();
  await expect(page.getByRole('status')).toContainText('سُجّل في سجل التدقيق');
  await expect(limits.getByRole('listitem').filter({hasText: 'الحد الاحتياطي للشعب النشطة'})).toContainText('8');
  const usage = page.getByRole('region', {name: 'استهلاك الذكاء الاصطناعي'});
  await expect(usage).toContainText('مدرسة المستقبل');
  await expect(usage).toContainText('حدّد الكلفة التقديرية أعلاه');
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
