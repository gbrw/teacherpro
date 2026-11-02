import {test, expect} from '@playwright/test';
// These pages are checked with Hindi digits, the product default.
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
import {readFile} from 'node:fs/promises';
// On phones the paper preview sits behind a tab next to the editor.
async function showPreview(page: import('@playwright/test').Page) {
  const tab = page.getByRole('tab', {name: 'معاينة الورقة'});
  if (await tab.isVisible()) await tab.click();
}
async function showEditor(page: import('@playwright/test').Page) {
  const tab = page.getByRole('tab', {name: 'تعديل'});
  if (await tab.isVisible()) await tab.click();
}
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/exams');
});
test('teacher designs an exam: header, questions, branches, points, ready types, marks, preview and PDF', async ({
  page,
}) => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  const paper = page.getByRole('region', {name: 'معاينة الورقة'});
  // The header starts from the workspace (school, class, subject and year).
  await showPreview(page);
  await expect(paper).toContainText('مدرسة المستقبل');
  await expect(paper).toContainText('السؤال الأول');
  await showEditor(page);
  await page.getByLabel('اسم الامتحان').fill('امتحان الرياضيات النهائي');
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  await q1.getByLabel('نص: السؤال الأول').fill('عرّف ما يأتي:');
  await q1.getByRole('button', {name: 'إضافة فرع'}).click();
  await q1.getByLabel('نص: أ-').fill('العدد الأولي');
  await q1.getByLabel('الدرجة: أ-').fill('4');
  await q1.getByLabel('أسطر الإجابة: أ-').fill('2');
  await q1.getByRole('article', {name: 'أ-'}).getByRole('button', {name: 'إضافة نقطة'}).click();
  await q1.getByLabel('نص: ١-').fill('مثال واحد');
  await q1.getByLabel('الدرجة: ١-').fill('2');
  // A ready type: multiple choice with its options.
  await page.getByLabel('نوع السؤال: إضافة سؤال').selectOption('mcq');
  await page.getByRole('button', {name: 'إضافة سؤال'}).click();
  const q2 = page.getByRole('article', {name: 'السؤال الثاني'});
  await q2.getByLabel('نص: السؤال الثاني').fill('ناتج ٢ + ٣ هو:');
  for (const [i, v] of ['٤', '٥', '٦', '٧'].entries()) await q2.getByLabel(`الخيار ${i + 1}: السؤال الثاني`).fill(v);
  await q2.getByLabel('الدرجة: السؤال الثاني').fill('5');
  // Branch أ carries its own 4 marks (its point is part of them); question two adds 5.
  await expect(page.getByText('المجموع: ٩')).toBeVisible();
  await showPreview(page);
  await expect(paper).toContainText('العدد الأولي');
  await expect(paper).toContainText('ب) ٥');
  await expect(paper).toContainText('(درجتان)');
  await expect(paper).toContainText('الدرجة الكلية: ٩');
  await showEditor(page);
  // Undo and redo.
  // Changes less than a moment apart are one undo step; a pause makes this its own step.
  await page.waitForTimeout(900);
  await q2.getByLabel('الدرجة: السؤال الثاني').fill('');
  await expect(page.getByText('المجموع: ٤')).toBeVisible();
  await page.getByRole('button', {name: 'تراجع'}).click();
  await expect(page.getByText('المجموع: ٩')).toBeVisible();
  // Formatting: short numbering and Latin-free branch labels stay in Arabic.
  await page.getByText('تنسيق الورقة').click();
  await page.getByLabel('ترقيم الأسئلة').selectOption('short');
  await showPreview(page);
  await expect(paper).toContainText('س١:');
  await expect(page.getByText('محفوظ', {exact: true})).toBeVisible({timeout: 8000});
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: /^(PDF|طباعة \/ PDF)$/}).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('امتحان الرياضيات النهائي.pdf');
  const bytes = await readFile((await file.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(20000);
  // Saved in this browser (demo): the exam is listed and reopens as it was.
  await page.reload();
  await expect(page.getByRole('heading', {name: 'امتحان الرياضيات النهائي'})).toBeVisible();
  await page.getByRole('button', {name: 'فتح', exact: true}).click();
  await showPreview(page);
  await expect(page.getByRole('region', {name: 'معاينة الورقة'})).toContainText('العدد الأولي');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
test('exams can be copied and deleted from the list', async ({page}) => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await page.getByLabel('اسم الامتحان').fill('امتحان شهري');
  await expect(page.getByText('محفوظ', {exact: true})).toBeVisible({timeout: 8000});
  await page.getByRole('button', {name: 'كل الامتحانات'}).click();
  await page.getByRole('button', {name: 'نسخ'}).click();
  await expect(page.getByLabel('اسم الامتحان')).toHaveValue('امتحان شهري (نسخة)');
  await page.getByRole('button', {name: 'كل الامتحانات'}).click();
  await expect(page.getByRole('heading', {name: /امتحان شهري/})).toHaveCount(2);
  page.on('dialog', d => d.accept());
  await page.getByRole('button', {name: 'حذف: امتحان شهري (نسخة)'}).click();
  await expect(page.getByRole('heading', {name: /امتحان شهري/})).toHaveCount(1);
});
test('real exams page fails closed without configured services', async ({page}) => {
  await page.goto('/exams');
  await expect(page).toHaveURL(/\/setup$/);
});
test('the exam editor is accessible', async ({page}) => {
  const {default: AxeBuilder} = await import('@axe-core/playwright');
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await page.getByRole('button', {name: 'إضافة فرع'}).click();
  await page.getByText('تنسيق الورقة').click();
  await page.evaluate(() => document.fonts.ready);
  const results = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`)).toEqual([]);
});
test('question numbers with a chosen ending, digit system and an attached picture', async ({page}) => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await page.getByText('تنسيق الورقة').click();
  await page.getByLabel('ترقيم الأسئلة').selectOption('short');
  await page.getByLabel('ما بعد رقم السؤال').selectOption('/');
  await page.getByLabel('نظام الأرقام').selectOption('latn');
  // With short numbering and Latin digits the card is named «س1».
  const q1 = page.getByRole('article', {name: 'س1'});
  await q1.getByLabel('نص: س1').fill('لاحظ الشكل ثم أجب:');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  await q1.getByLabel('إرفاق صورة: س1').setInputFiles({name: 'shape.png', mimeType: 'image/png', buffer: png});
  await expect(q1.getByLabel('حجم الصورة: س1')).toBeVisible();
  await showPreview(page);
  const paper = page.getByRole('region', {name: 'معاينة الورقة'});
  await expect(paper).toContainText('س1/');
  await expect(paper.locator('img[src^="data:image/jpeg"]')).toHaveCount(1);
  await showEditor(page);
  await page.getByLabel('نظام الأرقام').selectOption('arab');
  await page.getByLabel('ما بعد رقم السؤال').selectOption(':-');
  await page.getByLabel('ترقيم الأسئلة').selectOption('words');
  await showPreview(page);
  await expect(paper).toContainText('السؤال الأول:-');
});
test('the closing line of the exam paper sits at the bottom of the page', async ({page}) => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  await showPreview(page);
  const paper = page.getByRole('region', {name: 'معاينة الورقة'}).locator('.exam-paper');
  const end = paper.locator('.exam-end');
  await expect(end).toBeVisible();
  const p = (await paper.boundingBox())!,
    e = (await end.boundingBox())!;
  // Within the bottom padding of the page (the paper may be scaled down on phones).
  expect((p.y + p.height - (e.y + e.height)) / p.height).toBeLessThan(0.12);
});
test('text can be bold, coloured and sized, on the whole text or a selected word, and the note can be centred', async ({
  page,
}) => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  const q1 = page.getByRole('article', {name: 'السؤال الأول'});
  const box = q1.getByRole('textbox', {name: 'نص: السؤال الأول'});
  await box.fill('اقرأ النص الآتي ثم أجب');
  // Nothing selected: the whole text.
  await q1.getByRole('button', {name: 'عريض'}).first().click();
  // One word selected: only that word turns red.
  await box.evaluate(el => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 4);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await q1.getByRole('button', {name: 'لون النص #c00000'}).first().click();
  await page.getByText('رأس الورقة', {exact: true}).click();
  const note = page.getByRole('textbox', {name: 'ملاحظة تحت الترويسة'});
  await note.fill('ملاحظة: أجب عن ثلاثة فقط');
  await page.getByRole('radio', {name: 'وسط'}).click();
  await showPreview(page);
  const paper = page.getByRole('region', {name: 'معاينة الورقة'}).locator('.exam-paper');
  await expect(paper.locator('b').filter({hasText: 'اقرأ النص'})).toBeVisible();
  const red = paper.locator('span[style*="color"]').filter({hasText: 'اقرأ'}).first();
  await expect(red).toBeVisible();
  expect(await red.textContent()).toBe('اقرأ');
  await expect(paper.getByText('ملاحظة: أجب عن ثلاثة فقط')).toHaveCSS('text-align', 'center');
});
test('computers and Android print the exam paper directly; iPhone gets «طباعة / PDF»', async ({page}) => {
  await page.getByRole('button', {name: 'امتحان جديد'}).click();
  if (test.info().project.name === 'mobile') {
    await expect(page.getByRole('button', {name: 'طباعة / PDF'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'طباعة', exact: true})).toHaveCount(0);
    return;
  }
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = document.querySelector('.print-root')?.textContent ?? '';
    };
  });
  await page.getByRole('button', {name: 'طباعة', exact: true}).click();
  // A new paper has an empty question: the check before printing says so, and the teacher may go on.
  const check = page.getByRole('dialog', {name: 'راجع هذه الملاحظات قبل الطباعة'});
  await expect(check).toContainText('السؤال الأول فارغ');
  await check.getByRole('button', {name: 'متابعة رغم ذلك'}).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', /السؤال الأول/);
});
