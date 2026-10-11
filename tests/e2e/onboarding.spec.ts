import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/onboarding');
});
test('teacher adds subjects, classes and sections one by one with clear messages', async ({page}) => {
  await page.getByLabel('الاسم الكامل', {exact: false}).first().fill('أحمد علي');
  const inputs = page.locator('form input');
  await inputs.nth(1).fill('مدرسة النور');
  await inputs.nth(2).fill('صفوفي');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByLabel('بداية السنة')).toHaveValue(/^\d{4}-09-01$/);
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('أضف مادة واحدة على الأقل.')).toBeVisible();
  const subject = page.getByLabel('اسم المادة');
  await subject.fill('الرياضيات');
  await subject.press('Enter');
  await subject.fill('العربية، الإنجليزية');
  await page.locator('section').filter({hasText: 'المواد'}).getByRole('button', {name: 'إضافة'}).click();
  await expect(page.getByRole('list', {name: 'المواد'}).getByRole('listitem')).toHaveCount(3);
  await subject.fill('الرياضيات');
  await subject.press('Enter');
  await expect(page.getByText('«الرياضيات» مضاف بالفعل.')).toBeVisible();
  await page.getByRole('button', {name: 'حذف العربية'}).click();
  await expect(page.getByRole('list', {name: 'المواد'}).getByRole('listitem')).toHaveCount(2);
  const cls = page.getByLabel('اسم الصف');
  await cls.fill('الأول المتوسط');
  await cls.press('Enter');
  await expect(page.getByRole('list', {name: 'الشعب الأول المتوسط'})).toContainText('أ');
  const section = page.getByLabel('اسم الشعبة الأول المتوسط');
  await section.fill('ب');
  await section.press('Enter');
  await expect(page.getByRole('list', {name: 'الشعب الأول المتوسط'}).getByRole('listitem')).toHaveCount(2);
  await page.getByLabel('نهاية السنة').fill('2020-01-01');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.')).toBeVisible();
  const start = await page.getByLabel('بداية السنة').inputValue();
  await page.getByLabel('نهاية السنة').fill(`${Number(start.slice(0, 4)) + 1}-06-30`);
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('الأول المتوسط: أ، ب')).toBeVisible();
  await expect(page.getByText('الرياضيات، الإنجليزية')).toBeVisible();
  await page.getByRole('button', {name: 'إنشاء مساحة العمل'}).click();
  await expect(page.getByRole('status')).toContainText('تمت المراجعة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
