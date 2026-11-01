import {test, expect} from '@playwright/test';
for (const digits of ['arab', 'latn'])
  test(`no hydration errors with ${digits} digits`, async ({page, context}) => {
    test.setTimeout(90000);
    await context.addCookies([{name: 'masar-digits', value: digits, url: 'http://localhost:3100'}]);
    const errors: string[] = [];
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', e => errors.push(e.message));
    for (const path of [
      '/demo',
      '/demo/students',
      '/demo/grades',
      '/demo/reports',
      '/demo/attendance',
      '/demo/admin',
    ]) {
      await page.goto(path);
      await page.waitForLoadState('load');
      await page.waitForTimeout(700);
      const text = (await page.locator('main').innerText())
        .replace(/[A-Z]+-[0-9]+/g, '')
        .replace(/[\w.+-]+@[\w.-]+/g, '');
      if (digits === 'arab') expect(text, path).not.toMatch(/[0-9]{2}/);
      else expect(text, path).not.toMatch(/[٠-٩]/);
    }
    expect(errors.filter(e => /hydrat|did not match|Minified React error #418|#423|#425/i.test(e))).toEqual([]);
  });
