import {test, expect} from '@playwright/test';
test('Arabic landing page is RTL and fits viewport', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', {name: 'منصتك التعليمية، بترتيب أبسط.'})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', {name: 'ابدأ مساحة عملك'}).click();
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
