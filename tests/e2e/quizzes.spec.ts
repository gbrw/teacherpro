import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «الاختبارات الإلكترونية» in the demo: write a quiz, share it by link and QR code, and read and mark results.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/quizzes');
});
test('write a quiz with each question type and save it as a draft', async ({page}) => {
  await expect(page.getByRole('heading', {name: 'الاختبارات الإلكترونية', level: 1})).toBeVisible();
  await page.getByRole('button', {name: 'اختبار جديد'}).click();
  await page.getByLabel('عنوان الاختبار').fill('اختبار الجمع');
  await page.getByLabel('نص السؤال').first().fill('ناتج 2+2؟');
  await page.getByLabel('الاختيار 1', {exact: true}).fill('3');
  await page.getByLabel('الاختيار 2', {exact: true}).fill('4');
  await page.getByLabel('الإجابة الصحيحة: الاختيار 2').check();
  await page.getByRole('button', {name: 'صح أو خطأ'}).click();
  await page.getByLabel('نص السؤال').nth(1).fill('5 أكبر من 3');
  await page.getByRole('button', {name: 'مقالي'}).click();
  await page.getByLabel('نص السؤال').nth(2).fill('اشرح الجمع.');
  await expect(page.getByText('المجموع: 7 درجة')).toBeVisible();
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('تم الحفظ');
  await expect(page.getByRole('listitem').filter({hasText: 'اختبار الجمع'})).toContainText('مسودة');
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
test('share an open quiz by link and QR code, then mark an essay in the results', async ({page}) => {
  const row = page.getByRole('listitem').filter({hasText: 'الكسور'});
  await row.getByRole('button', {name: 'المشاركة'}).click();
  await expect(page.getByRole('textbox', {name: 'نسخ الرابط'})).toHaveValue(/\/q\/abcdef0123456789abcdef01$/);
  await expect(page.getByRole('img', {name: 'رمز QR للاختبار'})).toBeVisible();
  await page.getByRole('button', {name: 'رجوع'}).click();
  await row.getByRole('button', {name: 'النتائج'}).click();
  await expect(page.getByRole('table')).toContainText('علي حسن');
  await expect(page.getByText('غير مطابق لسجل الشعبة')).toBeVisible();
  await expect(page.getByText('نسبة الإجابات الصحيحة لكل سؤال')).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
test('no horizontal page scroll at phone width', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile', 'Phone layout only.');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ).toBeLessThanOrEqual(1);
});
