import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// «المساعدة وتطوير مسار» in the demo: proposing, voting, reporting a problem from the current page, the private
// conversation, keyboard tabs, RTL, phone width, and «مركز الملاحظات والبلاغات» for staff.
test.beforeEach(() => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
const axe = async (page: import('@playwright/test').Page) =>
  (await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations;

test('browse, vote once, and a new proposal stays private until approved', async ({page}) => {
  await page.goto('/demo/help');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', {name: 'المساعدة وتطوير مسار'})).toBeVisible();
  await expect(page.getByRole('tab', {name: /الاقتراحات/})).toHaveAttribute('aria-selected', 'true');
  const card = page.getByRole('listitem').filter({hasText: 'تنبيه لولي الأمر عند تكرار الغياب'});
  const vote = card.getByRole('button', {name: /أؤيد/});
  await expect(vote).toContainText('3');
  await vote.click();
  await expect(card.getByRole('button', {name: /أيّدتَ/})).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('button', {name: /أيّدتَ/})).toContainText('4');
  // The teacher's own pending proposal is not in the public list.
  await expect(page.getByText('عرض جدول الحصص الأسبوعي')).toHaveCount(0);
  await page.getByRole('tab', {name: 'اقتراح ميزة'}).click();
  await page.getByLabel('العنوان').fill('تصدير الدرجات بتنسيق آخر');
  await expect(page.getByText('اقتراحات منشورة مشابهة')).toBeVisible();
  await page.getByLabel('الوصف').fill('أريد تصدير الدرجات بتنسيق يناسب إدارة مدرستي ويوفر علي الوقت.');
  await page.getByRole('button', {name: 'إرسال الاقتراح'}).click();
  await expect(page.getByRole('status').filter({hasText: 'وصل اقتراحك'})).toBeVisible();
  await expect(page.getByRole('tab', {name: 'اقتراحاتي'})).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('تصدير الدرجات بتنسيق آخر')).toBeVisible();
  await expect(page.getByText('بانتظار المراجعة').first()).toBeVisible();
  await page
    .getByRole('tab', {name: /الاقتراحات/})
    .first()
    .click();
  await expect(page.getByText('تصدير الدرجات بتنسيق آخر')).toHaveCount(0);
});

test('report a problem from the page the teacher is on, then talk privately with support', async ({page}) => {
  await page.goto('/demo/grades');
  await page.getByRole('link', {name: 'الإبلاغ عن مشكلة'}).click();
  await expect(page).toHaveURL(/\/demo\/help\?tab=report&from=%2Fgrades/);
  await expect(page.getByLabel('الصفحة')).toHaveValue('/grades');
  await expect(page.getByText('لا تكتب كلمات مرور')).toBeVisible();
  await page.getByRole('radio', {name: 'بطء أو تعليق'}).check();
  await page.getByRole('button', {name: 'إرسال البلاغ'}).click();
  await expect(page.locator('[role=alert]:not(#__next-route-announcer__)')).toContainText('تحقق من الحقول');
  await page.getByLabel('ما المشكلة؟').fill('صفحة الدرجات تتأخر عشر ثوانٍ عند الفتح');
  await page.getByRole('button', {name: 'إرسال البلاغ'}).click();
  await expect(page.getByRole('heading', {name: /البلاغ MSR-1002/})).toBeVisible();
  await expect(page.getByText('أُرسل البلاغ')).toBeVisible();
  await page.getByLabel('اكتب ردًا').fill('يحدث على الهاتف فقط');
  await page.getByRole('button', {name: 'إرسال', exact: true}).click();
  await expect(page.getByRole('list', {name: 'المحادثة'})).toContainText('يحدث على الهاتف فقط');
  // The seeded ticket: the internal note never reaches the reporter.
  await page.getByRole('button', {name: 'رجوع'}).click();
  await page.getByRole('button', {name: /MSR-1001/}).click();
  await expect(page.getByText('هل تظهر رسالة خطأ؟').or(page.getByText('ما نوع الهاتف'))).toBeVisible();
  await expect(page.getByText('مرتبطًا بارتفاع الشريط السفلي')).toHaveCount(0);
});

test('sections work from the keyboard, states are announced, and the page is accessible', async ({page}) => {
  await page.goto('/demo/help');
  await expect(page.getByRole('listitem').first()).toBeVisible();
  await page.getByRole('tab', {name: /الاقتراحات/}).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', {name: 'اقتراح ميزة'})).toBeFocused();
  await expect(page.getByRole('tab', {name: 'اقتراح ميزة'})).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', {name: /الاقتراحات/})).toBeFocused();
  await page.getByLabel('ابحث في الاقتراحات').fill('غير موجود إطلاقًا');
  await page.keyboard.press('Enter');
  await expect(page.getByText('لا توجد نتائج تطابق البحث.')).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('tab', {name: 'الإبلاغ عن مشكلة'}).click();
  expect(await axe(page)).toEqual([]);
  await page.getByRole('tab', {name: /بلاغاتي/}).click();
  await page.getByRole('button', {name: /MSR-1001/}).click();
  await expect(page.getByRole('heading', {name: /MSR-1001/})).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('no horizontal scrolling at phone width', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile', 'Phone layout only.');
  for (const tab of ['ideas', 'new', 'report', 'tickets']) {
    await page.goto(`/demo/help?tab=${tab}`);
    await page.locator('#help-panel').waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow, tab).toBeLessThanOrEqual(1);
  }
});

test('staff center: publish a pending proposal and answer a ticket with an internal note', async ({page}) => {
  await page.goto('/demo/admin?tab=feedback');
  await expect(page.getByRole('heading', {name: 'مركز الملاحظات والبلاغات'})).toBeVisible();
  await expect(page.getByText('1 بانتظار المراجعة')).toBeVisible();
  await page.getByRole('button', {name: /عرض جدول الحصص الأسبوعي/}).click();
  await page.getByRole('radio', {name: 'رفض'}).check();
  await page.getByRole('button', {name: 'تنفيذ'}).click();
  await expect(page.locator('[role=alert]:not(#__next-route-announcer__)')).toContainText('اكتب السبب');
  await page.getByRole('radio', {name: 'نشر'}).check();
  await page.getByRole('button', {name: 'تنفيذ'}).click();
  await expect(page.getByRole('status').filter({hasText: 'تم الحفظ'})).toBeVisible();
  await expect(page.getByText('0 بانتظار المراجعة')).toBeVisible();
  await page.getByRole('tab', {name: 'البلاغات'}).click();
  await page.getByRole('button', {name: /MSR-1001/}).click();
  await expect(page.getByText('مرتبطًا بارتفاع الشريط السفلي')).toBeVisible();
  await page.getByLabel('اكتب ردًا').fill('سنصلحه في التحديث القادم');
  await page.getByRole('button', {name: 'إرسال', exact: true}).click();
  await expect(page.getByRole('list', {name: 'المحادثة'})).toContainText('سنصلحه في التحديث القادم');
  await page.getByLabel('الحالة').selectOption('fixed');
  await page.getByRole('button', {name: 'حفظ', exact: true}).click();
  await expect(page.getByRole('listitem').filter({hasText: 'تغيّرت الحالة'}).last()).toContainText('تم الإصلاح');
  expect(await axe(page)).toEqual([]);
});
