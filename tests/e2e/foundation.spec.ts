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
  // Three plans, each with its own features; switching the duration changes the price.
  const plans = page.locator('#pricing article');
  await expect(plans).toHaveCount(3);
  await expect(plans.first()).toContainText('٥٬٠٠٠');
  await page.getByRole('radio', {name: /^سنة/}).click();
  await expect(plans.first()).toContainText('٤٠٬٠٠٠');
  await expect(plans.first()).toContainText('توفير ٣٣%');
  await expect(plans.nth(2).getByLabel('متاح')).toHaveCount(8);
  await expect(plans.first().getByLabel('غير متاح')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', {name: /ابدأ تجربتك المجانية · ٣ أشهر/}).click();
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
