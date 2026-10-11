import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
for (const route of [
  '/',
  '/login',
  '/demo',
  '/demo/academic?tab=years',
  '/demo/students',
  '/demo/grades',
  '/demo/attendance',
  '/demo/promotion',
  '/demo/reports',
  '/demo/exams',
  '/demo/subscription',
  '/demo/admin',
  '/offline-shell.html',
]) {
  test(`accessible initial screen ${route}`, async ({page}) => {
    await page.goto(route);
    await page.locator('body').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const results = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations).toEqual([]);
  });
}
test('dark workspace contrast and keyboard mobile drawer', async ({page}, info) => {
  await page.goto('/demo');
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  if (info.project.name === 'mobile') {
    const menu = page.getByRole('button', {name: 'فتح القائمة', exact: true});
    await menu.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link').first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button').last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(menu).toBeFocused();
  }
  await page.keyboard.press('Tab');
});
test('monitoring is closed without configured identity services', async ({request}) => {
  const response = await request.get('/api/admin/monitoring');
  expect(response.status()).toBe(503);
  expect(response.headers()['cache-control']).toContain('no-store');
  expect(await response.json()).toMatchObject({error: {code: 'SERVICE_NOT_CONFIGURED'}});
});
