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
const subjects = (page: Page, cls: string) => page.getByRole('group', {name: `المواد ${cls}`});
test('academic: school type, branches and classes; the teacher ticks only the subjects they teach', async ({page}) => {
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
  // Curriculum subjects are offered, none ticked.
  const sixth = subjects(page, 'السادس العلمي');
  await expect(sixth.getByRole('checkbox', {name: 'الفيزياء'})).not.toBeChecked();
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('اختر مادة واحدة على الأقل تدرّسها في «الثالث المتوسط».')).toBeVisible();
  await subjects(page, 'الثالث المتوسط').getByRole('checkbox', {name: 'الرياضيات'}).check();
  await sixth.getByRole('checkbox', {name: 'الفيزياء'}).check();
  const extra = page.getByLabel('مادة اختصاص السادس العلمي');
  await extra.fill('اللغة الكردية');
  await extra.press('Enter');
  await expect(sixth.getByRole('checkbox', {name: 'اللغة الكردية'})).toBeChecked();
  const section = page.getByLabel('اسم الشعبة الثالث المتوسط');
  await section.fill('ب');
  await section.press('Enter');
  await expect(page.getByRole('list', {name: 'الشعب الثالث المتوسط'}).getByRole('listitem')).toHaveCount(2);
  // Unticking a branch removes its classes; a class outside the ladder offers the basic subjects.
  await page.getByRole('checkbox', {name: 'الفرع الأدبي'}).uncheck();
  await expect(subjects(page, 'الرابع الأدبي')).toHaveCount(0);
  const cls = page.getByLabel('اسم الصف');
  await cls.fill('صف التقوية');
  await cls.press('Enter');
  await expect(subjects(page, 'صف التقوية').getByRole('checkbox')).toHaveCount(4);
  await subjects(page, 'صف التقوية').getByRole('checkbox', {name: 'اللغة العربية'}).check();
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('الثالث المتوسط: أ، ب')).toBeVisible();
  await expect(page.getByText('الرياضيات، الفيزياء، اللغة الكردية، اللغة العربية')).toBeVisible();
  await page.getByRole('button', {name: 'إنشاء مساحة العمل'}).click();
  await expect(page.getByRole('status')).toContainText('تمت المراجعة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
test('vocational: departments with three grades each; basic subjects ticked, specialty typed', async ({page}) => {
  await identity(page);
  await page.getByRole('radio', {name: 'مهني'}).click();
  await expect(page.getByRole('radio', {name: 'ابتدائية'})).toHaveCount(0);
  await page.getByRole('checkbox', {name: 'تجميع وصيانة الحاسوب'}).check();
  await page.getByRole('checkbox', {name: 'الكهرباء', exact: true}).check();
  const computer = page.getByRole('group', {name: 'قسم تجميع وصيانة الحاسوب'});
  await expect(computer.getByRole('checkbox')).toHaveCount(3);
  await computer.getByRole('checkbox', {name: 'الأول المهني · تجميع وصيانة الحاسوب'}).check();
  const first = subjects(page, 'الأول المهني · تجميع وصيانة الحاسوب');
  await expect(first.getByRole('checkbox')).toHaveCount(4);
  await first.getByRole('checkbox', {name: 'الرياضيات'}).check();
  const specialty = page.getByLabel('مادة اختصاص الأول المهني · تجميع وصيانة الحاسوب');
  await specialty.fill('صيانة الحاسوب');
  await specialty.press('Enter');
  await expect(first.getByRole('checkbox', {name: 'صيانة الحاسوب'})).toBeChecked();
  await page.getByRole('checkbox', {name: 'الثالث المهني · الكهرباء'}).check();
  const other = page.getByLabel('قسم آخر');
  await other.fill('الطباعة');
  await other.press('Enter');
  await page.getByRole('checkbox', {name: 'الثاني المهني · الطباعة'}).check();
  await page.getByRole('checkbox', {name: 'الكهرباء', exact: true}).uncheck();
  await expect(subjects(page, 'الثالث المهني · الكهرباء')).toHaveCount(0);
  await subjects(page, 'الثاني المهني · الطباعة').getByRole('checkbox', {name: 'اللغة الإنكليزية'}).check();
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('الأول المهني · تجميع وصيانة الحاسوب: أ')).toBeVisible();
  await expect(page.getByText('الرياضيات، صيانة الحاسوب، اللغة الإنكليزية')).toBeVisible();
});
test('Islamic: six grades; switching education type keeps only the matching classes', async ({page}) => {
  await identity(page);
  await page.getByRole('radio', {name: 'إسلامي'}).click();
  const group = page.getByRole('group', {name: 'التعليم الإسلامي'});
  await expect(group.getByRole('checkbox')).toHaveCount(6);
  await group.getByRole('checkbox', {name: 'الخامس الإسلامي'}).check();
  await expect(subjects(page, 'الخامس الإسلامي').getByRole('checkbox', {name: 'الفقه', exact: true})).toBeVisible();
  await page.getByRole('radio', {name: 'أكاديمي'}).click();
  await page.getByRole('radio', {name: 'ابتدائية'}).click();
  await expect(subjects(page, 'الخامس الإسلامي')).toHaveCount(0);
  await page.getByRole('checkbox', {name: 'الرابع الابتدائي'}).check();
  await expect(subjects(page, 'الرابع الابتدائي').getByRole('checkbox', {name: 'الاجتماعيات'})).toBeVisible();
  await page.getByLabel('نهاية السنة').fill('2020-01-01');
  await page.getByRole('button', {name: 'التالي'}).click();
  await expect(page.getByText('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.')).toBeVisible();
});
