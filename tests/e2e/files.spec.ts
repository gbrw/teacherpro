import {test, expect} from '@playwright/test';
test.beforeEach(async () => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
// A one-pixel PNG and a one-page PDF, small enough to keep inline.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
function pdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length 44 >>\nstream\nBT /F1 18 Tf 20 40 Td (Lesson one) Tj ET\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}
test('«ملفاتي» lists, uploads, previews inside the app, searches and deletes files', async ({page}) => {
  await page.goto('/demo/files');
  await expect(page.getByRole('heading', {name: 'ملفاتي', level: 1})).toBeVisible();
  await expect(page.getByText('واجب الرياضيات - الأسبوع الثالث.pdf')).toBeVisible();
  await page.getByLabel('رفع ملفات').setInputFiles({name: 'ورقة عمل.png', mimeType: 'image/png', buffer: png});
  await expect(page.getByText('ورقة عمل.png')).toBeVisible();
  await page
    .getByLabel('رفع ملفات')
    .setInputFiles({name: 'برنامج.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('x')});
  await expect(page.getByText(/نوع الملف غير مدعوم/)).toBeVisible();
  // Preview opens inside the page, without leaving it.
  const url = page.url();
  await page.getByRole('listitem').filter({hasText: 'ورقة عمل.png'}).getByRole('button', {name: 'معاينة'}).click();
  const preview = page.getByRole('dialog', {name: 'ورقة عمل.png'});
  await expect(preview.getByRole('img', {name: 'ورقة عمل.png'})).toBeVisible();
  expect(page.url()).toBe(url);
  await preview.getByRole('button', {name: 'إغلاق المعاينة'}).click();
  await expect(preview).toHaveCount(0);
  await page.getByLabel('رفع ملفات').setInputFiles({name: 'درس.pdf', mimeType: 'application/pdf', buffer: pdf()});
  await page.getByRole('listitem').filter({hasText: 'درس.pdf'}).getByRole('button', {name: 'معاينة'}).click();
  await expect(page.getByRole('dialog', {name: 'درس.pdf'}).locator('canvas')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByLabel('ابحث باسم الملف').fill('ورقة');
  await expect(page.getByText('واجب الرياضيات - الأسبوع الثالث.pdf')).toHaveCount(0);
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
