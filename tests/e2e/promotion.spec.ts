import {test, expect} from '@playwright/test';
test.beforeEach(async () => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
test('one button starts the new year: students move on, failing ones stay, the old year is archived', async ({
  page,
}) => {
  await page.goto('/demo/promotion');
  await expect(page.getByRole('heading', {name: 'بدء سنة دراسية جديدة', level: 1})).toBeVisible();
  await expect(page.getByLabel('اسم السنة')).toHaveValue('2027–2028');
  // «الأول» moves to «الثاني» by default; the last class leaves.
  await expect(page.getByLabel('وجهة ناجحي الأول')).toHaveValue(/.+/);
  await expect(page.getByLabel('وجهة ناجحي الثاني')).toHaveValue('');
  const summary = page.getByText(/سيُرحَّل \d+ طالبًا، ويبقى \d+ في صفوفهم، ويغادر \d+\./);
  await expect(summary).toBeVisible();
  await expect(page.getByText('يبقون في نفس الصف').first()).toBeVisible();
  await page.getByRole('button', {name: 'ابدأ السنة الجديدة'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('لا يمكن التراجع');
  const box = (await dialog.boundingBox())!,
    view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(4);
  await dialog.getByRole('button', {name: 'نعم، ابدأ السنة الجديدة'}).click();
  await expect(page.getByRole('heading', {name: /بدأت سنة 2027\u200e?–\u200e?2028/})).toBeVisible();
  await expect(page.getByText('رُحّلوا')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
test('the destination of passing students can be changed per class', async ({page}) => {
  await page.goto('/demo/promotion');
  const before = await page.getByText(/سيُرحَّل/).textContent();
  await page.getByLabel('وجهة ناجحي الأول').selectOption('');
  await expect(page.getByText(/سيُرحَّل/)).not.toHaveText(before!);
});
test('real routes fail closed without services', async ({page, request}) => {
  await page.goto('/promotion');
  await expect(page).toHaveURL(/\/setup$/);
  const r = await request.post('/api/rollover', {data: {confirmed: true}});
  expect(r.status()).toBe(503);
  expect((await r.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
});
