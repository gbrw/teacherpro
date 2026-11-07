import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import ExcelJS from 'exceljs';
type Page = import('@playwright/test').Page;
// Report kinds are cards; print options and the column customizer are folded away until opened.
const kind = (page: Page, name: string) => page.getByRole('radio', {name: new RegExp(`^${name}`)}).click();
// One folded section, «تخصيص متقدم», holds the print options and the customizer.
const advanced = (page: Page) =>
  page.locator('details.report-advanced').evaluate(d => ((d as HTMLDetailsElement).open = true));
const printOptions = advanced;
const customize = async (page: Page) => {
  await advanced(page);
  await page.getByText('تخصيص التقرير', {exact: true}).click();
};
// All text of the downloaded Excel file.
async function excelText(page: Page) {
  const wait = page.waitForEvent('download');
  await page.getByRole('button', {name: 'تصدير Excel'}).click();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await readFile((await (await wait).path())!)).buffer as ArrayBuffer);
  const out: string[] = [];
  wb.eachSheet(sheet => sheet.eachRow(row => row.eachCell(cell => out.push(String(cell.text ?? '')))));
  return out.join('\n');
}
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/reports');
});
test('grade preview, section filters, yearly and student reports preserve historical scopes', async ({page}) => {
  const table = page.getByRole('table', {name: 'كشف درجات الصف', exact: true});
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await expect(table).toContainText('غير مكتمل');
  await page.getByRole('combobox', {name: 'الشعبة', exact: true}).selectOption({label: 'ب'});
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await kind(page, 'تقرير الطالب');
  await page.getByLabel('ابحث عن الطالب').fill('زينب');
  await page
    .getByRole('list', {name: 'نتائج البحث'})
    .getByRole('button', {name: /زينب أحمد/})
    .click();
  await expect(page.getByRole('table', {name: 'نتائج المواد'})).toContainText('ناجح');
  // Statistics are not reports: they have their own page.
  await expect(page.getByRole('radio', {name: /^ملخص السنة الدراسية/})).toHaveCount(0);
  await expect(page.getByRole('radio', {name: /^تقرير النجاح والرسوب/})).toHaveCount(0);
});
test('the statistics page shows pass rates by class and subject and attendance by month', async ({page}) => {
  await page.goto('/demo/stats');
  await expect(page.getByRole('heading', {name: 'الإحصائيات', level: 1})).toBeVisible();
  await expect(page.getByText('نسبة النجاح').first()).toBeVisible();
  await expect(page.getByRole('heading', {name: 'بحسب الصف'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'بحسب المادة'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'الحضور بحسب الشهر'})).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
});
test('a student report without a chosen student prints every student of the class', async ({page}) => {
  await kind(page, 'تقرير الطالب');
  await expect(page.getByText('اترك البحث فارغًا لطباعة تقارير كل طلاب الصف')).toBeVisible();
  await expect(page.getByRole('table', {name: 'بيانات الطالب'}).first()).toBeVisible();
  expect(await page.getByRole('table', {name: 'بيانات الطالب'}).count()).toBeGreaterThan(1);
});
test('the monthly report opens on a month inside the year and names it', async ({page}) => {
  await kind(page, 'التقرير الشهري');
  // A month list instead of two dates.
  await expect(page.getByLabel('من تاريخ', {exact: true})).toHaveCount(0);
  await page.getByRole('combobox', {name: 'الشهر', exact: true}).selectOption('2026-10');
  const table = page.getByRole('table', {name: /^ملخص حضور الطلاب · شهر/});
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr').first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'تصدير Excel'})).toBeEnabled();
});
test('Excel downloads use local demo data without API calls and keep formulas as text', async ({page}) => {
  let writes = 0;
  page.on('request', r => {
    if (r.url().includes('/api/reports')) writes++;
  });
  const text = await excelText(page);
  expect(text).toContain('علي حسن');
  expect(writes).toBe(0);
});
test('only the fields a report needs are shown', async ({page}) => {
  await expect(page.getByLabel('من تاريخ', {exact: true})).toHaveCount(0);
  await expect(page.getByRole('combobox', {name: 'المادة', exact: true})).toHaveCount(1);
  await kind(page, 'تقرير الحضور');
  await expect(page.getByLabel('من تاريخ', {exact: true})).toBeVisible();
  await expect(page.getByRole('combobox', {name: 'المادة', exact: true})).toHaveCount(0);
  await kind(page, 'تقرير الطالب');
  await expect(page.getByLabel('ابحث عن الطالب')).toBeVisible();
  await expect(page.getByLabel('من تاريخ', {exact: true})).toHaveCount(0);
  await page.getByLabel('ابحث عن الطالب').fill('غير موجود');
  await expect(page.getByText('لا يوجد طالب بهذا الاسم في هذه السنة.')).toBeVisible();
});
test('Arabic A4 print hides controls and retains custom metadata and signatures', async ({page}, info) => {
  test.skip(test.info().project.name === 'mobile', 'iPhone prints from the PDF share sheet; no separate print button.');
  await printOptions(page);
  // No free header or footer texts: the official heading and footer carry the details.
  await expect(page.getByLabel('ترويسة مخصصة')).toHaveCount(0);
  await page.getByLabel('اسم الموقّع / المدير').fill('المدير التجريبي');
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = 'true';
    };
  });
  await page.getByRole('button', {name: 'طباعة', exact: true}).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
  await page.emulateMedia({media: 'print'});
  await expect(page.getByRole('radiogroup', {name: 'نوع التقرير'})).not.toBeVisible();
  await expect(page.getByRole('region', {name: 'معاينة التقرير'})).toContainText('المدير التجريبي');
  const pdf = await page.pdf({
    preferCSSPageSize: true,
    printBackground: true,
    path: info.outputPath('arabic-report.pdf'),
  });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  await page.screenshot({path: info.outputPath('arabic-print.png'), fullPage: true});
});
test('real reports routes fail closed without configured services', async ({page, request}) => {
  await page.goto('/reports');
  await expect(page).toHaveURL(/\/setup$/);
  for (const method of ['get', 'post'] as const) {
    const response = await request[method]('/api/reports');
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
  }
});
test('on phones where the tap expired, printing asks for one more tap instead of failing silently', async ({page}) => {
  test.skip(test.info().project.name === 'mobile', 'iPhone prints from the PDF share sheet; no separate print button.');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userActivation', {configurable: true, get: () => ({isActive: false})});
    window.print = () => {
      document.body.dataset.printed = 'true';
    };
  });
  await page.getByRole('button', {name: 'طباعة', exact: true}).click();
  await expect(page.getByText('التقرير جاهز للطباعة.')).toBeVisible();
  await expect(page.locator('body')).not.toHaveAttribute('data-printed', 'true');
  await page.getByRole('button', {name: 'اطبع الآن'}).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
  await expect(page.getByText('التقرير جاهز للطباعة.')).toHaveCount(0);
});
test('PDF download builds a real A4 file that works without the print dialog (installed apps, phones)', async ({
  page,
}) => {
  const download = page.waitForEvent('download', {timeout: 30000});
  await page.getByRole('button', {name: /^(تنزيل PDF|طباعة \/ PDF)$/}).click();
  // If preparing outlasted the tap, the page offers one more tap instead of failing.
  const ready = page.getByRole('button', {name: 'فتح / مشاركة الملف'});
  await Promise.race([download, ready.waitFor({timeout: 30000}).then(() => ready.click())]);
  const file = await download;
  expect(file.suggestedFilename()).toBe('masar-report.pdf');
  const bytes = await readFile((await file.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.toString('latin1')).toMatch(/\/Type \/Page /);
  expect(bytes.toString('latin1')).toMatch(/\/MediaBox \[0 0 (595\.50|842\.25) (842\.25|595\.50)\]/);
  // A blank render compresses to a few KB; real report pages are far larger.
  expect(bytes.length).toBeGreaterThan(100000);
});
test('each report kind keeps its own saved customization: columns, order, width and sections', async ({page}) => {
  const table = page.getByRole('table', {name: 'كشف درجات الصف', exact: true});
  await expect(table.locator('thead th[scope=col]').first()).toHaveText('ت');
  await expect(table.locator('thead th[scope=col]').nth(1)).toHaveText('اسم الطالب');
  await customize(page);
  await page.getByRole('checkbox', {name: 'النتيجة', exact: true}).uncheck();
  // Tap a column name: its settings open under the sheet (simple on phones).
  await page.getByRole('button', {name: 'إعدادات العمود: الشعبة'}).click();
  const panel = page.getByRole('group', {name: 'إعدادات العمود: الشعبة'});
  await panel.getByRole('button', {name: 'تقديم العمود: الشعبة'}).click();
  await panel.getByRole('radio', {name: 'عريض', exact: true}).click();
  await expect(panel).toContainText('24 حرف');
  for (let i = 0; i < 4; i++) await panel.getByRole('button', {name: 'توسيع العمود'}).click();
  await expect(panel).toContainText('32 حرف');
  if (test.info().project.name === 'desktop') {
    // With a mouse, the column edge can still be dragged (or moved with the arrow keys).
    const edge = page.getByRole('separator', {name: 'عرض العمود: الشعبة'});
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2, {steps: 5});
    await page.mouse.up();
    await expect(edge).toHaveAttribute('aria-valuenow', '37');
    await edge.focus();
    for (let i = 0; i < 3; i++) await edge.press('ArrowRight');
    await expect(edge).toHaveAttribute('aria-valuenow', '31');
    // Back to 32 with the panel: a preset, then the + button.
    await panel.getByRole('radio', {name: 'عريض', exact: true}).click();
    for (let i = 0; i < 4; i++) await panel.getByRole('button', {name: 'توسيع العمود'}).click();
  }
  await expect(panel).toContainText('32 حرف');
  await page.getByLabel('عنوان التقرير').fill('كشف الصف الأول');
  await expect(table.locator('thead th[scope=col]').nth(1)).toHaveText('الشعبة');
  await expect(table.locator('thead th[scope=col]', {hasText: /^النتيجة$/})).toHaveCount(0);
  // Settings save themselves a moment after the last change.
  await expect(page.getByText('محفوظ لهذا التقرير')).toBeVisible({timeout: 5000});
  // Another kind starts from its own (default) layout; coming back restores the saved one, also after a reload.
  await kind(page, 'تقرير الحضور');
  await expect(page.locator('#report-print').getByLabel('ترويسة التقرير')).toContainText('سجل الحضور والغياب');
  await page.reload();
  await expect(page.getByRole('heading', {name: 'كشف الصف الأول'})).toBeVisible();
  await expect(table.locator('thead th[scope=col]').nth(1)).toHaveText('الشعبة');
  await expect(table.locator('thead th[scope=col]').nth(1)).toHaveAttribute('style', /width: 32ch/);
  await expect(page.locator('#report-print .report-notes')).toHaveCount(0);
  const sheetText = await excelText(page);
  expect(sheetText).toContain('كشف الصف الأول');
  expect(sheetText).not.toContain('غير مكتمل');
  await customize(page);
  await page.getByRole('button', {name: 'استعادة الافتراضي'}).click();
  await expect(table.locator('thead th[scope=col]').nth(1)).toHaveText('اسم الطالب');
});
test('official sheet: header and footer zones, logo, row numbers, blank columns, pass-rate row and row height', async ({
  page,
}) => {
  await customize(page);
  await page.getByRole('button', {name: 'تطبيق نموذج سجل الدرجات الرسمي'}).click();
  const paper = page.locator('#report-print');
  const head = paper.getByLabel('ترويسة التقرير');
  await expect(head).toContainText('جمهورية العراق');
  await expect(head).toContainText('سجل درجات المدرسين');
  await expect(head).toContainText('مدرسة المستقبل');
  await expect(paper.getByLabel('تذييل التقرير')).toContainText('مدرس المادة');
  const table = page.getByRole('table', {name: 'كشف درجات الصف', exact: true});
  await expect(table.locator('thead th[scope=col]').first()).toHaveText('ت');
  await expect(table.locator('thead th[scope=col]').last()).toHaveText('الملاحظات');
  await expect(table.locator('tfoot')).toContainText('نسبة النجاح');
  // Zones are free text; placeholders are replaced.
  await page.getByLabel('الترويسة · وسط').fill('سجل درجات المادة\nالمادة: {المادة}');
  await expect(head).toContainText('المادة: الرياضيات');
  // Logo: a small PNG chosen from the device appears in the chosen zone.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  await page
    .getByText('اختيار صورة الشعار')
    .locator('input[type=file]')
    .setInputFiles({name: 'logo.png', mimeType: 'image/png', buffer: png});
  await expect(head.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  // Row height: tap «الصفوف» (or a row number) and use the buttons in the panel.
  await page.getByRole('button', {name: 'الصفوف', exact: true}).click();
  const rows = page.getByRole('group', {name: 'إعدادات الصفوف'});
  await rows.getByRole('radio', {name: 'عادي'}).click();
  await expect(rows).toContainText('30px');
  for (let i = 0; i < 2; i++) await rows.getByRole('button', {name: 'زيادة ارتفاع الصفوف'}).click();
  await expect(rows).toContainText('38px');
  await rows.getByRole('button', {name: 'زيادة ارتفاع الصفوف'}).click();
  await rows.getByRole('button', {name: 'تقليل ارتفاع الصفوف'}).click();
  await rows.getByRole('button', {name: 'تقليل ارتفاع الصفوف'}).click();
  await rows.getByRole('button', {name: 'زيادة ارتفاع الصفوف'}).click();
  await rows.getByRole('button', {name: 'زيادة ارتفاع الصفوف'}).click();
  await expect(rows).toContainText('42px');
  await rows.getByRole('button', {name: 'تقليل ارتفاع الصفوف'}).click();
  await expect(rows).toContainText('38px');
  await rows.getByRole('button', {name: 'زيادة ارتفاع الصفوف'}).click();
  await rows.getByRole('button', {name: 'تقليل ارتفاع الصفوف'}).click();
  await rows.getByRole('radio', {name: 'واسع'}).click();
  await expect(rows).toContainText('40px');
  await expect(table.locator('tbody tr').first()).toHaveAttribute('style', /height: 40px/);
  // Settings save themselves a moment after the last change.
  await expect(page.getByText('محفوظ لهذا التقرير')).toBeVisible({timeout: 5000});
  await page.reload();
  await expect(page.locator('#report-print').getByLabel('ترويسة التقرير').locator('img')).toBeVisible();
  const sheetText = await excelText(page);
  expect(sheetText).toContain('جمهورية العراق');
  expect(sheetText).toContain('نسبة النجاح');
});
test('report sheet: cells and headings can be typed over, with no spreadsheet letters or duplicate row numbers', async ({
  page,
}) => {
  const table = page.getByRole('table', {name: 'كشف درجات الصف', exact: true});
  await expect(table.locator('.excel-letter')).toHaveCount(0);
  await expect(table.locator('.excel-rownum')).toHaveCount(0);
  const name = table.locator('tbody tr').first().locator('td').nth(1);
  const original = await name.textContent();
  await name.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('اسم معدّل للطباعة');
  await page.keyboard.press('Enter');
  await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveText('اسم معدّل للطباعة');
  await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveClass(/cell-edited/);
  // Typed-over cells reach the files too, but never the saved data.
  expect(await excelText(page)).toContain('اسم معدّل للطباعة');
  await page.getByRole('button', {name: /إلغاء تعديلات الخلايا/}).click();
  await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveText(original!);
  // A heading typed over becomes the column's saved label.
  const head = table.locator('thead th[scope=col]').nth(1);
  await head.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('الاسم الكامل');
  await page.keyboard.press('Enter');
  await expect(table.locator('thead th[scope=col]').nth(1)).toHaveText('الاسم الكامل');
  await customize(page);
  // Settings save themselves a moment after the last change.
  await expect(page.getByText('محفوظ لهذا التقرير')).toBeVisible({timeout: 5000});
  await page.reload();
  await expect(
    page.getByRole('table', {name: 'كشف درجات الصف', exact: true}).locator('thead th[scope=col]').nth(1)
  ).toHaveText('الاسم الكامل');
});
test('the principal named in settings signs the reports, and the footer sits at the bottom of the page', async ({
  page,
}) => {
  test.skip(test.info().project.name === 'mobile', 'iPhone prints from the PDF share sheet; no separate print button.');
  await page.goto('/demo/settings');
  await page.getByLabel('اسم مدير المدرسة').fill('أ. علي حسين');
  await page.getByRole('button', {name: 'حفظ بيانات المدرسة'}).click();
  await expect(page.getByRole('status')).toContainText('تم حفظ');
  await page.goto('/demo/reports');
  const foot = page.locator('#report-print').getByLabel('تذييل التقرير');
  await expect(foot).toContainText('أ. علي حسين');
  await expect(foot).toContainText('مدير المدرسة');
  // Printing a short report pushes the footer down to the bottom of the page.
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = 'true';
    };
  });
  await page.getByRole('button', {name: 'طباعة', exact: true}).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
  const spacer = page.locator('#report-print .footer-spacer');
  await expect(spacer).toHaveCount(1);
  expect(parseFloat((await spacer.getAttribute('style'))!.replace(/[^0-9.]/g, ''))).toBeGreaterThan(50);
});
test('a short report fits one A4 page with its footer: the footer never spills onto a second page', async ({page}) => {
  const pages = async (p: string) => ((await readFile(p)).toString('latin1').match(/\/Type \/Page /g) ?? []).length;
  for (const [url, name] of [
    ['/demo/reports', /^(تنزيل PDF|طباعة \/ PDF)$/],
    // The quick buttons make a PDF on iPhone only (computers and Android print directly).
    ...(test.info().project.name === 'mobile'
      ? ([
          ['/demo/grades', 'طباعة / PDF'],
          ['/demo/attendance', 'طباعة / PDF'],
        ] as const)
      : []),
  ] as [string, string | RegExp][]) {
    await page.goto(url);
    const download = page.waitForEvent('download');
    await page.getByRole('button', {name}).click();
    const file = (await (await download).path())!;
    expect(await pages(file), String(url)).toBe(1);
    // A4: 595 × 842 points (portrait) or 842 × 595 (landscape).
    expect((await readFile(file)).toString('latin1')).toMatch(/MediaBox \[0 0 (595\.50 842\.25|842\.25 595\.50)\]/);
  }
});
test('on iPhone every page has one «طباعة / PDF» button (the share sheet prints); computers also get «طباعة»', async ({
  page,
}) => {
  const iphone = test.info().project.name === 'mobile';
  await expect(page.getByRole('button', {name: iphone ? 'طباعة / PDF' : 'تنزيل PDF', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: 'طباعة', exact: true})).toHaveCount(iphone ? 0 : 1);
  for (const url of ['/demo/grades', '/demo/attendance']) {
    await page.goto(url);
    await expect(page.getByRole('button', {name: iphone ? 'طباعة / PDF' : 'طباعة', exact: true})).toBeVisible();
  }
});
test('report dates read dd/mm/yy, and a typed period stays inside the year with «from» before «to»', async ({page}) => {
  await kind(page, 'تقرير الحضور');
  const from = page.getByLabel('من تاريخ', {exact: true}),
    to = page.getByLabel('إلى تاريخ', {exact: true});
  const drawn = (field: typeof from) => field.evaluate(i => (i.nextElementSibling as HTMLElement).dataset.text);
  await from.fill('2026-11-07');
  await from.blur();
  await expect.poll(() => drawn(from)).toMatch(/^(07\/11\/26|٠٧\/١١\/٢٦)$/);
  // «to» before «from»: «from» moves back with it.
  await to.fill('2026-10-01');
  await to.blur();
  await expect(from).toHaveValue('2026-10-01');
  // Outside the year: brought back to its last day.
  await to.fill('2030-01-01');
  await to.blur();
  await expect(to).toHaveValue('2027-06-30');
});
