import {test, expect} from '@playwright/test';
test('academic demo creates, edits, archives, restores and protects closed years', async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  const apiCalls: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/api/academic')) apiCalls.push(r.url());
  });
  await page.goto('/demo/academic?tab=subjects');
  await expect(page.getByRole('heading', {name: 'تنظيم أكاديمي', exact: true})).toBeVisible();
  if (test.info().project.name === 'desktop')
    await expect(page.getByRole('button', {name: 'فتح القائمة'})).toBeHidden();
  await page.getByRole('button', {name: 'إضافة المواد', exact: true}).click();
  await expect(page.getByLabel('الاسم', {exact: true})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', {name: 'إضافة المواد', exact: true}).click();
  await page.getByLabel('الاسم', {exact: true}).fill('العلوم التجريبية');
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  let card = page.locator('article').filter({has: page.getByRole('heading', {name: 'العلوم التجريبية', exact: true})});
  await expect(card).toBeVisible();
  await card.getByRole('button', {name: 'تعديل', exact: true}).click();
  await page.getByLabel('الاسم', {exact: true}).fill('علوم معدلة');
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  card = page.locator('article').filter({has: page.getByRole('heading', {name: 'علوم معدلة', exact: true})});
  await card.getByRole('button', {name: 'أرشفة', exact: true}).click();
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(card).toHaveCount(0);
  await page.getByLabel('إظهار المؤرشف').check();
  card = page.locator('article').filter({hasText: 'علوم معدلة'});
  await card.getByRole('button', {name: 'استعادة', exact: true}).click();
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(card.getByRole('button', {name: 'تعديل', exact: true})).toBeEnabled();
  await page.getByRole('navigation', {name: 'تنظيم أكاديمي'}).getByRole('link', {name: 'الصفوف', exact: true}).click();
  await page.getByRole('button', {name: 'إضافة الصفوف', exact: true}).click();
  await page.getByLabel(/^اسم الصف/).fill('صف تجريبي جديد');
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  const cls = page.locator('article').filter({has: page.getByRole('heading', {name: 'صف تجريبي جديد', exact: true})});
  await cls.getByRole('button', {name: 'إضافة الشعب', exact: true}).click();
  await page.getByLabel('الاسم', {exact: true}).fill('ج');
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(cls.getByText('ج · الطلاب: 0', {exact: true})).toBeVisible();
  await cls.getByRole('button', {name: 'ربط المواد', exact: true}).click();
  await page.getByRole('dialog').getByLabel('علوم معدلة', {exact: true}).check();
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(cls.getByText('المواد: علوم معدلة', {exact: true})).toBeVisible();
  const years = page.getByLabel('السنة الدراسية', {exact: true});
  // The page marks the year's dash so it reads in order on a right-to-left page; pick the option by its value.
  await years.selectOption((await years.locator('option', {hasText: /2025.*مغلقة/}).getAttribute('value'))!);
  await expect(page.getByText('السنة مغلقة: صفوفها وشعبها للقراءة فقط. إعادة الفتح تتطلب سببًا.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'إضافة الصفوف', exact: true})).toBeDisabled();
  await expect(cls).toHaveCount(0);
  await page
    .getByRole('navigation', {name: 'تنظيم أكاديمي'})
    .getByRole('link', {name: 'السنوات الدراسية', exact: true})
    .click();
  const year = page.locator('article').filter({has: page.getByRole('heading', {name: /^2025\u200e?–\u200e?2026$/})});
  await year.getByRole('button', {name: 'إعادة فتح السنة', exact: true}).click();
  await page.getByLabel('سبب العملية').fill('تصحيح إعداد السنة');
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(year.getByRole('button', {name: 'إغلاق السنة', exact: true})).toBeEnabled();
  await page.getByRole('navigation', {name: 'تنظيم أكاديمي'}).getByRole('link', {name: 'الصفوف', exact: true}).click();
  await expect(page.getByRole('button', {name: 'إضافة الصفوف', exact: true})).toBeEnabled();
  expect(apiCalls).toEqual([]);
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
});
test('academic server routes fail closed when services are unconfigured', async ({request}) => {
  const response = await request.get('/api/academic?workspace=10000000-0000-4000-8000-000000000001');
  expect(response.status()).toBe(503);
  expect((await response.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
});
test('classes and subjects can be deleted permanently; the current year is protected', async ({page}) => {
  await page.goto('/demo/academic?tab=years');
  const current = page.locator('article').filter({hasText: 'حالية'}).first();
  await expect(current.getByRole('button', {name: 'حذف نهائي'})).toBeDisabled();
  await page.goto('/demo/academic?tab=subjects');
  const firstSubject = page.locator('article').first();
  const subject = (await firstSubject.getByRole('heading').first().textContent())!.trim();
  await firstSubject.getByRole('button', {name: 'حذف نهائي'}).click();
  const confirm = page.getByRole('dialog', {name: new RegExp(`حذف المادة «${subject}» نهائيًا`)});
  await confirm.getByRole('textbox').fill(subject);
  await confirm.getByRole('button', {name: 'حذف نهائي'}).click();
  await expect(page.getByText('تم الحذف نهائيًا.')).toBeVisible();
  await expect(
    page.locator('article').filter({has: page.getByRole('heading', {name: subject, exact: true})})
  ).toHaveCount(0);
});
test('adding a class offers a picker of standard classes that fills the name', async ({page}) => {
  await page.goto('/demo/academic?tab=classes');
  await page
    .getByRole('button', {name: /إضافة الصفوف|إضافة صف/})
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  const picker = dialog.getByLabel('اختر من صفوف مدرستك');
  await picker.selectOption('الأول المتوسط');
  await expect(dialog.getByLabel(/اسم الصف/)).toHaveValue('الأول المتوسط');
  await expect(dialog.getByLabel('عرض صفوف كل المراحل')).toBeVisible();
});
