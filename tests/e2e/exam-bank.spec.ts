import {test, expect} from '@playwright/test';
// The exam designer offers only the teacher's own classes and each class's subjects, and adds questions from the bank.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/exams');
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
});
test('the header offers each class its own subjects', async ({page}) => {
  // The header starts folded once it has text.
  await page.getByText('رأس الورقة', {exact: true}).click();
  const cls = page.getByRole('combobox', {name: 'الصفوف', exact: true});
  const subject = page.getByRole('combobox', {name: 'المواد', exact: true});
  await expect(cls.locator('option')).toHaveText(['الأول', 'الثاني']);
  await expect(subject.locator('option')).toHaveText(['الرياضيات']);
  await cls.selectOption('الثاني');
  await expect(subject.locator('option')).toHaveText(['الرياضيات', 'اللغة العربية']);
});
test('questions picked from the bank join the paper', async ({page}) => {
  await page.getByText('إضافة من البنك').click();
  await page.getByRole('checkbox', {name: 'اختيار: أيّ كسر يساوي النصف؟'}).check();
  await page.getByRole('button', {name: /إضافة 1/}).click();
  await expect(page.getByRole('article', {name: 'السؤال الثاني'})).toContainText('أيّ كسر يساوي النصف؟');
});
