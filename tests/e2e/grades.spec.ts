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
test('daily grades go under their date without an average; each term has two months (a third can be added) and its average fills the term grade', async ({
  page,
}) => {
  await tab(page, 'يومي');
  page.once('dialog', d => d.accept('واجب'));
  await page.getByRole('button', {name: 'نوع جديد'}).click();
  await expect(page.getByRole('tab', {name: 'واجب', exact: true})).toHaveAttribute('aria-selected', 'true');
  const head = page.getByRole('table').locator('thead');
  await expect(head).toContainText('عطلة');
  const row = page.getByRole('row').filter({hasText: 'علي حسن'});
  await row.locator('input:not([disabled])').first().fill('9');
  await expect(page.getByText('سيُحفظ تلقائيًا…')).toHaveCount(0, {timeout: 5000});
  await expect(head).not.toContainText('المعدل');
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف عمود واجب'}).click();
  await expect(page.getByRole('tab', {name: 'واجب', exact: true})).toHaveCount(0);
  await tab(page, 'شهري');
  for (const h of [
    'الفصل الأول',
    'الفصل الثاني',
    'الشهر الأول',
    'الشهر الثاني',
    'معدل الفصل الأول',
    'معدل الفصل الثاني',
  ])
    await expect(head).toContainText(h);
  await expect(head).not.toContainText('الشهر الثالث');
  await page.getByLabel('علي حسن · الفصل الأول · الشهر الأول', {exact: true}).fill('80');
  await page.getByLabel('علي حسن · الفصل الأول · الشهر الثاني', {exact: true}).fill('70');
  await expect(row.getByTestId(/^term-average-0-/)).toHaveText('75', {timeout: 5000});
  await page.getByRole('button', {name: 'إضافة شهر ثالث إلى الفصل الأول'}).click();
  await page.getByLabel('علي حسن · الفصل الأول · الشهر الثالث', {exact: true}).fill('90');
  await expect(row.getByTestId(/^term-average-0-/)).toHaveText('80', {timeout: 5000});
  // Removing the third month takes its grade out of the average again.
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف الشهر الثالث من الفصل الأول'}).click();
  await expect(head).not.toContainText('الشهر الثالث');
  await expect(row.getByTestId(/^term-average-0-/)).toHaveText('75', {timeout: 5000});
  await page.getByRole('button', {name: 'إضافة شهر ثالث إلى الفصل الأول'}).click();
  await expect(page.getByLabel('علي حسن · الفصل الأول · الشهر الثالث', {exact: true})).toHaveValue('', {timeout: 5000});
  await page.getByLabel('علي حسن · الفصل الأول · الشهر الثالث', {exact: true}).fill('90');
  await expect(row.getByTestId(/^term-average-0-/)).toHaveText('80', {timeout: 5000});
  // The term average is written into «الفصل الأول» on the term sheet.
  await tab(page, 'الفصلي والنتيجة');
  await expect(page.getByLabel('علي حسن · الفصل الأول', {exact: true})).toHaveValue('80');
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
  await expect(page.getByRole('row').filter({hasText: 'علي حسن'})).toContainText('معفو');
});
test('a new grade book starts with daily kinds and the months of the year; an archived year is read-only', async ({
  page,
}) => {
  await page.getByRole('combobox', {name: 'الصف', exact: true}).selectOption({label: 'الثاني'});
  await page.getByRole('button', {name: 'إنشاء سجل الدرجات'}).click();
  await expect(page.getByRole('table')).toBeVisible();
  await tab(page, 'يومي');
  for (const h of ['واجب يومي', 'نشاط', 'شفهي'])
    await expect(page.getByRole('tab', {name: h, exact: true})).toBeVisible();
  await tab(page, 'شهري');
  await expect(page.getByRole('table').locator('thead')).toContainText('الفصل الثاني');
  await page.getByRole('combobox', {name: 'السنة الدراسية', exact: true}).selectOption({index: 1});
  await tab(page, 'الفصلي والنتيجة');
  await expect(page.getByLabel('علي حسن · الفصل الأول', {exact: true})).toBeDisabled();
});
test('each grade sheet prints or exports itself: daily, monthly, and the term sheet', async ({page}) => {
  if (test.info().project.name !== 'mobile') {
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printed = document.querySelector('.print-root')?.textContent ?? '';
        window.dispatchEvent(new Event('afterprint'));
      };
    });
    await tab(page, 'يومي');
    await page.getByRole('button', {name: 'طباعة', exact: true}).click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', /واجب يومي/);
    await tab(page, 'شهري');
    await page.getByRole('button', {name: 'طباعة', exact: true}).click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', /معدل الفصل الأول/);
  }
  await tab(page, 'الفصلي والنتيجة');
  const wait = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Excel', exact: true}).click();
  expect((await wait).suggestedFilename()).toMatch(/\.xlsx$/);
  if (test.info().project.name === 'mobile') {
    // iPhone: a PDF for the share sheet.
    const pdf = page.waitForEvent('download');
    await page.getByRole('button', {name: 'طباعة / PDF'}).click();
    expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  } else {
    // Computers and Android: the sheet alone goes to the print dialog.
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printed = document.querySelector('.print-root')?.textContent ?? '';
      };
    });
    await page.getByRole('button', {name: 'طباعة', exact: true}).click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', /علي حسن/);
  }
});
test('the grade book has a change history panel that explains itself in the demo', async ({page}) => {
  const history = page.locator('details').filter({hasText: 'سجل التعديلات'});
  await expect(history).toBeVisible();
  await history.locator('summary').click();
  await expect(history).toContainText('من غيّرها ومتى');
});
