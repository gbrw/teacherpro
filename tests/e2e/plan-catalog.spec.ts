import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «الباقات» in the demo admin: every plan is one card; editing a card changes price, sections, features and name with
// a reason, and the stacking warnings say when a higher plan offers less than the one below it.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/admin');
  await page
    .getByRole('navigation', {name: 'لوحة الإدارة'})
    .getByRole('button', {name: /^الباقات والأسعار/})
    .click();
});
test('edit a plan from its card: price, sections, feature and name, with a reason', async ({page}) => {
  const cards = page.getByRole('region', {name: 'الباقات'});
  for (const name of ['المجانية', 'الدرجات', 'الامتحانات', 'الشاملة PRO'])
    await expect(page.getByRole('article', {name, exact: true})).toBeVisible();
  await expect(page.getByRole('article', {name: 'الامتحانات', exact: true})).toContainText(/20|٢٠/);
  await page.getByRole('button', {name: 'تعديل: الامتحانات'}).click();
  const form = page.getByRole('form', {name: 'تعديل: الامتحانات'});
  await form.getByLabel('السعر (د.ع) شهري · الامتحانات').fill('8000');
  await form.getByLabel('الشعب النشطة · الامتحانات').fill('25');
  await form.getByLabel('اسم الباقة').fill('الامتحانات والدرجات');
  await form.getByRole('button', {name: 'حفظ الباقة'}).click();
  await expect(form.getByRole('alert')).toContainText('اكتب سبب التغيير');
  await form.getByLabel('سبب التغيير (يُكتب في سجل التدقيق) · الامتحانات').fill('تعديل السعر بعد استطلاع المدرسين');
  await form.getByRole('button', {name: 'حفظ الباقة'}).click();
  await expect(page.getByRole('status').filter({hasText: 'حُفظت باقة'})).toContainText('الامتحانات والدرجات');
  const card = page.getByRole('article', {name: 'الامتحانات والدرجات', exact: true});
  await expect(card).toContainText(/8,000|٨٬٠٠٠/);
  await expect(card).toContainText(/25|٢٥/);
  expect(
    (await new AxeBuilder({page}).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations
  ).toEqual([]);
  await expect(cards).toBeVisible();
});
test('turning off a feature in a higher plan shows a stacking warning', async ({page}) => {
  await page.getByRole('button', {name: 'تعديل: الشاملة PRO'}).click();
  const form = page.getByRole('form', {name: 'تعديل: الشاملة PRO'});
  await form.getByLabel('الدرجات والمعدلات والكشوف · الشاملة PRO').uncheck();
  await form.getByLabel('سبب التغيير (يُكتب في سجل التدقيق) · الشاملة PRO').fill('تجربة التنبيه');
  await form.getByRole('button', {name: 'حفظ الباقة'}).click();
  await expect(page.getByRole('note', {name: 'تنبيهات ترتيب الباقات'})).toContainText(
    '«الشاملة PRO» لا تشمل «الدرجات والمعدلات والكشوف»'
  );
});
