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
  // The header starts folded once it has text.
  await page.getByText('رأس الورقة', {exact: true}).click();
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

test('a question saved to the bank comes back whole: branches, model answers and verses, with no added lines', async ({
  page,
}) => {
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByLabel('نص: السؤال الأول').fill('اقرأ الآيات ثم أجب:');
  await q1.getByRole('button', {name: 'من المصحف'}).click();
  const picker = q1.getByRole('group', {name: 'آيات من المصحف: السؤال الأول'});
  await picker.getByLabel('السورة: السؤال الأول').selectOption('112');
  await picker.getByLabel('من الآية: السؤال الأول').fill('1');
  await picker.getByLabel('إلى الآية: السؤال الأول').fill('2');
  await picker.getByRole('button', {name: 'اعرض الآيات في الورقة'}).click();
  await q1.getByRole('button', {name: 'إضافة فرع'}).click();
  await q1.getByLabel('نص: أ-').fill('ما معنى الصمد؟');
  await q1.getByRole('article', {name: 'أ-'}).getByText('نموذج الإجابة (لا يظهر للطالب)').click();
  await q1.getByLabel('نموذج الإجابة (لا يظهر للطالب): أ-').fill('السيد الذي يُقصد في الحوائج');
  await q1.getByRole('button', {name: /^حفظ في بنك الأسئلة: السؤال الأول/}).click();
  const panel = q1.getByRole('group', {name: 'حفظ في بنك الأسئلة: السؤال الأول'});
  await panel.getByRole('button', {name: 'حفظ في بنك الأسئلة'}).click();
  await expect(panel.getByRole('status')).toContainText('حُفظ 1 سؤال في البنك.');
  await page.getByText('إضافة من البنك').click();
  await page.getByRole('checkbox', {name: /^اختيار: اقرأ الآيات ثم أجب/}).check();
  await page.getByRole('button', {name: /إضافة 1/}).click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await expect(q2.getByLabel('نص: السؤال الثاني')).toContainText('اقرأ الآيات ثم أجب:');
  await expect(q2.getByLabel('نص: أ-')).toContainText('ما معنى الصمد؟');
  await expect(q2.getByLabel('نموذج الإجابة (لا يظهر للطالب): أ-')).toHaveValue('السيد الذي يُقصد في الحوائج');
  await expect(q2.getByLabel('رقم أول آية: السؤال الثاني')).toHaveValue('1');
  await expect(q2.getByLabel('أسطر الإجابة: السؤال الثاني')).toHaveValue('0');
});

test('questions, branches, the header and the format fold with an arrow', async ({page}) => {
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByLabel('نص: السؤال الأول').fill('عدد أركان الإسلام');
  await q1.getByRole('button', {name: 'إضافة فرع'}).click();
  const fold = q1.getByRole('button', {name: /^طي: السؤال الأول/});
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await fold.click();
  await expect(q1.getByLabel('نص: السؤال الأول')).toBeHidden();
  await expect(q1.getByRole('button', {name: /^فتح: السؤال الأول/})).toContainText('عدد أركان الإسلام · فرع واحد');
  await page.getByRole('button', {name: 'فتح الكل'}).click();
  await expect(q1.getByLabel('نص: السؤال الأول')).toBeVisible();
  await page.getByRole('button', {name: 'طي الكل'}).click();
  await expect(q1.getByLabel('نص: السؤال الأول')).toBeHidden();
  // The header folds the same way.
  await page.getByText('رأس الورقة', {exact: true}).click();
  await expect(page.getByLabel('رأس الورقة · يمين')).toBeHidden();
});

test('editing on the paper: type in place, format the selected words, set the font size and margins', async ({
  page,
}) => {
  await page.getByRole('button', {name: 'تحرير على الورقة'}).click();
  const paper = page.getByRole('region', {name: 'معاينة الورقة'}).locator('.exam-paper');
  const text = paper.getByRole('textbox', {name: 'نص: السؤال الأول'});
  await text.click();
  await page.keyboard.type('عدد أركان الإسلام');
  // The same text is in the question's own box.
  await showEditorTab(page);
  await expect(page.getByRole('article', {name: 'السؤال الأول'}).getByLabel('نص: السؤال الأول')).toContainText(
    'عدد أركان الإسلام'
  );
  await showPreviewTab(page);
  // Select «أركان» and make it bold from the toolbar.
  await text.evaluate(el => {
    const node = el.firstChild!;
    const at = node.textContent!.indexOf('أركان');
    const r = document.createRange();
    r.setStart(node, at);
    r.setEnd(node, at + 'أركان'.length);
    (el as HTMLElement).focus();
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.getByRole('toolbar', {name: 'تنسيق النص المحدد'}).getByRole('button', {name: 'عريض'}).click();
  await expect(text.locator('b')).toHaveText('أركان');
  const header = paper.getByRole('textbox', {name: 'رأس الورقة: وسط'});
  await header.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' - الدور الأول');
  await expect(page.getByLabel('رأس الورقة · وسط')).toHaveValue(/الدور الأول/);
  await page.getByText(/^إعدادات الورقة:/).click();
  const tools = page.getByRole('group', {name: /^إعدادات الورقة:/});
  await tools.getByRole('button', {name: 'تكبير الخط'}).click();
  await expect(tools.getByRole('group', {name: 'حجم الخط'})).toContainText('14');
  await tools.getByLabel('الهوامش').selectOption('narrow');
  // The printed copy is never editable.
  await expect(page.locator('#exam-export [contenteditable]')).toHaveCount(0);
  await page.screenshot({path: test.info().outputPath('paper-edit.png'), fullPage: false});
});
async function showEditorTab(page: import('@playwright/test').Page) {
  const tab = page.getByRole('tab', {name: 'تعديل'});
  if (await tab.isVisible()) await tab.click();
}
async function showPreviewTab(page: import('@playwright/test').Page) {
  const tab = page.getByRole('tab', {name: 'معاينة الورقة'});
  if (await tab.isVisible()) await tab.click();
}
