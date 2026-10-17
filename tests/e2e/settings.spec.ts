import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test.beforeEach(async () => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
test('settings saves the name and the school and persists after reload', async ({page}) => {
  await page.goto('/demo/settings');
  await expect(page.getByRole('heading', {name: 'الإعدادات', exact: true})).toBeVisible();
  await page.getByLabel('اسمك', {exact: true}).fill('مدرّس التجربة');
  await page.getByRole('button', {name: 'حفظ الاسم', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('تم حفظ');
  await page.getByLabel('اسم المدرسة', {exact: true}).fill('مدرسة الاختبار');
  await page.getByLabel('درجة النجاح', {exact: true}).fill('65.5');
  await page.getByRole('button', {name: 'حفظ بيانات المدرسة', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('تم حفظ');
  await page.reload();
  await expect(page.getByLabel('اسمك', {exact: true})).toHaveValue('مدرّس التجربة');
  await expect(page.getByLabel('اسم المدرسة', {exact: true})).toHaveValue('مدرسة الاختبار');
  await expect(page.getByLabel('درجة النجاح', {exact: true})).toHaveValue('65.5');
  // Only the teacher: no workspace name, no members or roles, no second round.
  await expect(page.getByText('مساحة')).toHaveCount(0);
  await expect(page.getByText('الدور الثاني')).toHaveCount(0);
  await expect(page.getByText('أعضاء')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
  await page.screenshot({path: test.info().outputPath('settings.png'), fullPage: true});
});
test('the teacher can start an email change from settings', async ({page}) => {
  await page.goto('/demo/settings');
  await page.getByRole('button', {name: 'تغيير البريد', exact: true}).click();
  await page.getByLabel('البريد الإلكتروني الجديد').fill('new@example.com');
  await page.getByRole('button', {name: 'إرسال رابط التأكيد', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('تأكيد');
  await expect(page.getByLabel('البريد الإلكتروني الجديد')).toHaveCount(0);
});
test('the password is changed in a dialog: current password, then the new one twice', async ({page}) => {
  await page.goto('/demo/settings');
  await page.getByRole('button', {name: 'تغيير كلمة المرور', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'تغيير كلمة المرور'});
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('كلمة المرور الحالية').fill('old-password-123');
  await dialog.getByLabel('كلمة المرور الجديدة', {exact: true}).fill('new-password-456');
  await dialog.getByLabel('أعد كتابة كلمة المرور الجديدة').fill('new-password-999');
  await dialog.getByRole('button', {name: 'تغيير كلمة المرور'}).click();
  await expect(dialog.getByText('غير متطابقتين')).toBeVisible();
  await dialog.getByLabel('أعد كتابة كلمة المرور الجديدة').fill('new-password-456');
  await dialog.getByRole('button', {name: 'تغيير كلمة المرور'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('تم تغيير كلمة المرور')).toBeVisible();
});
test('settings navigation, theme and accessibility work', async ({page}, info) => {
  await page.goto('/demo');
  if (info.project.name === 'mobile') await page.getByRole('button', {name: 'فتح القائمة', exact: true}).click();
  await page.getByRole('navigation').getByRole('link', {name: 'الإعدادات', exact: true}).click();
  await expect(page).toHaveURL(/\/demo\/settings/);
  await expect(page.getByRole('heading', {name: 'الإعدادات', exact: true})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  const toggle = page
    .locator('section')
    .filter({has: page.getByRole('heading', {name: 'العرض', exact: true})})
    .getByRole('button')
    .first();
  await toggle.click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});
test('actual settings stays protected without configured services', async ({page, request}) => {
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/setup$/);
  for (const response of [
    await request.get('/api/settings?workspace=bad'),
    await request.post('/api/settings', {data: {action: 'workspace.update'}}),
    await request.post('/api/auth', {data: {action: 'change-email', email: 'a@b.co'}}),
  ]) {
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
  }
});
test('the teacher deletes the account from the platform after the password and the exact phrase', async ({page}) => {
  await page.goto('/demo/settings');
  await page.getByRole('button', {name: 'حذف حسابي'}).click();
  const dialog = page.getByRole('dialog', {name: 'حذف حسابي وكل بياناتي'});
  await expect(dialog).toContainText('لا يمكن استرجاع');
  await expect(dialog.getByRole('link', {name: 'صفحة الاشتراك'})).toBeVisible();
  const confirm = dialog.getByRole('button', {name: 'حذف الحساب نهائيًا'});
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('كلمة المرور الحالية').fill('secret-password');
  await dialog.getByLabel('للتأكيد اكتب: احذف حسابي').fill('احذف');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('للتأكيد اكتب: احذف حسابي').fill('احذف حسابي');
  await confirm.click();
  // The demo deletes nothing.
  await expect(dialog.getByRole('alert')).toContainText('عرض تجريبي');
  await dialog.getByRole('button', {name: 'إلغاء'}).click();
  await expect(dialog).toHaveCount(0);
});
test('account deletion is refused without the phrase or the service', async ({request}) => {
  const r = await request.post('/api/auth', {data: {action: 'delete-account', confirm: 'احذف'}});
  expect([400, 503]).toContain(r.status());
});
test('number system setting switches the platform between Hindi and Latin digits', async ({page}) => {
  await page.goto('/demo/settings');
  await page.getByRole('radio', {name: /123/}).click();
  await expect(page.getByRole('radio', {name: /123/})).toHaveAttribute('aria-checked', 'true');
  await page.goto('/demo/reports');
  const table = page.getByRole('table', {name: 'كشف درجات الصف', exact: true});
  await expect(table.locator('tbody')).toContainText('80');
  await expect(table.locator('tbody')).not.toContainText('٨٠');
  await page.goto('/demo/settings');
  await page.getByRole('radio', {name: /١٢٣/}).click();
  await page.goto('/demo/reports');
  await expect(page.getByRole('table', {name: 'كشف درجات الصف', exact: true}).locator('tbody')).toContainText('٨٠');
});
test('five colour themes per mode apply at once and survive a reload', async ({page}) => {
  await page.goto('/demo/settings');
  const light = page.getByRole('radiogroup', {name: 'ألوان الوضع الفاتح'});
  const dark = page.getByRole('radiogroup', {name: 'ألوان الوضع الداكن'});
  await expect(light.getByRole('radio')).toHaveCount(5);
  await expect(dark.getByRole('radio')).toHaveCount(5);
  const accent = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--sidebar-active').trim());
  expect(await accent()).toBe('#2563eb');
  await light.getByRole('radio', {name: 'زمردي'}).click();
  expect(await accent()).toBe('#047857');
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'emerald');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await dark.getByRole('radio', {name: 'عنبي'}).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'grape');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'grape');
  await expect(dark.getByRole('radio', {name: 'عنبي'})).toHaveAttribute('aria-checked', 'true');
  // Back to light mode restores the light theme chosen before.
  await page
    .locator('section')
    .filter({has: page.getByRole('heading', {name: 'العرض'})})
    .getByRole('button', {name: 'تبديل المظهر'})
    .first()
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'emerald');
});
test('the menu has no separate offline page', async ({page}, info) => {
  await page.goto('/demo');
  if (info.project.name === 'mobile') await page.getByRole('button', {name: 'فتح القائمة', exact: true}).click();
  await expect(page.getByRole('link', {name: 'العمل دون إنترنت'})).toHaveCount(0);
});
test('form messages are in Arabic, not the browser English', async ({page}) => {
  await page.goto('/demo/settings');
  const name = page.getByLabel('اسمك');
  await name.fill('');
  await page.getByRole('button', {name: 'حفظ الاسم'}).click({force: true});
  await expect.poll(() => name.evaluate(e => (e as HTMLInputElement).validationMessage)).toBe('هذا الحقل مطلوب.');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.fill('أ');
  await page.getByRole('button', {name: 'حفظ الاسم'}).click({force: true});
  await expect.poll(() => name.evaluate(e => (e as HTMLInputElement).validationMessage)).toContain('أحرف على الأقل');
});
