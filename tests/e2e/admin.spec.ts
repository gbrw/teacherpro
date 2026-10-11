import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/admin');
});
const tab = async (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('navigation', {name: 'الإدارة المركزية'}).getByRole('button', {name, exact: true}).click();
const confirm = async (page: import('@playwright/test').Page) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('سبب الإجراء').fill('طلب دعم موثق للتجربة');
  await dialog.getByLabel('أؤكد مراجعة هذا التغيير وتأثيره').check();
  await dialog.getByRole('button', {name: 'تأكيد وحفظ', exact: true}).click();
  await expect(dialog).toHaveCount(0);
};
test('overview, bounded search, empty state and mobile layout are usable', async ({page}) => {
  await expect(page.getByRole('heading', {name: 'الإدارة المركزية'})).toBeVisible();
  await tab(page, 'المستخدمون');
  await page.getByRole('searchbox', {name: 'بحث باسم المدرس أو البريد'}).fill('مريم');
  await page.getByRole('button', {name: 'بحث', exact: true}).click();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('table')).toContainText('مريم علي');
  await page.getByRole('searchbox', {name: 'بحث باسم المدرس أو البريد'}).fill('غير موجود');
  await page.getByRole('button', {name: 'بحث', exact: true}).click();
  await expect(page.getByText('لا توجد نتائج لهذا البحث.')).toBeVisible();
  await tab(page, 'نظرة عامة');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
  await page.screenshot({path: test.info().outputPath('admin-overview.png'), fullPage: true});
});
test('suspension and restoration need explicit confirmation and create reviewable audit entries', async ({page}) => {
  await tab(page, 'المستخدمون');
  let row = page.getByRole('row').filter({hasText: 'أحمد حسن'});
  await row.getByRole('button', {name: 'إيقاف', exact: true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await confirm(page);
  await expect(row).toContainText('موقوف');
  await tab(page, 'سجل التدقيق');
  await expect(page.getByRole('table')).toContainText('user.status');
  await expect(page.getByRole('table')).toContainText('طلب دعم موثق للتجربة');
  await page.getByRole('button', {name: 'تفاصيل التدقيق'}).click();
  await expect(page.getByRole('dialog')).toContainText('before');
  await page.keyboard.press('Escape');
  await tab(page, 'المستخدمون');
  row = page.getByRole('row').filter({hasText: 'أحمد حسن'});
  await row.getByRole('button', {name: 'استعادة', exact: true}).click();
  await confirm(page);
  await expect(row).toContainText('نشط');
});
test('trial and paid plan editors save explicit features, limits and catalogue prices', async ({page}) => {
  await tab(page, 'الباقات والميزات');
  const row = page.getByRole('row').filter({hasText: 'تجربة مجانية · 3 أشهر'});
  await row.getByRole('button', {name: 'تعديل', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('التجربة الأولى: 3 أشهر تقويمية ثابتة من إنشاء المساحة.')).toBeVisible();
  await dialog.getByLabel('العمل دون إنترنت', {exact: true}).uncheck();
  await confirm(page);
  await row.getByRole('button', {name: 'تفاصيل الباقة'}).click();
  await expect(page.getByRole('dialog')).toContainText('العمل دون إنترنت: متوقف');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'إضافة باقة', exact: true}).click();
  const create = page.getByRole('dialog');
  await create.getByLabel('الاسم', {exact: true}).fill('باقة المدرسة');
  await create.getByLabel('رمز الباقة').fill('school_test');
  await create.getByLabel('السعر بالدينار العراقي').fill('30000');
  await create.getByLabel('مدة الباقة بالأشهر').selectOption('3');
  await create.getByLabel('الطلاب', {exact: true}).fill('300');
  await create.getByLabel('الصفوف', {exact: true}).fill('12');
  await create.getByLabel('السنوات الدراسية', {exact: true}).fill('5');
  await create.getByLabel('منشورة للعرض').check();
  await confirm(page);
  await expect(page.getByRole('table')).toContainText('باقة المدرسة');
});
test('trial extensions and operational flags are tracked without mutating payment receipts', async ({page}) => {
  await tab(page, 'الاشتراكات والتجارب');
  await page.getByRole('button', {name: 'تمديد التجربة', exact: true}).click();
  await page.getByRole('dialog').getByLabel('أيام التمديد (1–90)').fill('7');
  await confirm(page);
  await tab(page, 'مفاتيح التشغيل');
  const row = page.getByRole('row').filter({hasText: 'تصدير التقارير'});
  await row.getByRole('button', {name: 'تعديل', exact: true}).click();
  await confirm(page);
  await expect(row).toContainText('متوقف');
  await tab(page, 'المدفوعات');
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('table')).toContainText('تحقق تجريبي');
  await expect(page.getByRole('table').getByRole('button')).toHaveCount(0);
});
test('manual activation after a WhatsApp payment records the plan and reference', async ({page}) => {
  await tab(page, 'الاشتراكات والتجارب');
  const row = page.getByRole('row').filter({hasText: 'مساحة أحمد'});
  await row.getByRole('button', {name: 'تفعيل اشتراك', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', {name: 'الباقة'}).selectOption({index: 1});
  await dialog.getByLabel('طريقة الدفع').selectOption('zain_cash');
  await dialog.getByLabel('رقم الإيصال أو المرجع').fill('WA-2026-1');
  await confirm(page);
  await expect(row).toContainText('نشط');
  await tab(page, 'سجل التدقيق');
  await expect(page.getByRole('table')).toContainText('subscription.activate');
});
test('erasing personal data needs a suspended workspace and its exact name', async ({page}) => {
  await tab(page, 'المساحات والاستخدام');
  const row = page.getByRole('row').filter({hasText: 'مساحة مريم'});
  const dialog = page.getByRole('dialog');
  await row.getByRole('button', {name: 'محو البيانات الشخصية', exact: true}).click();
  await dialog.getByLabel('اكتب اسم المساحة كما هو للتأكيد', {exact: false}).fill('اسم خاطئ');
  await dialog.getByLabel('سبب الإجراء').fill('طلب حذف من المالك عبر واتساب');
  await dialog.getByLabel('أؤكد مراجعة هذا التغيير وتأثيره').check();
  await dialog.getByRole('button', {name: 'تأكيد وحفظ', exact: true}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('اكتب اسم المساحة كما هو للتأكيد', {exact: false}).fill('مساحة مريم');
  await dialog.getByRole('button', {name: 'تأكيد وحفظ', exact: true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('table')).toContainText('مساحة محذوفة');
  await expect(
    page.getByRole('row').filter({hasText: 'مساحة أحمد'}).getByRole('button', {name: 'محو البيانات الشخصية'})
  ).toHaveCount(0);
});
test('admin endpoints stay protected without configured services and no admin page is cached', async ({
  page,
  request,
}) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/setup$/);
  for (const method of ['get', 'post'] as const) {
    const r = await request[method]('/api/admin', {data: {role: 'operator'}});
    expect(r.status()).toBe(503);
    expect((await r.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
    expect(r.headers()['cache-control']).toContain('no-store');
  }
  await page.goto('/offline-shell.html');
  await expect(page.getByRole('heading', {level: 1})).toContainText('العمل دون إنترنت');
});
test('subscriptions and trials are searchable by teacher name or email and filterable by status', async ({page}) => {
  await expect(page.getByText('مدارس جديدة هذا الأسبوع')).toBeVisible();
  await expect(page.getByRole('heading', {name: 'أحدث المدارس المسجلة'})).toBeVisible();
  await page.getByRole('button', {name: /تجارب سارية/}).click();
  const filters = page.getByRole('group', {name: 'تصفية حسب الحالة'});
  await expect(filters.getByRole('button', {name: 'تجريبي', exact: true})).toHaveAttribute('aria-pressed', 'true');
  const rows = page.getByRole('table').locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('ahmed@example.com');
  await filters.getByRole('button', {name: 'الكل', exact: true}).click();
  await expect(rows).toHaveCount(2);
  const search = page.getByRole('searchbox', {name: 'بحث باسم المدرس أو البريد أو المدرسة'});
  await search.fill('maryam@example.com');
  await page.getByRole('button', {name: 'بحث', exact: true}).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('مريم علي');
  await expect(rows).toContainText('منتهي');
  await filters.getByRole('button', {name: 'نشط', exact: true}).click();
  await expect(page.getByText('لا توجد نتائج لهذا البحث.')).toBeVisible();
  await page.getByRole('button', {name: 'مسح البحث'}).click();
  await filters.getByRole('button', {name: 'منتهي', exact: true}).click();
  await expect(rows).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
});
