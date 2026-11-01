import {test, expect} from '@playwright/test';
// «جهة المدرسة»: an Islamic school chooses its endowment, and the official header follows it.
test('an Islamic school chooses the Sunni endowment for its header', async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/settings');
  const card = page.getByRole('region', {name: 'جهة المدرسة'});
  await expect(card.getByRole('radio', {name: 'وزارة التربية'})).toBeChecked();
  await card.getByRole('radio', {name: 'ديوان الوقف السني'}).check();
  await expect(card).toContainText('دائرة التعليم الديني والدراسات الإسلامية');
  await card.getByLabel(/السطر الثالث/).fill('مديرية التعليم الديني في بغداد');
  await card.getByRole('button', {name: 'حفظ جهة المدرسة'}).click();
  await expect(card.getByRole('status')).toContainText('حُفظت جهة المدرسة');
  await expect(card).toContainText('مديرية التعليم الديني في بغداد');
});
