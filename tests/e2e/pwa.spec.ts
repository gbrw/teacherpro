import {test, expect} from '@playwright/test';
// The site opens without internet after any visit (not only after the workspace pages), and the install guide shows
// the steps for each kind of device.
test('after only visiting the sign-in page, the site opens without internet', async ({page, context}) => {
  await page.goto('/login');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), {timeout: 15000}).toBe(true);
  await context.setOffline(true);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', {name: 'مسار · العمل دون إنترنت'})).toBeVisible();
});
test('the install guide explains Android, iPhone and Windows', async ({page}) => {
  await page.goto('/login');
  await page.getByRole('button', {name: 'تثبيت التطبيق'}).click();
  const dialog = page.getByRole('dialog', {name: 'تثبيت مسار كتطبيق'});
  await expect(dialog).toBeVisible();
  const tabs = dialog.getByRole('tablist', {name: 'نوع الجهاز'});
  await tabs.getByRole('tab', {name: 'آيفون وآيباد'}).click();
  await expect(dialog.getByRole('tabpanel')).toContainText('إضافة إلى الشاشة الرئيسية');
  await expect(dialog.getByRole('tabpanel')).toContainText('Safari');
  await tabs.getByRole('tab', {name: 'ويندوز'}).click();
  await expect(dialog.getByRole('tabpanel')).toContainText('تثبيت الصفحة كتطبيق');
  await tabs.getByRole('tab', {name: 'أندرويد'}).click();
  await expect(dialog.getByRole('tabpanel')).toContainText('Chrome');
  await dialog.getByRole('button', {name: 'إغلاق'}).click();
  await expect(dialog).toHaveCount(0);
});
test('the admin dashboard installs as its own app with its own icon', async ({page, request}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/admin');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/admin.webmanifest');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /admin-apple-touch-icon\.png/);
  const admin = await (await request.get('/admin.webmanifest')).json();
  const teachers = await (await request.get('/manifest.webmanifest')).json();
  expect(admin).toMatchObject({id: '/admin', start_url: '/admin', scope: '/admin', short_name: 'إدارة مسار'});
  expect(admin.id).not.toBe(teachers.id);
  for (const i of admin.icons) expect((await request.get(i.src)).status(), i.src).toBe(200);
  // The teachers' pages keep the teachers' app.
  await page.goto('/demo/dashboard');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
});
