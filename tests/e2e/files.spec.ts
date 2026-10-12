import {test, expect} from '@playwright/test';
test.beforeEach(async () => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
test('«ملفاتي» lists, uploads, searches, asks the helper and deletes files', async ({page}) => {
  await page.goto('/demo/files');
  await expect(page.getByRole('heading', {name: 'ملفاتي', level: 1})).toBeVisible();
  await expect(page.getByText('واجب الرياضيات - الأسبوع الثالث.pdf')).toBeVisible();
  await page.getByLabel('رفع ملفات').setInputFiles({name: 'ورقة عمل.png', mimeType: 'image/png', buffer: Buffer.from('png')});
  await expect(page.getByText('ورقة عمل.png')).toBeVisible();
  await page.getByLabel('رفع ملفات').setInputFiles({name: 'برنامج.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('x')});
  await expect(page.getByText(/نوع الملف غير مدعوم/)).toBeVisible();
  await page.getByLabel('ابحث باسم الملف').fill('ورقة');
  await expect(page.getByText('واجب الرياضيات - الأسبوع الثالث.pdf')).toHaveCount(0);
  await page.getByRole('button', {name: 'تلخيص'}).click();
  await expect(page.getByRole('heading', {name: /تلخيص/})).toBeVisible();
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف «ورقة عمل.png»'}).click();
  await expect(page.getByText('لا يوجد ملف بهذا الاسم.')).toBeVisible();
});
test('«ملفاتي» is in the menu and fits a phone', async ({page}) => {
  await page.setViewportSize({width: 375, height: 812});
  await page.goto('/demo/files');
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
  await page.goto('/demo/dashboard');
  await expect(page.locator('a[href="/demo/files"]').first()).toBeAttached();
});
