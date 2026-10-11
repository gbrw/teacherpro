import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/playwright');
const {chromium} = await import('@playwright/test');
const browser = await chromium.launch();
try {
  for (const [name, viewport] of [
    ['students-desktop', {width: 1440, height: 1000}],
    ['students-mobile', {width: 390, height: 844}],
  ]) {
    const page = await browser.newPage({viewport});
    await page.goto('http://localhost:3000/demo/students');
    await page.getByRole('heading', {name: 'إدارة الطلاب', exact: true}).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: resolve(`docs/previews/${name}.png`), fullPage: true});
    await page.close();
    console.log(`Saved ${name}`);
  }
} finally {
  await browser.close();
}
