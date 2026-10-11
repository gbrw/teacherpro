// Renders the Masar app icons (PWA, Apple touch, maskable) from the logo SVG with the Playwright browser.
// Run with: PLAYWRIGHT_BROWSERS_PATH=.cache/playwright node scripts/build-icons.mjs
import {chromium} from '@playwright/test';
const mark = `<defs><linearGradient id="t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2DD4BF"/><stop offset="1" stop-color="#0D9488"/></linearGradient><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#fff"/><path d="M0 100V80Q30 40 96 10H100V100Z" fill="#000"/><path d="M72 100V36L100 18V100Z" fill="#fff"/><path d="M-2 90Q32 46 98 12" stroke="#000" stroke-width="8" fill="none"/></mask></defs><path mask="url(#m)" fill="#fff" d="M6 88V40C6 24 17 13 31 13C40 13 46 18 50 25C54 17 62 12 72 12C85 12 94 22 94 36V80C94 84 91 87 87 87H6Z"/><path fill="url(#t)" d="M8 94Q34 54 90 20Q52 54 34 94Z"/><path fill="#5EEAD4" opacity=".55" d="M8 94Q34 54 90 20Q40 54 19 94Z"/>`;
// rounded: transparent corners ("any" icons); full-bleed: the OS applies its own mask (maskable, Apple).
const icon = (size, {rounded, scale}) => {
  const inner = size * scale;
  const offset = (size - inner) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563EB"/><stop offset="1" stop-color="#1E3A8A"/></linearGradient></defs><rect width="${size}" height="${size}" rx="${rounded ? size * 0.22 : 0}" fill="url(#bg)"/><svg x="${offset}" y="${offset}" width="${inner}" height="${inner}" viewBox="0 0 100 100">${mark}</svg></svg>`;
};
const outputs = [
  ['public/icons/icon-192.png', 192, {rounded: true, scale: 0.66}],
  ['public/icons/icon-512.png', 512, {rounded: true, scale: 0.66}],
  ['public/icons/maskable-512.png', 512, {rounded: false, scale: 0.5}],
  ['public/icons/apple-touch-icon.png', 180, {rounded: false, scale: 0.6}],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, options] of outputs) {
  await page.setViewportSize({width: size, height: size});
  await page.setContent(`<html><body style="margin:0;background:transparent">${icon(size, options)}</body></html>`);
  await page.locator('svg').first().screenshot({path: file, omitBackground: true});
  console.log('wrote', file);
}
await browser.close();
