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
  await page.getByLabel('نص السؤال', {exact: true}).first().fill('ناتج 2+2؟');
  await page.getByLabel('الاختيار 1', {exact: true}).fill('3');
  await page.getByLabel('الاختيار 2', {exact: true}).fill('4');
  await page.getByLabel('الإجابة الصحيحة: الاختيار 2').check();
  await page.getByRole('button', {name: 'صح أو خطأ'}).click();
  await page.getByLabel('نص السؤال', {exact: true}).nth(1).fill('5 أكبر من 3');
  await page.getByRole('button', {name: 'مقالي'}).click();
  await page.getByLabel('نص السؤال', {exact: true}).nth(2).fill('اشرح الجمع.');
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
test('a question and its choices can be dictated by voice', async ({page}) => {
  // A fake microphone that "hears" one sentence.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    class FakeRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          const result = Object.assign([{transcript: 'ما عاصمة العراق'}], {isFinal: true});
          this.onresult?.({results: [result], resultIndex: 0});
          this.onend?.();
        }, 200);
      }
      stop() {}
      abort() {}
    }
    w.webkitSpeechRecognition = FakeRecognition;
    w.SpeechRecognition = FakeRecognition;
  });
  await page.goto('/demo/quizzes');
  await page.getByRole('button', {name: 'اختبار جديد'}).click();
  await page.getByRole('button', {name: 'تحدّث: نص السؤال'}).click();
  await expect(page.getByLabel('نص السؤال', {exact: true})).toHaveValue('ما عاصمة العراق');
  await page.getByRole('button', {name: 'تحدّث: الاختيار 1'}).click();
  await expect(page.getByLabel('الاختيار 1', {exact: true})).toHaveValue('ما عاصمة العراق');
});
test('reuse questions from the bank and print two paper models with an answer key', async ({page}) => {
  await page.getByRole('button', {name: 'بنك الأسئلة'}).click();
  await expect(page.getByRole('region', {name: 'بنك الأسئلة'})).toContainText('أيّ كسر يساوي النصف؟');
  await page.getByRole('button', {name: 'رجوع'}).click();
  await page.getByRole('button', {name: 'اختبار جديد'}).click();
  await page.getByRole('button', {name: 'إضافة من البنك'}).click();
  await page.getByRole('checkbox', {name: /اختيار: أيّ كسر يساوي النصف/}).check();
  await page.getByRole('button', {name: 'إضافة 1 إلى الاختبار'}).click();
  await expect(page.getByLabel('نص السؤال', {exact: true})).toHaveValue('أيّ كسر يساوي النصف؟');
  await page.getByRole('button', {name: 'رجوع'}).click();
  await page.getByRole('listitem').filter({hasText: 'الكسور'}).getByRole('button', {name: 'نماذج ورقية'}).click();
  const paper = page.getByRole('region', {name: /طباعة نماذج ورقية/});
  await expect(paper).toContainText('النموذج أ');
  await expect(paper).toContainText('النموذج ب');
  await expect(paper).toContainText('مفتاح الإجابة');
  await page.getByRole('button', {name: 'رجوع'}).click();
  await page.getByRole('listitem').filter({hasText: 'الكسور'}).getByRole('button', {name: 'النتائج'}).click();
  await expect(page.getByText('نقل درجات الاختبار إلى خانة في دفتر الدرجات', {exact: false})).toBeVisible();
});
