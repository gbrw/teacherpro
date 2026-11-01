import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/subscription');
});
test('subscription navigation, usage and plans are available on desktop and phone', async ({page}) => {
  await expect(page.getByRole('heading', {name: 'الاشتراك والباقات', exact: true})).toBeVisible();
  for (const name of ['المجانية', 'الدرجات', 'الامتحانات', 'الشاملة PRO'])
    await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
  await expect(page.locator('article')).toHaveCount(4);
  for (const name of ['شهري', 'سنوي'])
    await expect(page.getByRole('radio', {name: new RegExp(`^${name}`)})).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(2);
  await expect(page.getByText('الشعب المؤرشفة لا تُحسب')).toBeVisible();
  await expect(page.getByText(/بقي من التجربة/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true
  );
  await page.screenshot({path: test.info().outputPath('billing.png'), fullPage: true});
});
test('subscribing opens a WhatsApp chat with the chosen plan and a request code, without personal details', async ({
  page,
}) => {
  const link = page.getByRole('link', {name: 'طلب الاشتراك عبر واتساب'}).first();
  await expect(page.getByRole('link', {name: 'طلب الاشتراك عبر واتساب'})).toHaveCount(3);
  await page.getByRole('radio', {name: /^سنوي/}).click();
  const href = await link.getAttribute('href');
  expect(href!.startsWith('https://wa.me/9647730694474?text=')).toBe(true);
  const text = decodeURIComponent(new URL(href!).searchParams.get('text')!);
  for (const part of ['الباقة المطلوبة: الدرجات · سنوي', '٤٥٬٠٠٠', 'رمز الطلب: 10000000']) expect(text).toContain(part);
  for (const part of ['teacher@example.com', 'مدرسة المستقبل', '10000000-0000-4000-8000-000000000001'])
    expect(text).not.toContain(part);
  expect(await link.getAttribute('target')).toBe('_blank');
  await expect(page.getByText('الحالة: تجريبي', {exact: true})).toBeVisible();
});
test('confirmed cancellation stops renewal but keeps the current period usable', async ({page}) => {
  page.on('dialog', async d => {
    await d.accept(d.type() === 'prompt' ? 'اختبار إلغاء الاشتراك' : undefined);
  });
  await page.getByRole('button', {name: 'إلغاء الاشتراك', exact: true}).click();
  await expect(page.getByText('الحالة: تجريبي', {exact: true})).toBeVisible();
  await expect(page.getByText('أُلغي التجديد؛ يبقى الاشتراك فعالًا حتى نهاية الفترة.', {exact: true})).toBeVisible();
  await expect(page.getByText('الشعب المؤرشفة لا تُحسب')).toBeVisible();
  await expect(page.getByRole('button', {name: 'إلغاء الاشتراك', exact: true})).toHaveCount(0);
});
test('actual billing and webhook fail closed without services', async ({page, request}) => {
  await page.goto('/subscription');
  await expect(page).toHaveURL(/\/setup$/);
  for (const path of ['/api/billing', '/api/payments/wayl/webhook']) {
    const r = await request.post(path, {data: {status: 'paid', amountIqd: 1}});
    expect(r.status()).toBe(503);
    expect((await r.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
  }
});
test('invite a friend: the subscription page shares a register link, and the link keeps the code for onboarding', async ({
  page,
  context,
}) => {
  await page.goto('/demo/subscription');
  const card = page.getByRole('region', {name: 'ادعُ صديقك واحصل على شهر مجاني'});
  await expect(card).toContainText('العرض لصديق واحد');
  const box = card.getByRole('textbox', {name: 'رابط الدعوة'});
  await expect(box).toHaveValue(/^https?:\/\/.+\/register\?ref=[0-9A-F]{8}$/);
  const link = await box.inputValue();
  await expect(card.getByRole('link', {name: 'إرسال عبر واتساب'})).toHaveAttribute('href', /wa\.me\/\?text=/);
  await page.goto(new URL(link).pathname + new URL(link).search);
  await expect(page.getByText('دعاك صديقك إلى مسار')).toBeVisible();
  const code = new URL(link).searchParams.get('ref');
  await expect.poll(async () => (await context.cookies()).find(c => c.name === 'masar_ref')?.value).toBe(code);
  await page.goto('/register?ref=nope');
  await expect(page.getByText('دعاك صديقك إلى مسار')).toHaveCount(0);
});
