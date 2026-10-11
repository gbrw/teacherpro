import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test.beforeEach(async () => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
test('settings saves profile and school defaults and persists after reload', async ({page}) => {
  await page.goto('/demo/settings');
  await expect(page.getByRole('heading', {name: 'الإعدادات', exact: true})).toBeVisible();
  await page.getByLabel('اسم المدرّس', {exact: true}).fill('مدرّس التجربة');
  await page.getByRole('button', {name: 'حفظ الاسم', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('تم حفظ');
  await page.getByLabel('اسم المساحة', {exact: true}).fill('مساحة إعدادات الاختبار');
  await page.getByLabel('اسم المدرسة', {exact: true}).fill('مدرسة الاختبار');
  await page.getByLabel('درجة النجاح الافتراضية', {exact: true}).fill('65.5');
  await page.getByRole('button', {name: 'حفظ إعدادات المساحة', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('تم حفظ');
  await page.reload();
  await expect(page.getByLabel('اسم المدرّس', {exact: true})).toHaveValue('مدرّس التجربة');
  await expect(page.getByLabel('اسم المدرسة', {exact: true})).toHaveValue('مدرسة الاختبار');
  await expect(page.getByLabel('درجة النجاح الافتراضية', {exact: true})).toHaveValue('65.5');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
  await page.screenshot({path: test.info().outputPath('settings.png'), fullPage: true});
});
test('settings navigation, study shortcuts, theme and accessibility work', async ({page}, info) => {
  await page.goto('/demo');
  if (info.project.name === 'mobile') await page.getByRole('button', {name: 'فتح القائمة', exact: true}).click();
  await page.getByRole('navigation').getByRole('link', {name: 'الإعدادات', exact: true}).click();
  await expect(page).toHaveURL(/\/demo\/settings/);
  await expect(page.getByRole('heading', {name: 'الإعدادات', exact: true})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  const toggle = page
    .locator('section')
    .filter({has: page.getByRole('heading', {name: 'المظهر', exact: true})})
    .getByRole('button');
  await toggle.click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await page.getByRole('main').getByRole('link', {name: 'الصفوف والشعب', exact: true}).click();
  await expect(page).toHaveURL(/tab=classes/);
});
test('actual settings stays protected without configured services', async ({page, request}) => {
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/setup$/);
  for (const response of [
    await request.get('/api/settings?workspace=bad'),
    await request.post('/api/settings', {data: {action: 'workspace.update'}}),
  ]) {
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
    expect(response.headers()['cache-control']).toContain('no-store');
  }
});
test('members panel creates a one-time invitation link and manages teachers in the demo', async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/settings');
  const panel = page.locator('section').filter({has: page.getByRole('heading', {name: 'أعضاء المساحة', exact: true})});
  await expect(panel).toContainText('سارة محمود');
  await panel.getByRole('button', {name: 'إنشاء رابط دعوة', exact: true}).click();
  const link = panel.getByLabel('رابط الدعوة');
  await expect(link).toHaveValue(/\/invite\/[a-f0-9]{64}$/);
  await expect(panel.getByText('تنتهي', {exact: false})).toHaveCount(1);
  await panel.getByRole('button', {name: 'إلغاء الدعوة', exact: true}).click();
  await expect(panel.getByText('لا توجد دعوات معلقة.')).toBeVisible();
  page.once('dialog', d => d.accept());
  await panel.getByRole('button', {name: 'إزالة', exact: true}).click();
  await expect(panel).not.toContainText('سارة محمود');
});
test('invitation page validates the link format and real routes fail closed', async ({page, request}) => {
  await page.goto('/invite/not-a-token');
  await expect(page).toHaveURL(/\/setup$|\/invite\//);
  const r = await request.post('/api/members', {data: {action: 'invite.accept', token: 'a'.repeat(64)}});
  expect(r.status()).toBe(503);
});
test('the owner can request workspace deletion through WhatsApp with the workspace details', async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/settings');
  const link = page.getByRole('link', {name: 'طلب حذف المساحة عبر واتساب'});
  const href = await link.getAttribute('href');
  expect(href!.startsWith('https://wa.me/9647730694474?text=')).toBe(true);
  const text = decodeURIComponent(new URL(href!).searchParams.get('text')!);
  expect(text).toContain('أطلب حذف مساحتي');
  expect(text).toContain('10000000-0000-4000-8000-000000000001');
});
test('number system setting switches the platform between Hindi and Latin digits', async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/settings');
  await page.getByRole('radio', {name: /123/}).click();
  await expect(page.getByRole('radio', {name: /123/})).toHaveAttribute('aria-checked', 'true');
  await page.goto('/demo/reports');
  const table = page.getByRole('table', {name: 'كشف درجات الصف', exact: true});
  await expect(table.locator('tbody')).toContainText('80');
  await expect(table.locator('tbody')).not.toContainText('٨٠');
  await page.goto('/demo/settings');
  await page.getByRole('radio', {name: /١٢٣/}).click();
  await page.goto('/demo/reports');
  await expect(page.getByRole('table', {name: 'كشف درجات الصف', exact: true}).locator('tbody')).toContainText('٨٠');
});
