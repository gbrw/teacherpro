import {test, expect, type Locator} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/grades');
});
const paste = async (input: Locator, text: string) =>
  input.evaluate((el, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
  }, text);
test('autosave, zero, empty, invalid score recovery and keyboard navigation', async ({page}) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/api/grades')) requests.push(r.url());
  });
  const first = page.getByLabel('الفصل الأول علي حسن', {exact: true});
  await expect(page.getByTestId('final-ST-001')).toHaveText('82.5');
  await first.fill('0');
  await expect(page.getByRole('status')).toHaveText('الدرجات محفوظة');
  await expect(first).toHaveValue('0');
  await first.fill('');
  await expect(page.getByRole('status')).toHaveText('الدرجات محفوظة');
  await expect(page.getByTestId('final-ST-001')).toHaveText('—');
  await first.fill('101');
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('main').getByRole('alert')).toContainText('أدخل درجة');
  await first.fill('85');
  await expect(page.getByRole('status')).toHaveText('الدرجات محفوظة');
  await expect(page.getByTestId('final-ST-001')).toHaveText('83.33');
  await first.focus();
  await first.press('Enter');
  await expect(page.getByLabel('الفصل الأول محمد كريم', {exact: true})).toBeFocused();
  await first.focus();
  await first.press('Tab');
  await expect(page.getByLabel('نصف السنة علي حسن', {exact: true})).toBeFocused();
  expect(requests).toEqual([]);
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
});
test('Excel range paste validates all cells before autosave', async ({page}) => {
  const first = page.getByLabel('الفصل الأول علي حسن', {exact: true}),
    mid = page.getByLabel('نصف السنة علي حسن', {exact: true});
  await paste(first, '90\t80\n50\t0');
  await expect(first).toHaveValue('90');
  await expect(mid).toHaveValue('80');
  await expect(page.getByLabel('نصف السنة محمد كريم', {exact: true})).toHaveValue('0');
  await expect(page.getByRole('status')).toHaveText('الدرجات محفوظة');
  await paste(first, '99\t101');
  await expect(page.locator('main').getByRole('alert')).toContainText('لم تُطبّق أي خلية');
  await expect(first).toHaveValue('90');
  await expect(mid).toHaveValue('80');
});
test('custom column protects scores, can disable, archive and restore', async ({page}) => {
  await page.getByRole('button', {name: 'إضافة عمود', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم العمود', {exact: true}).fill('واجب تجريبي');
  await dialog.getByLabel('نوع العمود', {exact: true}).selectOption('homework');
  await dialog.getByLabel('الحد الأعلى', {exact: true}).fill('20');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  const cell = page.getByLabel('واجب تجريبي علي حسن', {exact: true});
  await cell.fill('15');
  await expect(page.getByRole('status')).toHaveText('الدرجات محفوظة');
  await page.getByRole('button', {name: 'تعديل عمود واجب تجريبي', exact: true}).click();
  await dialog.getByLabel('الحد الأعلى', {exact: true}).fill('10');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText('أقل من درجات محفوظة');
  await dialog.getByLabel('الحد الأعلى', {exact: true}).fill('20');
  await dialog.getByLabel('العمود مفعّل').uncheck();
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(cell).toBeDisabled();
  await expect(cell).toHaveValue('15');
  await page.getByRole('button', {name: 'أرشفة واجب تجريبي', exact: true}).click();
  await dialog.getByLabel('سبب العملية').fill('حفظ سجل الواجب السابق');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(cell).toHaveCount(0);
  await page.getByLabel('إظهار المؤرشف').check();
  await expect(cell).toHaveValue('15');
  await page.getByRole('button', {name: 'استعادة واجب تجريبي', exact: true}).click();
  await expect(cell).toBeDisabled();
  await expect(cell).toHaveValue('15');
});
test('policy references are protected and missing policy changes results', async ({page}) => {
  await expect(page.getByTestId('final-ST-004')).toHaveText('—');
  await page.getByRole('button', {name: 'أرشفة الفصل الأول', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('سبب العملية').fill('اختبار حماية السياسة');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText('العمود مستخدم');
  await dialog.getByRole('button', {name: 'إلغاء', exact: true}).click();
  await page.getByRole('button', {name: 'تعديل السياسة', exact: true}).click();
  await dialog.getByLabel('التعامل مع القيم الناقصة', {exact: true}).selectOption('zero');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(page.getByTestId('final-ST-004')).toHaveText('22');
});
test('new gradebook and closed historical year', async ({page}) => {
  await page.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الثاني'});
  await page.getByRole('button', {name: 'إنشاء سجل درجات', exact: true}).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(4);
  await page.getByLabel('السنة الدراسية', {exact: true}).selectOption({label: '2025–2026 · مغلقة'});
  await expect(page.getByLabel('الفصل الأول علي حسن', {exact: true})).toHaveValue('75');
  await expect(page.getByLabel('الفصل الأول علي حسن', {exact: true})).toBeDisabled();
  await expect(page.getByTestId('final-ST-001')).toHaveText('79');
  await expect(page.getByRole('button', {name: 'إضافة عمود', exact: true})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'تعديل السياسة', exact: true})).toBeDisabled();
});
