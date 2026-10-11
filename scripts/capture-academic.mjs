import {resolve} from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/playwright');
const {chromium} = await import('@playwright/test');
const browser = await chromium.launch();
try {
  for (const [name, viewport, tab] of [
    ['academic-desktop', {width: 1440, height: 1000}, 'classes'],
    ['academic-mobile', {width: 390, height: 844}, 'years'],
  ]) {
    const page = await browser.newPage({viewport});
    await page.goto(`http://localhost:3000/demo/academic?tab=${tab}`);
    await page.getByRole('heading', {name: 'تنظيم أكاديمي', exact: true}).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: resolve(`docs/previews/${name}.png`), fullPage: true});
    await page.close();
    console.log(`Saved ${name}`);
  }
} finally {
  await browser.close();
}
