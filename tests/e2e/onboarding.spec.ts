import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/onboarding');
});
async function identity(page: import('@playwright/test').Page) {
  await page.getByLabel('الاسم الكامل', {exact: false}).first().fill('أحمد علي');
  const inputs = page.locator('form input');
  await inputs.nth(1).fill('ثانوية النور');
  await inputs.nth(2).fill('صفوفي');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByLabel('بداية السنة')).toHaveValue(/^\d{4}-09-01$/);
}
test('teacher picks the school type, branches and classes; each class comes with its curriculum subjects', async ({
  page,
}) => {
  await identity(page);
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('أضف صفًا واحدًا على الأقل.')).toBeVisible();
  await page.getByRole('radio', {name: 'ثانوية (متوسطة وإعدادية)'}).click();
  await expect(page.getByRole('group', {name: 'المرحلة المتوسطة'})).toBeVisible();
  await expect(page.getByRole('group', {name: 'المرحلة الابتدائية'})).toHaveCount(0);
  // Scientific and literary are chosen by default; vocational and Islamic can be added.
  await expect(page.getByRole('checkbox', {name: 'الرابع المهني'})).toHaveCount(0);
  await page.getByRole('checkbox', {name: 'الفرع الإسلامي'}).check();
  await page.getByRole('checkbox', {name: 'الثالث المتوسط'}).check();
  await page.getByRole('checkbox', {name: 'الرابع الإسلامي'}).check();
  await page.getByRole('checkbox', {name: 'السادس العلمي'}).check();
  const subjects = page.getByRole('list', {name: 'المواد السادس العلمي'});
  await expect(subjects).toContainText('الفيزياء');
  await expect(page.getByRole('list', {name: 'المواد الرابع الإسلامي'})).toContainText('الفقه');
  await page.getByRole('button', {name: 'حذف الحاسوب'}).last().click();
  await expect(subjects).not.toContainText('الحاسوب');
  const extra = page.getByLabel('اسم المادة السادس العلمي');
  await extra.fill('اللغة الكردية');
  await extra.press('Enter');
  await expect(subjects).toContainText('اللغة الكردية');
  const section = page.getByLabel('اسم الشعبة الثالث المتوسط');
  await section.fill('ب');
  await section.press('Enter');
  await expect(page.getByRole('list', {name: 'الشعب الثالث المتوسط'}).getByRole('listitem')).toHaveCount(2);
  // A class outside the ladder is still possible.
  const cls = page.getByLabel('اسم الصف');
  await cls.fill('صف التقوية');
  await cls.press('Enter');
  await expect(page.getByRole('list', {name: 'الشعب صف التقوية'})).toContainText('أ');
  // Unticking a branch removes its classes.
  await page.getByRole('checkbox', {name: 'الفرع الإسلامي'}).uncheck();
  await expect(page.getByRole('list', {name: 'المواد الرابع الإسلامي'})).toHaveCount(0);
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('الثالث المتوسط: أ، ب')).toBeVisible();
  await expect(page.getByText('السادس العلمي: أ')).toBeVisible();
  await expect(page.getByText('ثانوية (متوسطة وإعدادية)')).toBeVisible();
  await page.getByRole('button', {name: 'إنشاء مساحة العمل'}).click();
  await expect(page.getByRole('status')).toContainText('تمت المراجعة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
test('a primary school lists the six primary classes and validates dates', async ({page}) => {
  await identity(page);
  await page.getByRole('radio', {name: 'ابتدائية'}).click();
  const group = page.getByRole('group', {name: 'المرحلة الابتدائية'});
  await expect(group.getByRole('checkbox')).toHaveCount(6);
  await expect(page.getByRole('group', {name: 'فروع الإعدادية'})).toHaveCount(0);
  await group.getByRole('checkbox', {name: 'الرابع الابتدائي'}).check();
  await expect(page.getByRole('list', {name: 'المواد الرابع الابتدائي'})).toContainText('الاجتماعيات');
  await page.getByLabel('نهاية السنة').fill('2020-01-01');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.')).toBeVisible();
});
