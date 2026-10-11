import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/promotion');
});
test('preview, explicit confirmation and execution preserve the source and reserve destination enrollments', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/api/promotion')) requests.push(r.url());
  });
  await expect(page.getByLabel('القرار علي حسن', {exact: true})).toHaveValue('promote');
  await expect(page.getByLabel('القرار محمد كريم', {exact: true})).toHaveValue('repeat');
  await expect(page.getByLabel('الصف الجديد محمد كريم', {exact: true})).toHaveValue(
    '80000000-0000-4000-8000-000000000003'
  );
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  const table = page.getByRole('table', {name: 'معاينة محفوظة'});
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.getByText('لم يُنشأ', {exact: true})).toHaveCount(2);
  await expect(page.getByRole('button', {name: 'تنفيذ الترحيل', exact: true})).toBeDisabled();
  await page.getByLabel('أؤكد مراجعة جميع القرارات والصفوف والشعب الجديدة').check();
  await page.getByRole('button', {name: 'تنفيذ الترحيل', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/2027–2028/)).toBeVisible();
  await dialog.getByRole('button', {name: 'إلغاء', exact: true}).click();
  await expect(table.getByText('لم يُنشأ', {exact: true})).toHaveCount(2);
  await page.getByRole('button', {name: 'تنفيذ الترحيل', exact: true}).click();
  await dialog.getByRole('button', {name: 'تأكيد العملية', exact: true}).click();
  await expect(table.getByText('تم إنشاؤه', {exact: true})).toHaveCount(2);
  await expect(page.getByRole('heading', {name: 'دفعة منفذة', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: 'تنفيذ الترحيل', exact: true})).toHaveCount(0);
  await page.getByRole('button', {name: 'إنشاء معاينة جديدة', exact: true}).click();
  await expect(page.getByLabel('القرار علي حسن', {exact: true})).toHaveValue('skip');
  await expect(page.getByLabel('القرار علي حسن', {exact: true})).toBeDisabled();
  await expect(page.getByLabel('القرار محمد كريم', {exact: true})).toBeDisabled();
  await expect(
    page.locator('article').filter({has: page.getByRole('heading', {name: 'علي حسن', exact: true})})
  ).toContainText('82.5');
  expect(requests).toEqual([]);
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
});
test('manual override and incomplete results require a reason and show final choices in preview', async ({page}) => {
  await page.getByLabel('الشعبة المصدر', {exact: true}).selectOption({label: 'ب'});
  const decision = page.getByLabel('القرار نور حسين', {exact: true});
  await expect(decision).toHaveValue('skip');
  await decision.selectOption('promote');
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('خمسة أحرف');
  await page.getByLabel('سبب تغيير الاقتراح نور حسين', {exact: true}).fill('قرار بعد مراجعة امتحانه');
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  const row = page.getByRole('table', {name: 'معاينة محفوظة'}).getByRole('row').filter({hasText: 'نور حسين'});
  await expect(row).toContainText('استبعاد من الدفعة');
  await expect(row).toContainText('ترحيل');
  await expect(row).toContainText('قرار بعد مراجعة امتحانه');
  await expect(row).toContainText('لم يُنشأ');
});
test('a newer preview makes the earlier immutable batch stale', async ({page}) => {
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  await page.getByRole('button', {name: 'إنشاء معاينة جديدة', exact: true}).click();
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  await page.getByRole('button', {name: 'عرض الدفعة', exact: true}).last().click();
  await expect(page.locator('main').getByRole('alert')).toContainText('تغيّرت البيانات');
  await expect(page.getByRole('button', {name: 'تنفيذ الترحيل', exact: true})).toHaveCount(0);
});
test('suggestions show the overall result and skip-only drafts cannot silently promote students', async ({page}) => {
  await expect(
    page.locator('article').filter({has: page.getByRole('heading', {name: 'محمد كريم', exact: true})})
  ).toContainText('النتيجة العامة: راسب');
  await expect(page.getByLabel('المادة المرجعية للاقتراح', {exact: true})).toHaveCount(0);
  for (const name of ['علي حسن', 'محمد كريم']) {
    await page.getByLabel('القرار ' + name, {exact: true}).selectOption('skip');
    await page.getByLabel('سبب تغيير الاقتراح ' + name, {exact: true}).fill('تأجيل القرار بعد المراجعة');
  }
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('طالبًا واحدًا');
  await page.getByLabel('القرار علي حسن', {exact: true}).selectOption('promote');
  await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
  await expect(page.getByRole('table', {name: 'معاينة محفوظة'}).locator('tbody tr')).toHaveCount(2);
});
test('offline operations are blocked and real routes fail closed without services', async ({
  page,
  context,
  request,
}) => {
  await context.setOffline(true);
  await expect(page.locator('main').getByRole('alert')).toContainText('يتطلب اتصالًا');
  await expect(page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true})).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true})).toBeEnabled();
  await page.goto('/promotion');
  await expect(page).toHaveURL(/\/setup$/);
  const r = await request.post('/api/promotion', {data: {action: 'promotion.execute'}});
  expect(r.status()).toBe(503);
  expect((await r.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
});
