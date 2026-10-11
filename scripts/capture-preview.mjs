import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/playwright');
const {chromium} = await import('@playwright/test');
await mkdir('docs/previews', {recursive: true});
const browser = await chromium.launch();
try {
  for (const [name, path, width, height] of [
    ['home-desktop', '/', 1440, 1000],
    ['login-desktop', '/login', 1440, 1000],
    ['home-mobile', '/', 390, 844],
  ]) {
    const page = await browser.newPage({viewport: {width, height}});
    await page.goto(`http://localhost:3000${path}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: `docs/previews/${name}.png`, fullPage: true});
    await page.close();
  }
} finally {
  await browser.close();
}
