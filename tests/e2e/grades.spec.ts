import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/grades');
});
const tab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('tablist', {name: 'أقسام سجل الدرجات'}).getByRole('tab', {name}).click();
test('the term sheet works like Excel: typing saves, results follow, Enter and arrows move', async ({page}) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/api/grades')) requests.push(r.url());
  });
  await tab(page, 'الفصلي والنتيجة');
  const first = page.getByLabel('علي حسن · الفصل الأول', {exact: true});
  await expect(page.getByTestId('final-ST-001')).toHaveText('82.5');
  await first.fill('85');
  await expect(page.getByText('سيُحفظ تلقائيًا…')).toHaveCount(0, {timeout: 5000});
  await expect(page.getByTestId('final-ST-001')).toHaveText('83.33');
  await first.fill('');
  await expect(page.getByTestId('final-ST-001')).toHaveText('—');
  await first.fill('85');
  await first.press('Enter');
  await expect(page.getByLabel('محمد كريم · الفصل الأول', {exact: true})).toBeFocused();
  await page.getByLabel('محمد كريم · الفصل الأول', {exact: true}).press('ArrowLeft');
  await expect(page.getByLabel('محمد كريم · نصف السنة', {exact: true})).toBeFocused();
  // Annual work, final grade and result are shown next to the term grades.
  const head = page.getByRole('table').locator('thead');
  for (const h of ['السعي السنوي', 'الدرجة النهائية', 'النتيجة']) await expect(head).toContainText(h);
  expect(requests).toEqual([]);
  const table = page.getByRole('table');
  expect(await table.evaluate(t => t.scrollWidth <= t.parentElement!.clientWidth + 1)).toBe(true);
});
test('daily and monthly sheets: the teacher adds and removes columns and months', async ({page}) => {
  await tab(page, 'يومي');
  page.once('dialog', d => d.accept('واجب يومي'));
  await page.getByRole('button', {name: 'إضافة عمود'}).click();
  const cell = page.getByLabel('علي حسن · واجب يومي', {exact: true});
  await expect(cell).toBeVisible();
  await cell.fill('9');
  await expect(cell).toHaveValue('9');
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف عمود واجب يومي'}).click();
  await expect(page.getByLabel('علي حسن · واجب يومي', {exact: true})).toHaveCount(0);
  await tab(page, 'شهري');
  await page.getByRole('button', {name: 'إضافة شهر'}).click();
  await page.getByRole('button', {name: 'إضافة شهر'}).click();
  await expect(page.getByRole('table').locator('thead')).toContainText('الشهر الأول');
  await expect(page.getByRole('table').locator('thead')).toContainText('الشهر الثاني');
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف عمود الشهر الثاني'}).click();
  await expect(page.getByRole('table').locator('thead')).not.toContainText('الشهر الثاني');
});
test('with exemption switched on in settings, annual work of 90 or more is exempt', async ({page}) => {
  await page.goto('/demo/settings');
  await page.getByLabel(/تفعيل نظام الإعفاء/).check();
  await page.getByRole('button', {name: 'حفظ بيانات المدرسة'}).click();
  await expect(page.getByRole('status')).toContainText('تم حفظ');
  await page.goto('/demo/grades');
  await tab(page, 'الفصلي والنتيجة');
  for (const name of ['الفصل الأول', 'نصف السنة', 'الفصل الثاني'])
    await page.getByLabel(`علي حسن · ${name}`, {exact: true}).fill('95');
  await expect(page.getByTestId('annual-ST-001')).toHaveText('95');
  await expect(page.getByTestId('final-ST-001')).toHaveText('95');
  await expect(page.getByRole('row').filter({hasText: 'علي حسن'})).toContainText('معفي');
});
test('a new grade book starts with daily and monthly columns; an archived year is read-only', async ({page}) => {
  await page.getByRole('combobox', {name: 'الصف', exact: true}).selectOption({label: 'الثاني'});
  await page.getByRole('button', {name: 'إنشاء سجل الدرجات'}).click();
  await expect(page.getByRole('table')).toBeVisible();
  await tab(page, 'يومي');
  for (const h of ['واجب يومي', 'نشاط', 'شفهي'])
    await expect(page.getByRole('table').locator('thead')).toContainText(h);
  await tab(page, 'شهري');
  await expect(page.getByRole('table').locator('thead th')).toHaveCount(4);
  await page.getByRole('combobox', {name: 'السنة الدراسية', exact: true}).selectOption({index: 1});
  await tab(page, 'الفصلي والنتيجة');
  await expect(page.getByLabel('علي حسن · الفصل الأول', {exact: true})).toBeDisabled();
});
