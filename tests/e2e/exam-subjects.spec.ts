import {test, expect, type Page} from '@playwright/test';
// «قلم مسار»: each subject sees only its own tools (equations, chemistry, drawings, tables, Quran, poetry), and the
// paper lays itself out as A4 pages with «الصفحة ١ من ٢», «أجب عن N فقط» and a check before printing.
test.use({
  storageState: {
    cookies: [
      {
        name: 'masar-digits',
        value: 'arab',
        domain: 'localhost',
        path: '/',
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: 'Lax',
      },
    ],
    origins: [],
  },
});
async function showPreview(page: Page) {
  const tab = page.getByRole('tab', {name: 'معاينة الورقة'});
  if (await tab.isVisible()) await tab.click();
}
async function showEditor(page: Page) {
  const tab = page.getByRole('tab', {name: 'تعديل'});
  if (await tab.isVisible()) await tab.click();
}
async function newPaper(page: Page, subject: string) {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await page.getByLabel('رأس الورقة · يمين').fill(`المدرسة: ثانوية الاختبار\nالمادة: ${subject}\nالصف: الخامس`);
  return page.getByRole('article', {name: 'السؤال الأول'});
}
const paperOf = (page: Page) => page.getByRole('region', {name: 'معاينة الورقة'}).locator('.exam-paper');
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/exams');
});

test('mathematics: equations from the buttons, a ready drawing and a table; no Quran or poetry tools', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'الرياضيات');
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await expect(tools.getByRole('button', {name: 'معادلة'})).toBeVisible();
  await expect(tools.getByRole('button', {name: 'رسم جاهز'})).toBeVisible();
  await expect(tools.getByRole('button', {name: 'آيات قرآنية'})).toHaveCount(0);
  await expect(tools.getByRole('button', {name: 'صيغة كيميائية'})).toHaveCount(0);
  await q1.getByLabel('نص: السؤال الأول').fill('جد ناتج ما يأتي:');
  await tools.getByRole('button', {name: 'معادلة'}).click();
  const dialog = page.getByRole('dialog', {name: 'إدراج معادلة'});
  await dialog.getByRole('button', {name: 'a/b'}).click();
  await page.keyboard.type('3');
  await dialog.getByLabel('المعادلة').press('ArrowRight');
  await dialog.getByLabel('المعادلة').press('ArrowRight');
  await page.keyboard.type('4');
  await expect(dialog.getByRole('img', {name: 'المعاينة'}).locator('.katex .mfrac')).toBeVisible();
  await dialog.getByRole('button', {name: 'إدراج'}).click();
  await expect(dialog).toBeHidden();
  await expect(q1.getByLabel('نص: السؤال الأول')).toContainText('\\frac{3}{4}');
  await tools.getByRole('button', {name: 'رسم جاهز'}).click();
  await q1.getByLabel('قياس الزاوية (°): السؤال الأول').fill('55');
  await tools.getByRole('button', {name: 'جدول'}).click();
  await q1.getByLabel('الصف 1، العمود 1: السؤال الأول').fill('الزمن (s)');
  await q1.getByLabel('الصف 2، العمود 1: السؤال الأول').fill('...');
  await showPreview(page);
  const paper = paperOf(page);
  await expect(paper.locator('.exam-math .katex .mfrac')).toBeVisible();
  await expect(paper.getByRole('img', {name: 'زاوية على مستقيم'})).toBeVisible();
  await expect(paper.getByRole('img', {name: 'زاوية على مستقيم'})).toContainText('55°');
  await expect(paper.locator('table td').filter({hasText: 'الزمن (s)'})).toBeVisible();
});

test('chemistry: formulas written as read become proper chemistry, with the benzene ring', async ({page}) => {
  const q1 = await newPaper(page, 'الكيمياء');
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await tools.getByRole('button', {name: 'صيغة كيميائية'}).click();
  const dialog = page.getByRole('dialog', {name: 'إدراج صيغة كيميائية'});
  await dialog.getByLabel('الصيغة أو المعادلة الكيميائية').fill('H2SO4 + 2H2O');
  await dialog.getByRole('button', {name: '⇌'}).click();
  await page.keyboard.type('2H3O+ + SO4^2-');
  await dialog.getByRole('button', {name: 'إدراج'}).click();
  await tools.getByRole('button', {name: 'رسم جاهز'}).click();
  await showPreview(page);
  const paper = paperOf(page);
  await expect(paper.locator('.exam-math .katex')).toBeVisible();
  await expect(paper.locator('.exam-math')).not.toContainText('\\ce');
  await expect(paper.getByRole('img', {name: 'حلقة البنزين'})).toBeVisible();
});

test('Islamic education: a Quran passage numbered and framed, a hadith with its source; no equations', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'التربية الإسلامية');
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await expect(tools.getByRole('button', {name: 'معادلة'})).toHaveCount(0);
  await q1.getByLabel('نص: السؤال الأول').fill('اقرأ الآيات الكريمة الآتية ثم أجب:');
  await tools.getByRole('button', {name: 'آيات قرآنية'}).click();
  await q1
    .getByLabel('الآيات (كل آية في سطر، تُرقَّم تلقائيًا): السؤال الأول')
    .fill('قُلْ هُوَ اللَّهُ أَحَدٌ\nاللَّهُ الصَّمَدُ');
  await q1.getByLabel('المصدر، مثل: [سورة الإخلاص: ١-٤]: السؤال الأول').fill('[سورة الإخلاص: ١-٢]');
  await showPreview(page);
  const paper = paperOf(page);
  await expect(paper).toContainText('﴿قُلْ هُوَ اللَّهُ أَحَدٌ');
  await expect(paper).toContainText('۝٢﴾');
  await expect(paper).toContainText('[سورة الإخلاص: ١-٢]');
});

