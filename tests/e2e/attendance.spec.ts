import {test, expect, type Page} from '@playwright/test';
const statusNames = {present: 'حاضر', absent: 'غائب', late: 'متأخر', excused: 'مجاز'} as const;
type Status = keyof typeof statusNames | '';
const group = (page: Page, name: string) => page.getByRole('group', {name: `حالة الحضور ${name}`, exact: true});
// Status is chosen with one tap; tapping the selected status again clears it.
async function choose(page: Page, name: string, state: Status) {
  if (state) return group(page, name).getByRole('button', {name: statusNames[state], exact: true}).click();
  const pressed = group(page, name).locator('[aria-pressed="true"]');
  if (await pressed.count()) await pressed.click();
}
async function expectStatus(page: Page, name: string, state: Status) {
  if (!state) return expect(group(page, name).locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(group(page, name).getByRole('button', {name: statusNames[state], exact: true})).toHaveAttribute(
    'aria-pressed',
    'true'
  );
}
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/attendance');
});
test('autosave states, notes, clearing and saved student history', async ({page}) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/api/attendance')) requests.push(r.url());
  });
  const state = 'محمد كريم';
  await expectStatus(page, state, '');
  await choose(page, state, 'absent');
  await page.getByLabel('ملاحظة الحضور محمد كريم', {exact: true}).fill('غياب بسبب ظرف عائلي');
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  await page.getByRole('button', {name: 'تاريخ حضور الطالب · محمد كريم', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('غياب بسبب ظرف عائلي', {exact: true})).toBeVisible();
  await expect(dialog.getByText(/2026-10-08/)).toBeVisible();
  await dialog.getByRole('button', {name: 'إغلاق', exact: true}).click();
  await choose(page, state, 'late');
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  await choose(page, state, 'excused');
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  await choose(page, state, '');
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  expect(requests).toEqual([]);
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
});
test('creates unmarked sessions and explicitly fills only unmarked records', async ({page}) => {
  await page.getByLabel('تاريخ الجلسة', {exact: true}).fill('2026-10-10');
  await page.getByRole('button', {name: 'إنشاء جلسة حضور', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('تسجيل جميع طلاب الجلسة حاضرًا عند الإنشاء')).not.toBeChecked();
  await dialog.getByRole('button', {name: 'تأكيد العملية', exact: true}).click();
  const ali = 'علي حسن',
    moh = 'محمد كريم';
  await expectStatus(page, ali, '');
  await expectStatus(page, moh, '');
  await choose(page, ali, 'absent');
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  await page.getByRole('button', {name: 'حاضر للخانات غير المسجلة المعروضة', exact: true}).click();
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  await expectStatus(page, ali, 'absent');
  await expectStatus(page, moh, 'present');
  await expect(page.getByRole('button', {name: 'إضافة الطلاب الجدد للجلسة (0)', exact: true})).toBeDisabled();
});
test('optional present default, subject isolation and date range validation', async ({page}) => {
  await page.getByLabel('المادة', {exact: true}).selectOption({label: 'الرياضيات'});
  await page.getByRole('button', {name: 'إنشاء جلسة حضور', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('تسجيل جميع طلاب الجلسة حاضرًا عند الإنشاء').check();
  await dialog.getByRole('button', {name: 'تأكيد العملية', exact: true}).click();
  await expectStatus(page, 'محمد كريم', 'present');
  await page.getByLabel('المادة', {exact: true}).selectOption('');
  await expectStatus(page, 'محمد كريم', '');
  await page.getByLabel('تاريخ الجلسة', {exact: true}).fill('2027-08-01');
  await page.getByRole('button', {name: 'إنشاء جلسة حضور', exact: true}).click();
  await dialog.getByRole('button', {name: 'تأكيد العملية', exact: true}).click();
  await expect(dialog.getByRole('alert')).toContainText('داخل السنة الدراسية');
  await dialog.getByRole('button', {name: 'إلغاء', exact: true}).click();
});
test('archives and restores sessions without losing notes', async ({page}) => {
  await page.getByLabel('ملاحظة الحضور علي حسن', {exact: true}).fill('ملاحظة محفوظة');
  await expect(page.getByRole('status')).toHaveText('الحضور محفوظ');
  await page.getByRole('button', {name: 'أرشفة الجلسة', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('سبب العملية').fill('أرشفة سجل تجريبي');
  await dialog.getByRole('button', {name: 'تأكيد العملية', exact: true}).click();
  await expect(page.getByRole('button', {name: 'إنشاء جلسة حضور', exact: true})).toBeDisabled();
  await page.getByLabel('إظهار الجلسات المؤرشفة').check();
  await expect(group(page, 'علي حسن').getByRole('button').first()).toBeDisabled();
  await expect(page.getByLabel('ملاحظة الحضور علي حسن', {exact: true})).toHaveValue('ملاحظة محفوظة');
  await page.getByRole('button', {name: 'استعادة الجلسة', exact: true}).click();
  await expect(group(page, 'علي حسن').getByRole('button').first()).toBeEnabled();
  await expect(page.getByLabel('ملاحظة الحضور علي حسن', {exact: true})).toHaveValue('ملاحظة محفوظة');
});
test('period reports, section filters and closed historical attendance', async ({page}) => {
  await page.getByLabel('من تاريخ', {exact: true}).fill('2026-10-08');
  await page.getByLabel('إلى تاريخ', {exact: true}).fill('2026-10-09');
  const report = page.getByRole('table', {name: 'تقرير الحضور لفترة'});
  await expect(report.locator('tbody tr')).toHaveCount(2);
  const ali = report.getByRole('row').filter({hasText: 'ST-001'});
  await expect(ali).toContainText('100.0%');
  const moh = report.getByRole('row').filter({hasText: 'ST-003'});
  await expect(moh).toContainText('0.0%');
  await page.getByLabel('من تاريخ', {exact: true}).fill('2026-10-10');
  await expect(page.locator('main').getByRole('alert')).toContainText('البداية لا تتجاوز النهاية');
  await page.getByLabel('الشعب', {exact: true}).selectOption({label: 'ب'});
  await page.getByRole('button', {name: 'إنشاء جلسة حضور', exact: true}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'تأكيد العملية', exact: true}).click();
  await expect(group(page, 'زينب أحمد')).toBeVisible();
  await expect(group(page, 'علي حسن')).toHaveCount(0);
  await page.getByLabel('السنة الدراسية', {exact: true}).selectOption({label: '2025–2026 · مغلقة'});
  await expectStatus(page, 'علي حسن', 'late');
  await expect(group(page, 'علي حسن').getByRole('button').first()).toBeDisabled();
  await expect(page.getByRole('button', {name: 'أرشفة الجلسة', exact: true})).toBeDisabled();
});
test('actual attendance routes fail closed when services are unconfigured', async ({page, request}) => {
  await page.goto('/attendance');
  await expect(page).toHaveURL(/\/setup$/);
  for (const method of ['get', 'post'] as const) {
    const r = await request[method]('/api/attendance', method === 'post' ? {data: {action: 'session.create'}} : {});
    expect(r.status()).toBe(503);
    expect((await r.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
  }
});
