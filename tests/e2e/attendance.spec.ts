import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/attendance');
});
test('a weekly sheet from Sunday to Thursday: one tap cycles ✓, ✗, ت, ع, ج and empty', async ({page}) => {
  // The second week of every month lies wholly inside it, so its Sunday is always open whatever today is.
  await page.getByRole('tablist', {name: 'أسابيع الشهر'}).getByRole('tab').nth(1).click();
  await expect(page.getByRole('heading', {name: 'الحضور والغياب', level: 1})).toBeVisible();
  const table = page.getByRole('table', {name: 'الحضور والغياب'});
  const heads = table.locator('thead th');
  // The student column and the whole week from Sunday to Saturday; the whole table fits the screen.
  await expect(heads).toHaveCount(8);
  expect(await table.evaluate(t => t.scrollWidth <= t.parentElement!.clientWidth + 1)).toBe(true);
  await expect(heads.first()).toHaveText('الطالب');
  // Friday and Saturday are shown but closed.
  await expect(table.locator('thead')).toContainText('عطلة');
  const firstRow = table.locator('tbody tr').first().locator('td button');
  await expect(firstRow).toHaveCount(7);
  await expect(firstRow.nth(5)).toBeDisabled();
  await expect(firstRow.nth(6)).toBeDisabled();
  const cell = table.locator('tbody tr').first().locator('td button').first();
  await cell.click();
  await expect(cell).toHaveText('✓');
  await cell.click();
  await expect(cell).toHaveText('✗');
  for (const m of ['ت', 'ع', 'ج', '']) {
    await cell.click();
    await expect(cell).toHaveText(m);
  }
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
});
test('“all present” fills only the empty cells of a day', async ({page}) => {
  // The second week of every month lies wholly inside it, so its Sunday is always open whatever today is.
  await page.getByRole('tablist', {name: 'أسابيع الشهر'}).getByRole('tab').nth(1).click();
  const table = page.getByRole('table', {name: 'الحضور والغياب'});
  const first = table.locator('tbody tr').first().locator('td button').first();
  await first.click();
  await first.click();
  await expect(first).toHaveText('✗');
  await table
    .getByRole('button', {name: /تسجيل الجميع حاضرين/})
    .first()
    .click();
  await expect(first).toHaveText('✗');
  await expect(table.locator('tbody tr').nth(1).locator('td button').first()).toHaveText('✓');
  // The same button clears the ✓ marks again; the absence stays.
  await table
    .getByRole('button', {name: /إلغاء علامات الحضور/})
    .first()
    .click();
  await expect(table.locator('tbody tr').nth(1).locator('td button').first()).toHaveText('');
  await expect(first).toHaveText('✗');
});
test('each month is split into its weeks and an archived year is read-only', async ({page}) => {
  const weeks = page.getByRole('tablist', {name: 'أسابيع الشهر'}).getByRole('tab');
  expect(await weeks.count()).toBeGreaterThanOrEqual(4);
  await weeks.nth(1).click();
  await expect(weeks.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('السنة الدراسية').selectOption({index: 1});
  await expect(page.getByText('سنة مؤرشفة: للاطلاع فقط')).toBeVisible();
  const cells = page.getByRole('table', {name: 'الحضور والغياب'}).locator('tbody td button');
  if (await cells.count()) await expect(cells.first()).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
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
test('typing in a field never zooms on phones (16px text)', async ({page}) => {
  for (const field of await page.locator('select, input').all())
    expect(await field.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(
      test.info().project.name === 'mobile' ? 16 : 12
    );
});
test('the attendance sheet prints or exports the month without leaving the page', async ({page}) => {
  const wait = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Excel', exact: true}).click();
  expect((await wait).suggestedFilename()).toMatch(/\.xlsx$/);
});
