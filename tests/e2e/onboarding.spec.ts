import {test, expect, type Page} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/onboarding');
});
async function identity(page: Page) {
  await page.getByLabel('الاسم الكامل', {exact: false}).first().fill('أحمد علي');
  const inputs = page.locator('form input');
  await inputs.nth(1).fill('ثانوية النور');
  await inputs.nth(2).fill('صفوفي');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByLabel('بداية السنة')).toHaveValue(/^\d{4}-09-01$/);
}
test('academic: school type, branches and classes; each class comes with its curriculum subjects', async ({page}) => {
  await identity(page);
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('أضف صفًا واحدًا على الأقل.')).toBeVisible();
  await page.getByRole('radio', {name: 'أكاديمي'}).click();
  await page.getByRole('radio', {name: 'ثانوية (متوسطة وإعدادية)'}).click();
  await expect(page.getByRole('group', {name: 'المرحلة المتوسطة'})).toBeVisible();
  await expect(page.getByRole('group', {name: 'المرحلة الابتدائية'})).toHaveCount(0);
  await page.getByRole('checkbox', {name: 'الثالث المتوسط'}).check();
  await page.getByRole('checkbox', {name: 'السادس العلمي'}).check();
  await page.getByRole('checkbox', {name: 'الرابع الأدبي'}).check();
  const subjects = page.getByRole('list', {name: 'المواد السادس العلمي'});
  await expect(subjects).toContainText('الفيزياء');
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
  // Unticking a branch removes its classes; a class outside the ladder is still possible.
  await page.getByRole('checkbox', {name: 'الفرع الأدبي'}).uncheck();
  await expect(page.getByRole('list', {name: 'المواد الرابع الأدبي'})).toHaveCount(0);
  const cls = page.getByLabel('اسم الصف');
  await cls.fill('صف التقوية');
  await cls.press('Enter');
  await expect(page.getByRole('list', {name: 'الشعب صف التقوية'})).toContainText('أ');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('الثالث المتوسط: أ، ب')).toBeVisible();
  await expect(page.getByText('السادس العلمي: أ')).toBeVisible();
  await page.getByRole('button', {name: 'إنشاء مساحة العمل'}).click();
  await expect(page.getByRole('status')).toContainText('تمت المراجعة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
test('vocational: departments with three grades each, including a typed department', async ({page}) => {
  await identity(page);
  await page.getByRole('radio', {name: 'مهني'}).click();
  await expect(page.getByRole('radio', {name: 'ابتدائية'})).toHaveCount(0);
  await page.getByRole('checkbox', {name: 'تجميع وصيانة الحاسوب'}).check();
  await page.getByRole('checkbox', {name: 'الكهرباء', exact: true}).check();
  const computer = page.getByRole('group', {name: 'قسم تجميع وصيانة الحاسوب'});
  await expect(computer.getByRole('checkbox')).toHaveCount(3);
  await computer.getByRole('checkbox', {name: 'الأول المهني · تجميع وصيانة الحاسوب'}).check();
  await page.getByRole('checkbox', {name: 'الثالث المهني · الكهرباء'}).check();
  await expect(page.getByRole('list', {name: 'المواد الثالث المهني · الكهرباء'})).toContainText('التدريب العملي');
  const other = page.getByLabel('قسم آخر');
  await other.fill('الطباعة');
  await other.press('Enter');
  await page.getByRole('checkbox', {name: 'الثاني المهني · الطباعة'}).check();
  await page.getByRole('checkbox', {name: 'الكهرباء', exact: true}).uncheck();
  await expect(page.getByRole('list', {name: 'المواد الثالث المهني · الكهرباء'})).toHaveCount(0);
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('الأول المهني · تجميع وصيانة الحاسوب: أ')).toBeVisible();
  await expect(page.getByText('الثاني المهني · الطباعة: أ')).toBeVisible();
});
test('Islamic: six grades; switching education type keeps only the matching classes', async ({page}) => {
  await identity(page);
  await page.getByRole('radio', {name: 'إسلامي'}).click();
  const group = page.getByRole('group', {name: 'التعليم الإسلامي'});
  await expect(group.getByRole('checkbox')).toHaveCount(6);
  await group.getByRole('checkbox', {name: 'الخامس الإسلامي'}).check();
  await expect(page.getByRole('list', {name: 'المواد الخامس الإسلامي'})).toContainText('الفقه');
  await page.getByRole('radio', {name: 'أكاديمي'}).click();
  await page.getByRole('radio', {name: 'ابتدائية'}).click();
  await expect(page.getByRole('list', {name: 'المواد الخامس الإسلامي'})).toHaveCount(0);
  await page.getByRole('checkbox', {name: 'الرابع الابتدائي'}).check();
  await expect(page.getByRole('list', {name: 'المواد الرابع الابتدائي'})).toContainText('الاجتماعيات');
  await page.getByLabel('نهاية السنة').fill('2020-01-01');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.')).toBeVisible();
});
