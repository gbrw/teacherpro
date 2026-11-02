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
  // The header starts folded once it has text.
  await page.getByText('رأس الورقة', {exact: true}).click();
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
  await tools.getByRole('button', {name: 'جدول', exact: true}).click();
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

test('Islamic education: verses from any number with underlined words, a hadith, basmala and the answer copy', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'التربية الإسلامية');
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await expect(tools.getByRole('button', {name: 'معادلة'})).toHaveCount(0);
  // Ready Islamic sections, offered while the heading is empty (under «خيارات أخرى»).
  await q1.getByRole('button', {name: 'خيارات أخرى'}).click();
  await q1
    .getByRole('group', {name: 'أقسام جاهزة: السؤال الأول'})
    .getByRole('button', {name: 'التلاوة والأحكام'})
    .click();
  await expect(q1.getByLabel('عنوان قسم فوق السؤال: السؤال الأول')).toHaveValue('التلاوة والأحكام');
  await q1.getByLabel('نص: السؤال الأول').fill('اقرأ الآيات الكريمة الآتية ثم أجب:');
  await tools.getByRole('button', {name: 'آيات قرآنية'}).click();
  const verses = q1.getByLabel(/^الآيات \(كل آية في سطر.*: السؤال الأول$/);
  await verses.fill('لَمْ يَلِدْ وَلَمْ يُولَدْ\nوَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ');
  await q1.getByLabel('رقم أول آية: السؤال الأول').fill('3');
  // Underline «يَكُن» for «استخرج الحكم التجويدي فيما تحته خط».
  await verses.evaluate((el: HTMLTextAreaElement) => {
    const i = el.value.indexOf('يَكُن');
    el.focus();
    el.setSelectionRange(i, i + 'يَكُن'.length);
  });
  await q1.getByRole('button', {name: 'سطّر المحدد'}).click();
  await expect(verses).toHaveValue(/وَلَمْ __يَكُن__ لَّهُ/);
  await q1.getByLabel(/^المصدر، مثل: سورة الإخلاص.*: السؤال الأول$/).fill('سورة الإخلاص: ٣-٤');
  await q1.getByText('نموذج الإجابة (لا يظهر للطالب)', {exact: true}).click();
  await q1.getByLabel('نموذج الإجابة (لا يظهر للطالب): السؤال الأول').fill('الإخفاء الحقيقي');
  await page.getByRole('button', {name: 'إضافة سؤال'}).click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await q2.getByLabel('نص: السؤال الثاني').fill('قال رسول الله ');
  await q2.getByRole('button', {name: 'إدراج ﷺ'}).click();
  await expect(q2.getByLabel('نص: السؤال الثاني')).toContainText('ﷺ');
  await q2.getByRole('button', {name: 'خيارات أخرى'}).click();
  await q2.getByLabel('يبدأ هذا السؤال في صفحة جديدة').check();
  await q2.getByRole('toolbar', {name: 'أدوات المادة: السؤال الثاني'}).getByRole('button', {name: 'حديث شريف'}).click();
  await q2.getByLabel('نص الحديث: السؤال الثاني').fill('إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ');
  await q2.getByLabel(/^المصدر، مثل: متفق عليه.*: السؤال الثاني$/).fill('متفق عليه');
  await page.getByLabel('البسملة أعلى الورقة').check();
  await page.getByLabel('سطر اسم الطالب والشعبة').check();
  await page.getByRole('button', {name: 'مدرسة المادة'}).click();
  await showPreview(page);
  const paper = paperOf(page);
  await expect(paper).toContainText('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ');
  await expect(paper).toContainText('اسم الطالب:');
  await expect(paper).toContainText('﴿لَمْ يَلِدْ');
  await expect(paper).toContainText('۝٣');
  await expect(paper).toContainText('۝٤﴾');
  await expect(paper.locator('u').filter({hasText: 'يَكُن'})).toBeVisible();
  await expect(paper).not.toContainText('__');
  await expect(paper).toContainText('[سورة الإخلاص: ٣-٤]');
  await expect(paper).toContainText('(متفق عليه)');
  await expect(paper).toContainText('مدرسة المادة');
  // The second question opens page two; the model answer stays off the student's paper.
  await expect(paper.locator('.exam-page')).toHaveCount(2);
  await expect(paper.locator('.exam-page').nth(1)).toContainText('قال رسول الله');
  await expect(paper).not.toContainText('الإخفاء الحقيقي');
  await page.getByLabel('نموذج الإجابة', {exact: true}).check();
  await expect(paper).toContainText('الإخفاء الحقيقي');
  await page.screenshot({path: test.info().outputPath('islamic-answer-copy.png'), fullPage: true});
  await page.getByLabel('نموذج الإجابة', {exact: true}).uncheck();
  await page
    .locator('.exam-paper')
    .first()
    .screenshot({path: test.info().outputPath('islamic-paper.png')});
});

test('Arabic: poetry in two halves, a section heading, and «answer one question only» with the right total', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'اللغة العربية');
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await q1.getByRole('button', {name: 'خيارات أخرى'}).click();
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

test('computing: the subject strip, a code block kept as typed, a ready truth table, and delete with undo', async ({
  page,
}) => {
  const q1 = await newPaper(page, 'الحاسوب');
  await expect(page.getByText('أدوات المادة: الحاسوب والبرمجة')).toBeVisible();
  // The kind of paper is chosen from the strip and written at the top of the header's middle part.
  await page.getByLabel('نوع الورقة').selectOption('امتحان نصف السنة');
  await expect(page.getByLabel('رأس الورقة · وسط')).toHaveValue(/^امتحان نصف السنة/);
  const tools = q1.getByRole('toolbar', {name: 'أدوات المادة: السؤال الأول'});
  await expect(tools.getByRole('button', {name: 'آيات قرآنية'})).toHaveCount(0);
  await q1.getByLabel('نص: السؤال الأول').fill('ما ناتج تنفيذ البرنامج الآتي؟');
  // The formatting tools show only while typing in the box.
  await expect(q1.getByRole('toolbar', {name: 'تنسيق النص', exact: true})).toBeVisible();
  await tools.getByRole('button', {name: 'شفرة برمجية'}).click();
  await q1.getByLabel(/^الشفرة .*: السؤال الأول$/).fill('for i in range(3):\n    print(i)');
  await tools.getByRole('button', {name: 'جداول جاهزة: جدول الحقيقة'}).click();
  await expect(q1.getByLabel('الصف 1، العمود 3: السؤال الأول')).toHaveValue('الناتج');
  await showPreview(page);
  const code = paperOf(page).locator('pre');
  await expect(code).toBeVisible();
  // Every space and line exactly as typed.
  expect(await code.textContent()).toBe('for i in range(3):\n    print(i)');
  await expect(code).toHaveCSS('direction', 'ltr');
  await showEditor(page);
  await page.getByRole('button', {name: 'إضافة سؤال'}).click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await q2.getByRole('button', {name: 'حذف: السؤال الثاني', exact: true}).click();
  await expect(q2).toHaveCount(0);
  await page.getByRole('button', {name: 'تراجع عن الحذف'}).click();
  await expect(page.getByRole('article', {name: 'السؤال الثاني'})).toBeVisible();
});
