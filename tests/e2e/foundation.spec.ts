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
test('Arabic landing page is RTL and fits viewport', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', {level: 1})).toContainText('في مكان واحد');
  // The page explains the platform and no longer links to the internal setup status.
  await expect(page.getByRole('heading', {name: 'كل ما يحتاجه المدرّس'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'حالة إعداد المنصة'})).toHaveCount(0);
  // FREE, then three paid plans; switching to yearly changes the price.
  const plans = page.locator('#pricing article');
  await expect(plans).toHaveCount(4);
  await expect(plans.first()).toContainText('المجانية');
  await expect(plans.nth(1)).toContainText('٥٬٠٠٠');
  await page.getByRole('radio', {name: /^سنوي/}).click();
  await expect(plans.nth(1)).toContainText('٤٥٬٠٠٠');
  await expect(plans.nth(1)).toContainText('توفّر ١٥٬٠٠٠ د.ع (٢٥%)');
  // PRO has every paid feature; GRADES has neither the exam designer nor AI; FREE lists what is always included.
  await expect(plans.nth(3).getByLabel('متاح', {exact: true})).toHaveCount(5);
  await expect(plans.nth(1).getByLabel('غير متاح')).toHaveCount(2);
  await expect(plans.first().getByLabel('متاح', {exact: true})).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', {name: /ابدأ مجانًا · تجربة ٣٠ يومًا/}).click();
  await expect(page).toHaveURL(/register/);
});
test('missing services fail closed and do not show a fabricated workspace', async ({page}) => {
  test.skip(!!process.env.DATABASE_URL, 'This test covers a clean unconfigured environment.');
  await page.goto('/login');
  await expect(page.getByRole('button', {name: 'تسجيل الدخول', exact: true})).toBeDisabled();
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/setup/);
});
test('theme control switches light and dark', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: 'تبديل المظهر'}).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});
test('auth APIs reject unconfigured requests with a uniform error', async ({request}) => {
  test.skip(!!process.env.DATABASE_URL, 'This test covers a clean unconfigured environment.');
  const response = await request.post('/api/onboarding', {data: {actorId: 'spoof'}});
  expect(response.status()).toBe(503);
  const body = await response.json();
  expect(body.error.code).toBe('SERVICE_NOT_CONFIGURED');
  expect(body.requestId).toBeTruthy();
});
test('on phones the landing page has section chips for quick jumps', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile', 'Phones only.');
  await page.goto('/');
  const sections = page.getByRole('navigation', {name: 'أقسام الصفحة'});
  await expect(sections).toBeVisible();
  await sections.getByRole('link', {name: 'الباقات'}).click();
  await expect(page).toHaveURL(/#pricing$/);
  await expect(page.getByRole('heading', {name: 'الباقات والأسعار'})).toBeInViewport();
});
test('technical support on Telegram is one tap away inside the app and on the landing page', async ({page}) => {
  for (const path of ['/', '/demo/dashboard']) {
    await page.goto(path);
    const link = page.getByRole('link', {name: 'الدعم الفني على تيليجرام'}).first();
    await expect(link).toBeVisible();
    expect(await link.getAttribute('href')).toBe('https://t.me/MasarPlatform_bot');
    expect(await link.getAttribute('target')).toBe('_blank');
  }
});
