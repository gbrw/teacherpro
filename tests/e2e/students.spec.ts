import {test, expect} from '@playwright/test';
import Excel from 'exceljs';
import {readFile} from 'node:fs/promises';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/students');
});
test('student creation, profile, edit, withdrawal, archive and restore', async ({page}) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/api/students')) requests.push(r.url());
  });
  await page.getByRole('button', {name: 'إضافة طالب', exact: true}).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('رمز الطالب', {exact: true}).fill('NEW-123');
  await dialog.getByLabel('اسم الطالب', {exact: true}).fill('طالب اختبار المرحلة الثالثة');
  await dialog.getByLabel('الهاتف', {exact: true}).fill('+964770111111');
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الأول'});
  await dialog.getByLabel('الشعب', {exact: true}).selectOption({label: 'أ'});
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  let card = page
    .locator('article')
    .filter({has: page.getByRole('heading', {name: 'طالب اختبار المرحلة الثالثة', exact: true})});
  await expect(card).toBeVisible();
  await card.getByRole('button', {name: 'عرض الملف'}).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText('+964770111111', {exact: true})).toBeVisible();
  await dialog.getByRole('button', {name: 'تعديل', exact: true}).click();
  await dialog.getByLabel('اسم الطالب', {exact: true}).fill('طالب معدّل');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  card = page.locator('article').filter({has: page.getByRole('heading', {name: 'طالب معدّل', exact: true})});
  await card.getByRole('button', {name: 'عرض الملف'}).click();
  await dialog.getByRole('button', {name: 'تعديل الالتحاق', exact: true}).click();
  await dialog.getByLabel('كل الحالات', {exact: true}).selectOption('withdrawn');
  await dialog.getByLabel('سبب العملية').fill('انتقل إلى مدرسة أخرى');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(card).toHaveCount(0);
  await page.getByLabel('كل الحالات', {exact: true}).selectOption('withdrawn');
  await expect(card).toBeVisible();
  await card.getByRole('button', {name: 'عرض الملف'}).click();
  await dialog.getByRole('button', {name: 'أرشفة', exact: true}).click();
  await dialog.getByLabel('سبب العملية').fill('أرشفة الطالب المنسحب');
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await page.getByLabel('كل الحالات', {exact: true}).selectOption('archived');
  await card.getByRole('button', {name: 'عرض الملف'}).click();
  await dialog.getByRole('button', {name: 'استعادة', exact: true}).click();
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(card).toHaveCount(0);
  await page.getByLabel('كل الحالات', {exact: true}).selectOption('withdrawn');
  await expect(card).toBeVisible();
  expect(requests).toEqual([]);
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
});
test('CSV import previews duplicates and errors and safely exports', async ({page}) => {
  await page.getByRole('button', {name: 'استيراد الطلاب'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اختيار ملف الأسماء').setInputFiles({
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('code,name,phone,notes\nST-001,طالب موجود,,\nNEW-99,x,,'),
  });
  await expect(dialog.getByText(/حقول غير صالحة أو تكرار داخل الملف/)).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'تأكيد الاستيراد'})).toBeDisabled();
  await dialog.getByLabel('اختيار ملف الأسماء').setInputFiles({
    name: 'good.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('code,name,phone,notes\nST-001,طالب موجود,,\nNEW-99,طالب مستورد,,=1+1'),
  });
  await expect(dialog.getByText('رمز موجود', {exact: true})).toBeVisible();
  await dialog.getByLabel('سياسة التكرار').selectOption('skip');
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الثاني'});
  await dialog.getByRole('button', {name: 'تأكيد الاستيراد'}).click();
  await expect(page.getByRole('heading', {name: 'طالب مستورد', exact: true})).toBeVisible();
  await page.getByLabel('البحث بالاسم أو الرمز').fill('NEW-99');
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'تصدير CSV'}).click();
  const file = await download;
  const text = await readFile((await file.path())!, 'utf8');
  expect(text).toContain('NEW-99');
  expect(text).toContain("'=1+1");
  expect(text).not.toContain('ST-001');
});
test('actual Excel import and export work in the browser', async ({page}) => {
  const wb = new Excel.Workbook();
  const sheet = wb.addWorksheet('Students');
  sheet.addRow(['code', 'name', 'phone', 'notes']);
  sheet.addRow(['EXCEL-1', 'طالب إكسل تجريبي', '+964770123', '@TEST']);
  const bytes = await wb.xlsx.writeBuffer();
  await page.getByRole('button', {name: 'استيراد الطلاب'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اختيار ملف الأسماء').setInputFiles({
    name: 'students.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(bytes),
  });
  await expect(dialog.getByText('جاهز', {exact: true})).toBeVisible();
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الأول'});
  await dialog.getByLabel('الشعب', {exact: true}).selectOption({label: 'ب'});
  await dialog.getByRole('button', {name: 'تأكيد الاستيراد'}).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel('البحث بالاسم أو الرمز').fill('EXCEL-1');
  await expect(page.getByRole('heading', {name: 'طالب إكسل تجريبي'})).toBeVisible();
  await expect(page.locator('article')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'تصدير Excel'}).click();
  const file = await download;
  const exported = new Excel.Workbook();
  await exported.xlsx.readFile((await file.path())!);
  // Arabic headings, a sequence column first.
  expect(exported.worksheets[0].getCell('A1').text).toBe('ت');
  expect(exported.worksheets[0].getCell('B1').text).toBe('رمز الطالب');
  expect(exported.worksheets[0].getCell('C1').text).toBe('اسم الطالب');
  expect(exported.worksheets[0].getCell('B2').text).toBe('EXCEL-1');
  expect(exported.worksheets[0].getCell('E2').text).toBe("'@TEST");
});
test('any file of names imports, with or without a sequence column; the template is Arabic names only', async ({
  page,
}) => {
  await page.getByRole('button', {name: 'استيراد الطلاب'}).click();
  const dialog = page.getByRole('dialog');
  const template = page.waitForEvent('download');
  await dialog.getByRole('button', {name: 'تنزيل قالب الأسماء (Excel)'}).click();
  const file = await template;
  expect(file.suggestedFilename()).toBe('قالب أسماء الطلاب.xlsx');
  const wb = new Excel.Workbook();
  await wb.xlsx.readFile((await file.path())!);
  expect(wb.worksheets[0].getCell('A1').text).toBe('اسم الطالب');
  expect(wb.worksheets[0].getCell('B1').text).toBe('');
  await dialog.getByLabel('اختيار ملف الأسماء').setInputFiles({
    name: 'names.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('1,سجاد كاظم\n2,نور الهدى علي\n3,مصطفى حيدر'),
  });
  await expect(dialog.getByText('سيُضاف 3 طالب إلى الصف والشعبة المختارين.')).toBeVisible();
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الأول'});
  await dialog.getByLabel('الشعب', {exact: true}).selectOption({label: 'أ'});
  await dialog.getByRole('button', {name: 'تأكيد الاستيراد'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', {name: 'نور الهدى علي', exact: true})).toBeVisible();
});
test('historical year and historical identity are read-only', async ({page}) => {
  const first = page.locator('article').filter({has: page.getByRole('heading', {name: 'علي حسن', exact: true})});
  await first.getByRole('button', {name: 'عرض الملف'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', {name: 'تعديل', exact: true})).toBeDisabled();
  await expect(dialog.getByText(/للطالب سجل في سنة مغلقة/)).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'تعديل الالتحاق', exact: true})).toBeEnabled();
  await dialog.getByRole('button', {name: 'إلغاء'}).click();
  const years = page.getByLabel('السنة الدراسية', {exact: true});
  // The page marks the year's dash so it reads in order on a right-to-left page; pick the option by its value.
  await years.selectOption((await years.locator('option', {hasText: /2025.*مغلقة/}).getAttribute('value'))!);
  await expect(page.getByRole('button', {name: 'إضافة طالب', exact: true})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'استيراد الطلاب'})).toBeDisabled();
  await expect(page.locator('article')).toHaveCount(1);
  await first.getByRole('button', {name: 'عرض الملف'}).click();
  await expect(dialog.getByRole('button', {name: 'تعديل الالتحاق', exact: true})).toBeDisabled();
});
test('the student code is filled in automatically, even when left empty', async ({page}) => {
  await page.getByRole('button', {name: 'إضافة طالب', exact: true}).click();
  const dialog = page.getByRole('dialog');
  const code = dialog.getByLabel('رمز الطالب', {exact: true});
  const suggested = await code.inputValue();
  expect(suggested).toMatch(/\d+$/);
  await code.fill('');
  await dialog.getByLabel('اسم الطالب', {exact: true}).fill('طالب برمز تلقائي');
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الأول'});
  await dialog.getByLabel('الشعب', {exact: true}).selectOption({label: 'أ'});
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  const card = page
    .locator('article')
    .filter({has: page.getByRole('heading', {name: 'طالب برمز تلقائي', exact: true})});
  await expect(card).toContainText(suggested);
});
test('a student can be deleted permanently after typing the name', async ({page}) => {
  const card = page.locator('article').filter({has: page.getByRole('heading', {name: 'علي حسن', exact: true})});
  await card.getByRole('button', {name: 'عرض الملف'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'حذف نهائي'}).click();
  const confirm = page.getByRole('dialog', {name: /حذف الطالب «علي حسن» نهائيًا/});
  await expect(confirm).toContainText('سيُحذف معه أيضًا');
  const remove = confirm.getByRole('button', {name: 'حذف نهائي'});
  await expect(remove).toBeDisabled();
  await confirm.getByRole('textbox').fill('علي');
  await expect(remove).toBeDisabled();
  await confirm.getByRole('textbox').fill('علي حسن');
  await remove.click();
  await expect(page.getByRole('heading', {name: 'علي حسن', exact: true})).toHaveCount(0);
});
test('a class with one section or none shows no section field, and the student is still added', async ({page}) => {
  await page.getByRole('button', {name: 'إضافة طالب', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم الطالب', {exact: true}).fill('طالب صف بلا شعب');
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الثاني'});
  await expect(dialog.getByLabel('الشعب', {exact: true})).toHaveCount(0);
  await dialog.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'طالب صف بلا شعب', exact: true})).toBeVisible();
});
test('a class with several sections still asks which one', async ({page}) => {
  await page.getByRole('button', {name: 'إضافة طالب', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('الصفوف', {exact: true}).selectOption({label: 'الأول'});
  await expect(dialog.getByLabel('الشعب', {exact: true})).toHaveValue('');
});
test('students are listed alphabetically', async ({page}) => {
  const names = await page.locator('article h3, article h2').allTextContents();
  const clean = names.map(n => n.trim()).filter(Boolean);
  expect(clean.length).toBeGreaterThan(1);
  expect(clean).toEqual([...clean].sort((a, b) => new Intl.Collator('ar', {sensitivity: 'base'}).compare(a, b)));
});
test('students are a numbered list, and the names can be printed', async ({page}) => {
  const list = page.getByRole('list', {name: 'قائمة الطلاب'});
  await expect(list.getByRole('listitem').first()).toContainText('1');
  if (test.info().project.name === 'mobile') {
    const pdf = page.waitForEvent('download');
    await page.getByRole('button', {name: 'طباعة قائمة الأسماء'}).click();
    expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  } else {
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printed = document.querySelector('.print-root')?.textContent ?? '';
      };
    });
    await page.getByRole('button', {name: 'طباعة قائمة الأسماء'}).click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', /قائمة أسماء الطلاب/);
  }
});
test("the student's file opens that student's own report, with attendance and grades together", async ({page}) => {
  const card = page.locator('article').first();
  const name = (await card.getByRole('heading').first().textContent())!.trim();
  await card.getByRole('button', {name: 'عرض الملف'}).click();
  await page.getByRole('dialog').getByRole('link', {name: 'تقرير الطالب'}).click();
  await expect(page).toHaveURL(/\/demo\/reports\?.*student=/);
  await expect(page.getByRole('radio', {name: /^تقرير الطالب/})).toBeChecked();
  await expect(page.locator('.report-paper')).toContainText(name);
  await expect(page.locator('.report-paper')).toContainText('الحضور');
});