test('Arabic: poetry in two halves, a section heading, and «answer one question only» with the right total', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'اللغة العربية');
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await q1.getByLabel('عنوان قسم فوق السؤال: السؤال الأول').fill('الأدب والنصوص');
  await q1.getByLabel('نص: السؤال الأول').fill('اقرأ البيتين ثم أجب:');
  await q1.getByLabel('الدرجة: السؤال الأول').fill('20');
  await tools.getByRole('button', {name: 'أبيات شعر'}).click();
  await q1
    .getByLabel('الأبيات (كل بيت في سطر: الصدر | العجز): السؤال الأول')
    .fill('إذا غامرت في شرف مروم | فلا تقنع بما دون النجوم');
  await page.getByRole('button', {name: 'إضافة سؤال'}).click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await q2.getByLabel('نص: السؤال الثاني').fill('أعرب ما تحته خط');
  await q2.getByLabel('الدرجة: السؤال الثاني').fill('20');
  await page.getByText('تنسيق الورقة').click();
  await page.getByLabel(/أجب عن عدد من الأسئلة فقط/).fill('1');
  await expect(page.getByText('المجموع: ٢٠')).toBeVisible();
  await showPreview(page);
  const paper = paperOf(page);
  await expect(paper).toContainText('الأدب والنصوص:');
  await expect(paper.getByText('إذا غامرت في شرف مروم', {exact: true})).toBeVisible();
  await expect(paper.getByText('فلا تقنع بما دون النجوم', {exact: true})).toBeVisible();
  await expect(paper).toContainText('ملاحظة: أجب عن سؤال واحد فقط، لكل سؤال ٢٠ درجة');
  await expect(paper).toContainText('الدرجة الكلية: ٢٠');
});

test('a long paper runs over pages with «الصفحة ١ من ٢» and «يتبع ←», and can be made to fit one page', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'الفيزياء');
  await q1.getByLabel('نص: السؤال الأول').fill('اشرح ما يأتي:');
  await q1.getByLabel('الدرجة: السؤال الأول').fill('25');
  await q1.getByLabel('أسطر الإجابة: السؤال الأول').fill('28');
  await page.getByRole('button', {name: 'إضافة سؤال'}).click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await q2.getByLabel('نص: السؤال الثاني').fill('علل ما يأتي:');
  await q2.getByLabel('الدرجة: السؤال الثاني').fill('25');
  await q2.getByLabel('أسطر الإجابة: السؤال الثاني').fill('20');
  await showPreview(page);
  const paper = paperOf(page);
  await expect(paper.locator('.exam-page')).toHaveCount(2);
  await expect(paper.locator('.exam-page').first()).toContainText('الصفحة ١ من ٢');
  await expect(paper.locator('.exam-page').first()).toContainText('يتبع ←');
  await expect(paper.locator('.exam-page').last()).toContainText('الصفحة ٢ من ٢');
  await expect(paper.locator('.exam-page').last()).not.toContainText('يتبع');
  await showEditor(page);
  await page.getByText('تنسيق الورقة').click();
  await page.getByLabel(/اجعلها صفحة واحدة/).check();
  await q1.getByLabel('أسطر الإجابة: السؤال الأول').fill('18');
  await q2.getByLabel('أسطر الإجابة: السؤال الثاني').fill('14');
  await showPreview(page);
  await expect(paper.locator('.exam-page')).toHaveCount(1);
  await expect(paper).not.toContainText('الصفحة ١ من');
});

test('the check before printing lists a total that differs from the header and an empty question', async ({page}) => {
  const q1 = await newPaper(page, 'الرياضيات');
  await page.getByLabel('رأس الورقة · يسار').fill('الوقت: ساعتان\nالدرجة الكلية: ١٠٠');
  await q1.getByLabel('نص: السؤال الأول').fill('حل المعادلة');
  await q1.getByLabel('الدرجة: السؤال الأول').fill('25');
  await page.getByRole('button', {name: 'إضافة سؤال'}).click();
  const panel = page.getByText(/تنبيهات قبل الطباعة/);
  await expect(panel).toBeVisible();
  await panel.click();
  await expect(page.getByText('مجموع الدرجات (٢٥) لا يساوي الدرجة الكلية المكتوبة في الرأس (١٠٠).')).toBeVisible();
  await expect(page.getByText('السؤال الثاني فارغ.')).toBeVisible();
  await page.getByRole('button', {name: /^(PDF|طباعة \/ PDF)$/}).click();
  const check = page.getByRole('dialog', {name: 'راجع هذه الملاحظات قبل الطباعة'});
  await expect(check).toBeVisible();
  await check.getByRole('button', {name: 'رجوع للتعديل'}).click();
  await expect(check).toBeHidden();
});
