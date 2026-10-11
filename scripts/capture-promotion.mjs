import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/playwright');
const {chromium} = await import('@playwright/test');
const browser = await chromium.launch();
try {
  for (const [name, viewport] of [
    ['promotion-desktop', {width: 1440, height: 1000}],
    ['promotion-mobile', {width: 390, height: 844}],
  ]) {
    const page = await browser.newPage({viewport});
    await page.goto('http://localhost:3000/demo/promotion');
    await page.getByRole('heading', {name: 'الترحيل الأكاديمي', exact: true}).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: resolve(`docs/previews/${name}.png`), fullPage: true});
    if (name === 'promotion-desktop') {
      await page.getByRole('button', {name: 'حفظ المعاينة ومراجعة الدفعة', exact: true}).click();
      await page.getByRole('table', {name: 'معاينة محفوظة'}).waitFor();
      await page.screenshot({path: resolve('docs/previews/promotion-preview.png'), fullPage: true});
    }
    await page.close();
    console.log(`Saved ${name}`);
  }
} finally {
  await browser.close();
}
