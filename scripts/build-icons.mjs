// Renders the Masar app icons (PWA, Apple touch, maskable) from the logo SVG with the Playwright browser.
// Run with: PLAYWRIGHT_BROWSERS_PATH=.cache/playwright node scripts/build-icons.mjs
import {chromium} from '@playwright/test';
const mark = `<defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#3B82F6"/></linearGradient></defs><g fill="url(#g)"><rect x="3" y="30" width="8" height="15" rx="2.5"/><rect x="14" y="22" width="8" height="23" rx="2.5"/><rect x="25" y="14" width="8" height="31" rx="2.5"/><path d="M36 12.5 44.5 3v39.5a2.5 2.5 0 0 1-2.5 2.5h-3.5a2.5 2.5 0 0 1-2.5-2.5Z"/></g>`;
// rounded: transparent corners ("any" icons); full-bleed: the OS applies its own mask (maskable, Apple).
const icon = (size, {rounded, scale}) => {
  const inner = size * scale;
  const offset = (size - inner) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1E3A8A"/><stop offset="1" stop-color="#0F172A"/></linearGradient></defs><rect width="${size}" height="${size}" rx="${rounded ? size * 0.22 : 0}" fill="url(#bg)"/><svg x="${offset}" y="${offset}" width="${inner}" height="${inner}" viewBox="0 0 48 48">${mark}</svg></svg>`;
};
const outputs = [
  ['public/icons/icon-192.png', 192, {rounded: true, scale: 0.62}],
  ['public/icons/icon-512.png', 512, {rounded: true, scale: 0.62}],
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
