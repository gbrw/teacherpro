import {test, expect} from '@playwright/test';
// «من المصحف»: pick a surah and verses «من … إلى …», show them on the paper or turn them into a memorization
// question whose answer model holds the verses. The verse source is mocked here; the real one is api.alquran.cloud.
const verses = [
  {n: 1, text: 'قُلْ هُوَ اللَّهُ أَحَدٌ'},
  {n: 2, text: 'اللَّهُ الصَّمَدُ'},
  {n: 3, text: 'لَمْ يَلِدْ وَلَمْ يُولَدْ'},
];
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.route('**/api/quran?*', route => {
    const p = new URL(route.request().url()).searchParams;
    expect(p.get('surah')).toBe('112');
    const from = Number(p.get('from')),
      to = Number(p.get('to'));
    return route.fulfill({json: {verses: verses.filter(v => v.n >= from && v.n <= to)}});
  });
  await page.goto('/demo/exams');
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await page.getByLabel('رأس الورقة · يمين').fill('المدرسة: ثانوية الاختبار\nالمادة: التربية الإسلامية\nالصف: الخامس');
});
const preview = async (page: import('@playwright/test').Page) => {
  const tab = page.getByRole('tab', {name: 'معاينة الورقة'});
  if (await tab.isVisible()) await tab.click();
  return page.getByRole('region', {name: 'معاينة الورقة'}).locator('.exam-paper');
};

test('verses from the mushaf go on the paper numbered, with their source', async ({page}) => {
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByRole('button', {name: 'من المصحف'}).click();
  const picker = q1.getByRole('group', {name: 'آيات من المصحف: السؤال الأول'});
  await picker.getByLabel('السورة: السؤال الأول').selectOption('112');
  await picker.getByLabel('من الآية: السؤال الأول').fill('2');
  await picker.getByLabel('إلى الآية: السؤال الأول').fill('3');
  await picker.getByRole('button', {name: 'اعرض الآيات في الورقة'}).click();
  await expect(picker).toBeHidden();
  await expect(q1.getByLabel('رقم أول آية: السؤال الأول')).toHaveValue('2');
  const paper = await preview(page);
  await expect(paper).toContainText('﴿اللَّهُ الصَّمَدُ');
  await expect(paper).toContainText('۝٢');
  await expect(paper).toContainText('۝٣﴾');
  await expect(paper).toContainText('[سورة الإخلاص: ٢-٣]');
});

test('a memorization question «اكتب من … إلى …» keeps the verses as its model answer', async ({page}) => {
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByRole('button', {name: 'من المصحف'}).click();
  const picker = q1.getByRole('group', {name: 'آيات من المصحف: السؤال الأول'});
  await picker.getByLabel('السورة: السؤال الأول').selectOption('112');
  await picker.getByLabel('من الآية: السؤال الأول').fill('1');
  await picker.getByLabel('إلى الآية: السؤال الأول').fill('3');
  // The last verse is past the end of the surah: no request is made.
  await picker.getByLabel('إلى الآية: السؤال الأول').fill('9');
  await expect(picker.getByLabel('إلى الآية: السؤال الأول')).toHaveValue('4');
  await picker.getByLabel('إلى الآية: السؤال الأول').fill('3');
  await picker.getByRole('button', {name: 'سؤال حفظ (اكتب من … إلى …)'}).click();
  await expect(q1.getByLabel('نص: السؤال الأول')).toContainText(
    'اكتب من قوله تعالى: ﴿قُلْ هُوَ اللَّهُ …﴾ إلى قوله تعالى: ﴿… وَلَمْ يُولَدْ﴾'
  );
  const paper = await preview(page);
  await expect(paper).toContainText('اكتب من قوله تعالى');
  await expect(paper).not.toContainText('اللَّهُ الصَّمَدُ');
  await page.getByLabel('نموذج الإجابة', {exact: true}).check();
  await expect(paper).toContainText('اللَّهُ الصَّمَدُ (٢)');
  await expect(paper).toContainText('سورة الإخلاص: ١-٣');
});

test('a paper question is saved to the question bank, with its right answer picked', async ({page}) => {
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByLabel('نوع السؤال: السؤال الأول').selectOption('truefalse');
  await q1.getByLabel('نص: السؤال الأول').fill('الصدقة تطهر المال.');
  await q1.getByRole('button', {name: /^حفظ في بنك الأسئلة: السؤال الأول/}).click();
  const panel = q1.getByRole('group', {name: 'حفظ في بنك الأسئلة: السؤال الأول'});
  await expect(panel.getByLabel('الصف')).toHaveValue('الخامس');
  const save = panel.getByRole('button', {name: 'حفظ في بنك الأسئلة'});
  await expect(save).toBeDisabled();
  await panel.getByLabel('الإجابة الصحيحة').selectOption('true');
  await save.click();
  await expect(panel.getByRole('status')).toContainText('حُفظ 1 سؤال في البنك.');
});
